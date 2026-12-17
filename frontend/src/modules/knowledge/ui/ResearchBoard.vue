<template>
  <Teleport to="body" :disabled="!expanded">
  <section ref="root" class="rs-board" :class="{ expanded }" aria-label="实时情报大屏">
    <div class="board-title">
      <div>
        <span :class="{ disconnected: offline || error }"><Radio :size="15" />{{ offline || error ? '刷新异常' : frameId ? '历史快照' : '实时监测' }}</span>
        <h2>{{ state.name }}</h2>
      </div>
      <button type="button" :aria-label="full ? '退出全屏' : '大屏全屏'" @click="fullscreen">
        <component :is="full ? Minimize : Maximize" :size="15" />{{ full ? '退出' : '全屏' }}
      </button>
    </div>
    <div class="board-metrics">
      <div v-for="item in metrics" :key="item.label">
        <component :is="item.icon" :size="19" /><span>{{ item.label }}</span><strong>{{ item.value }}</strong>
      </div>
    </div>
    <div class="board-body">
      <div class="board-graph">
        <div class="board-controls">
          <strong>3D 图谱</strong>
          <select aria-label="选择图谱快照" :value="frameId || ''" @change="selectFrame(Number($event.target.value) || null)">
            <option value="">当前图谱</option>
            <option v-for="item in state.frames" :key="item.id" :value="item.id">{{ item.title }} #{{ item.id }} · {{ localTime(item.captured_at) }}</option>
          </select>
          <button v-if="state.can_manage" :disabled="busy" type="button" @click="emit('submit', 'capture', ['图谱快照'])">
            <Camera :size="14" />保存快照
          </button>
          <button v-if="state.frames.length" :disabled="loading" type="button" @click="play">
            <component :is="playing ? Pause : Play" :size="13" />{{ playing ? '暂停' : '回放' }}
          </button>
        </div>
        <div class="board-stage">
          <GraphSpace v-if="frame" :graph="frame.graph" />
          <div v-if="error" class="board-fail" role="alert">图谱读取失败 <button @click="read">重试</button></div>
          <p v-else-if="!frame">正在载入图谱…</p>
        </div>
        <div class="board-caption">
          <span v-if="frame">{{ localTime(frame.captured_at) }} · {{ frame.graph.nodes.length }} 实体 / {{ frame.graph.edges.length }} 关系</span>
          <span v-if="frameId">历史图谱不代表当前关系</span>
          <span v-else>拖动旋转 · 滚轮缩放 · 点选实体</span>
        </div>
        <details v-if="diff">
          <summary>相比基线：实体 +{{ diff.nodes.added.length }} / −{{ diff.nodes.removed.length }} · 关系 +{{ diff.edges.added.length }} / −{{ diff.edges.removed.length }}</summary>
          <p v-if="frame.graph.limited || base.graph.limited">仅比较两个快照中已显示的节点与关系。</p>
          <p v-for="(line, i) in changes" :key="i">{{ line }}</p>
          <p v-if="!changes.length">显示范围内没有拓扑变化。</p>
        </details>
        <div v-if="options.length" class="board-controls compare">
          <span>对比基线</span>
          <select aria-label="图谱对比基线" :value="baseId || ''" @change="chooseBase(Number($event.target.value) || null)">
            <option value="">不对比</option>
            <option v-for="it in options" :key="it.id" :value="it.id">{{ it.title }} #{{ it.id }} · {{ localTime(it.captured_at) }}</option>
          </select>
        </div>
      </div>
      <div class="board-feed">
        <div class="board-controls"><strong>最新动态</strong><small>当前库 · {{ localTime(state.as_of) }}</small></div>
        <div v-if="!state.feed.length" class="board-empty">暂无公开来源，使用全网研究或添加网页开始跟踪。</div>
        <article v-for="item in state.feed.slice(0, 12)" :key="item.id">
          <small>{{ localTime(item.captured_at) }} · <em>{{ item.version > 1 ? '内容有变化' : '首次收录' }}</em> · v{{ item.version }}</small>
          <strong>{{ item.title }}</strong>
          <p>{{ item.excerpt }}</p>
        </article>
      </div>
    </div>
    <footer>数据来自当前知识库。页面可见时每 10 秒刷新，有活动任务时每 3 秒刷新。历史回放只切换图谱。</footer>
  </section>
  </Teleport>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { Activity, Bell, Camera, Database, Maximize, Minimize, Pause, Play, Radio, Radar } from '@lucide/vue'
import { message } from 'ant-design-vue'
import { researchApi } from '@/apis/research_api'
import { frameDiff, localTime } from '../model/research'
import GraphSpace from './GraphSpace.vue'

const props = defineProps({ state: { type: Object, required: true }, offline: Boolean, busy: Boolean })
const emit = defineEmits(['submit', 'denied'])
const root = ref(null)
const frame = shallowRef(null)
const base = shallowRef(null)
const frameId = ref(null)
const baseId = ref(null)
const error = ref(false)
const nativeFull = ref(false)
const expanded = ref(false)
const full = computed(() => nativeFull.value || expanded.value)
const playing = ref(false)
const loading = ref(false)
const options = computed(() => props.state.frames.filter(f => !frameId.value || f.id < frameId.value))
const metrics = computed(() => [
  { label: '研究来源', icon: Database, value: props.state.sources.length },
  { label: '监测中', icon: Radar, value: props.state.sources.filter(s => s.interval_hours).length },
  { label: '未读变化', icon: Bell, value: props.state.unread },
  { label: '资料版本', icon: Activity, value: props.state.sources.reduce((v, s) => v + s.revision, 0) }
])
const diff = computed(() => frame.value && base.value && frameDiff(base.value.graph, frame.value.graph))
const changes = computed(() => {
  const names = new Map([...base.value.graph.nodes, ...frame.value.graph.nodes].map(n => [n.id, n.name]))
  const rows = []
  for (const key of ['added', 'removed']) {
    const mark = key === 'added' ? '新增' : '移除'
    diff.value.nodes[key].forEach(n => rows.push(mark + '实体：' + n.name))
    diff.value.edges[key].forEach(e => rows.push(mark + '关系：' + [names.get(e.source_id), e.type, names.get(e.target_id)].join(' → ')))
  }
  return rows
})
let timer, main, secondary
function stop() { clearTimeout(timer); playing.value = false }
function selectFrame(id) { stop(); frameId.value = id; read() }
async function read(background = false) {
  if (background !== true) {
    frame.value = null
    chooseBase(null)
  } else if (frameId.value || loading.value) return
  main?.abort()
  const task = new AbortController()
  main = task
  loading.value = true
  error.value = false
  try {
    const data = await researchApi.frame(props.state.kb_id, frameId.value, task.signal)
    if (task.signal.aborted) return
    frame.value = data
    if (playing.value && frameId.value) {
      timer = setTimeout(() => {
        const index = props.state.frames.findIndex(f => f.id === frameId.value)
        if (document.hidden || index < 0) return stop()
        frameId.value = props.state.frames[index - 1]?.id || null
        if (!frameId.value) stop()
        read()
      }, 4000)
    }
  } catch (err) {
    if (task.signal.aborted) return
    stop()
    if ([401, 403, 404, 423].includes(err.status)) emit('denied')
    else error.value = true
  } finally { if (!task.signal.aborted) loading.value = false }
}
async function chooseBase(id) {
  secondary?.abort()
  baseId.value = id
  base.value = null
  if (!id) return
  const task = new AbortController()
  secondary = task
  try {
    const data = await researchApi.frame(props.state.kb_id, id, task.signal)
    if (!task.signal.aborted) base.value = data
  } catch (err) {
    if (task.signal.aborted) return
    if ([401, 403, 423].includes(err.status)) emit('denied')
    else message.error('基线读取失败')
  }
}
function play() {
  if (playing.value) return stop()
  playing.value = true
  frameId.value = props.state.frames.at(-1)?.id || null
  read()
}
async function fullscreen() {
  if (expanded.value) { expanded.value = false; return }
  try {
    if (document.fullscreenElement === root.value) await document.exitFullscreen()
    else await root.value.requestFullscreen()
  } catch {
    // 内嵌浏览器拒绝原生全屏时，仍可用当前页面完整演示。
    if (root.value && !document.fullscreenElement) expanded.value = true
  }
}
function syncFull() { nativeFull.value = document.fullscreenElement === root.value }
function escape(event) { if (event.key === 'Escape') expanded.value = false }
document.addEventListener('keydown', escape)
document.addEventListener('fullscreenchange', syncFull)
watch(() => props.state.as_of, () => read(true), { immediate: true })
onBeforeUnmount(() => {
  stop()
  main?.abort()
  secondary?.abort()
  document.removeEventListener('fullscreenchange', syncFull)
  document.removeEventListener('keydown', escape)
})
</script>

<style scoped lang="less">
.rs-board {
  flex: 1; min-height: 0; padding: 18px; color: #deebff; background: #091327; border-radius: 16px; overflow: auto;
  display: flex; flex-direction: column; gap: 14px; font-size: 13px;
  &.expanded { position: fixed; inset: 0; z-index: 1020; border-radius: 0; }
  .board-title, .board-title > div, .board-controls, .board-title span, .board-caption, button { display: flex; align-items: center; gap: 10px; }
  .board-title,.board-caption { justify-content: space-between; }
  .board-title > div { min-width: 0; }
  h2 { font-size: 18px; font-weight: 580; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin: 0; color: #eef5ff; }
  .board-title span { color: #57ebc4; font-size: 12px; flex: none; }
  .board-title .disconnected, .board-fail { color: #ffbe91; }
  button, select { border-radius: 8px; background: #182d50; color: #e5efff; border: 1px solid #304775; font-size: 12px; padding: 6px 9px; height: 31px; }
  button { white-space: nowrap; cursor: pointer; gap: 5px; }
  button:hover { background: #254372; }
  button:disabled { opacity: .5; cursor: default; }
  select { max-width: 200px; min-width: 0; }
  .board-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
  .board-metrics > div { display: flex; align-items: center; gap: 10px; padding: 12px 14px; background: #122343; border: 1px solid #22365c; border-radius: 12px; }
  .board-metrics svg { color: #6cdcfb; }
  .board-metrics strong { margin-left: auto; font-variant-numeric: tabular-nums; font-size: 24px; color: #f8fbff; }
  .board-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(230px, 27%); gap: 14px; min-height: 420px; flex: 1; }
  .board-graph { display: flex; flex-direction: column; gap: 10px; min-width: 0; overflow: auto; }
  .board-controls { flex-wrap: wrap; }
  .board-controls strong { margin-right: auto; }
  .board-stage { position: relative; flex: 1; min-height: 275px; }
  .board-fail { position: absolute; top: 45%; left: 30%; background: #0e203e; padding: 8px; z-index: 2; }
  .board-caption, footer, small { color: #9eb7da; font-size: 12px; flex-wrap: wrap; }
  .board-feed { background: #0e1d37; border-radius: 14px; border: 1px solid #22365c; padding: 14px; overflow: auto; min-width: 0; }
  article { margin-top: 14px; padding-top: 11px; border-top: 1px solid #233b61; overflow-wrap: anywhere; }
  article strong { display: block; margin: 5px 0; font-weight: 560; }
  em { font-style: normal; color: #68dcf2; }
  article p, .board-empty { font-size: 12px; color: #afc1e0; line-height: 1.7; margin: 5px 0 0; }
  article p { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  details { border-radius: 10px; border: 1px solid #304775; padding: 9px; max-height: 150px; overflow: auto; flex: none; overflow-wrap: anywhere; }
  summary { cursor: pointer; }
}
@container (max-width: 850px) {
  .rs-board {
    padding: 12px;
    .board-metrics { grid-template-columns: 1fr 1fr; }
    .board-metrics > div { padding: 5px 10px; }
    .board-body { grid-template-columns: minmax(0, 1fr); flex: none; }
    .board-graph { min-height: 385px; }
    .board-feed { max-height: 290px; }
  }
}
</style>
