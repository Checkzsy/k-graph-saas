<template>
  <section class="history-scene" :aria-busy="busy" aria-label="图谱时间轴">
    <div class="scene-title">
      <strong><History :size="16" /> 图谱演化</strong>
      <span>全库快照 · 仅供对照，不参与实时寻路</span>
      <button v-if="!readonly" type="button" :disabled="busy || saving" @click="capture">
        <Camera :size="14" />{{ saving ? '保存中…' : '保存当前快照' }}
      </button>
      <button type="button" @click="emit('close')" aria-label="退出时间轴"><X :size="16" />返回实时图</button>
    </div>
    <div v-if="error" class="notice" role="alert">{{ error }}<button @click="start">重试</button></div>
    <template v-else>
      <div class="scene-stage">
        <GraphCanvas v-if="result && result.graph.nodes.length" :graph-data="result.graph" :tracing="true" />
        <div v-else-if="!busy" class="empty">这一个时间点没有可显示的实体。</div>
        <div v-if="busy" class="loading" role="status">正在核验图谱快照…</div>
        <div v-if="result && !busy" class="legend">
          <span class="plus">新增实体 {{ result.diff.emerged }} · 关系 {{ result.diff.added }}</span>
          <span class="minus">移出实体 {{ result.diff.retired }} · 失效关系 {{ result.diff.invalid }}</span>
          <span class="change">变更候选 {{ result.diff.changed }}</span>
        </div>
        <details v-if="conflicts.length">
          <summary>待核对的冲突 · {{ conflicts.length }}</summary>
          <p v-for="(c, i) in conflicts" :key="i">{{ c.description }}</p>
        </details>
      </div>
      <div class="scrubber">
        <div class="range">
          <button :disabled="frames.length < 2 || saving" :aria-pressed="playing" @click="toggle">
            <component :is="playing ? Pause : Play" :size="14" />{{ playing ? '暂停' : '播放' }}
          </button>
          <input aria-label="时间轴位置" type="range" min="0" :max="Math.max(0, frames.length - 1)" :value="cursor"
            :aria-valuetext="frames[cursor]?.title" :disabled="frames.length < 2 || saving" @input="seek(Number($event.target.value))" />
          <span>{{ frames.length ? cursor + 1 : 0 }} / {{ frames.length }}</span>
        </div>
        <div v-if="frames.length > 1" class="dates">
          <button v-if="hasEarlier" :disabled="busy || saving" @click="loadEarlier">更早快照</button>
          <label>基线<select aria-label="时间轴基线" :disabled="saving" :value="base" @change="setBase(Number($event.target.value))">
            <option :value="-1">不比较</option>
            <option v-for="(f, i) in frames.slice(0, cursor)" :key="f.id" :value="i">{{ label(f) }}</option>
          </select></label>
          <ArrowRight :size="14" />
          <label>目标<select aria-label="时间轴目标" :disabled="saving" :value="cursor" @change="seek(Number($event.target.value))">
            <option v-for="(f, i) in frames" :key="f.id || 'now'" :value="i">{{ label(f) }}</option>
          </select></label>
        </div>
        <span v-else>还没有历史帧。保存一次当前图谱，即可在变化后回放。</span>
        <small v-if="result?.graph.limited">仅比较展示范围内的条目，移出不表示已从全库删除。</small>
      </div>
    </template>
  </section>
</template>

<script setup>
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { ArrowRight, Camera, History, Pause, Play, X } from '@lucide/vue'
import { message } from 'ant-design-vue'
import { researchApi } from '@/apis/research_api'
import { useUserStore } from '@/modules/identity'
import { evolutionView } from '../model/graphEvolution'
import GraphCanvas from './GraphCanvas.vue'

const props = defineProps({ kbId: { type: String, required: true }, readonly: Boolean })
const emit = defineEmits(['close'])
const user = useUserStore()
const frames = shallowRef([])
const hasEarlier = ref(false)
const result = shallowRef(null)
const conflicts = shallowRef([])
const busy = ref(false)
const saving = ref(false)
const error = ref('')
const cursor = ref(0)
const base = ref(-1)
const playing = ref(false)
let task, timer
const label = f => f.id ? new Date(f.captured_at).toLocaleString('zh-CN', { hour12: false }) + ' · #' + f.id : '当前图谱'

function stop() {
  clearTimeout(timer)
  playing.value = false
}
function begin(reset = false, keepConflicts = false) {
  task?.abort()
  task = new AbortController()
  busy.value = true
  error.value = ''
  if (reset) result.value = null
  if (!keepConflicts) conflicts.value = []
  return task.signal
}
function fail(err) {
  stop()
  result.value = null
  frames.value = []
  error.value = err.status === 403 ? '没有读取权限。' : '快照读取失败，请刷新。'
}
async function start() {
  stop()
  const signal = begin(true)
  frames.value = []
  hasEarlier.value = false
  try {
    const data = await researchApi.compareFrames(props.kbId, null, null, signal)
    if (signal.aborted) return
    frames.value = [...data.timeline.map(f => ({ ...f, id: f.frame_id })), { id: null, title: '当前图谱' }]
    hasEarlier.value = data.timeline.length >= 20
    cursor.value = frames.value.length - 1
    base.value = cursor.value - 1
    result.value = evolutionView(data)
    conflicts.value = data.fact_conflicts || []
  } catch (err) { if (!signal.aborted) fail(err) }
  finally { if (!signal.aborted) busy.value = false }
}
async function loadEarlier() {
  if (busy.value || !frames.value[0]?.id) return
  stop()
  const signal = begin(false, true)
  try {
    const page = await researchApi.earlierFrames(props.kbId, frames.value[0].id, signal)
    if (signal.aborted) return
    frames.value = [...page.items, ...frames.value]
    cursor.value += page.items.length
    if (base.value >= 0) base.value += page.items.length
    hasEarlier.value = page.has_more
  } catch (err) { if (!signal.aborted) fail(err) }
  finally { if (!signal.aborted) busy.value = false }
}
async function draw() {
  const signal = begin()
  const target = frames.value[cursor.value]
  const prior = frames.value[base.value]
  try {
    const data = prior
      ? await researchApi.compareFrames(props.kbId, prior.id, target.id, signal)
      : { target_graph: (await researchApi.frame(props.kbId, target.id, signal)).graph }
    if (signal.aborted) return
    result.value = evolutionView(data)
    conflicts.value = data.fact_conflicts || []
    if (playing.value && cursor.value < frames.value.length - 1) {
      timer = setTimeout(() => {
        if (document.hidden) return stop()
        cursor.value++
        base.value = cursor.value - 1
        draw()
      }, 3500)
    } else stop()
  } catch (err) { if (!signal.aborted) fail(err) }
  finally { if (!signal.aborted) busy.value = false }
}
function seek(i) {
  if (saving.value || i < 0 || i >= frames.value.length) return
  stop()
  cursor.value = i
  base.value = i - 1
  draw()
}
function setBase(i) {
  stop()
  base.value = i
  draw()
}
function toggle() {
  if (playing.value) return stop()
  playing.value = true
  if (cursor.value === frames.value.length - 1) { cursor.value = 0; base.value = -1 }
  draw()
}
async function capture() {
  if (props.readonly || busy.value || saving.value) return
  stop()
  saving.value = true
  const signal = begin()
  try {
    const saved = await researchApi.capture(props.kbId, '图谱快照', signal)
    if (signal.aborted) return
    message.info(saved.created ? '已保存当前图谱' : '图谱未发生变化')
    await start()
  } catch (err) { if (!signal.aborted) fail(err) }
  finally { saving.value = false; if (!signal.aborted) busy.value = false }
}
watch(() => props.kbId, start, { immediate: true, flush: 'sync' })
watch([() => user.token, () => user.isAdmin], () => { task?.abort(); stop(); result.value = null; emit('close') })
onBeforeUnmount(() => { stop(); task?.abort() })
</script>

<style scoped lang="less">
.history-scene { display:flex; flex:1; flex-direction:column; min-height:0; gap:9px; font-size:13px; color:var(--gray-800); }
.scene-title,.range,.dates,.dates label,button,.scene-title strong,.legend { display:flex; align-items:center; gap:9px; }
.scene-title { flex-wrap:wrap; strong { color:var(--main-700);font-size:15px; } span { color:var(--gray-600); margin-right:auto; } }
.scene-stage { position:relative; flex:1; min-height:0; }
button,select { border:1px solid var(--gray-150); background:var(--gray-0); padding:6px 10px; color:var(--gray-800); border-radius:8px; cursor:pointer; font-size:12px; }
button:disabled { opacity:.5;cursor:default; }
button:not(:disabled):hover { color:var(--main-700);background:var(--main-50); }
.legend { position:absolute; top:9px; left:12px; gap:6px; flex-wrap:wrap; pointer-events:none; }
.legend span { padding:5px 8px; font-size:12px; font-weight:550; border-radius:8px; background:var(--gray-0); border:1px solid var(--gray-150); }
.plus { color:var(--color-success-700); } .minus { color:var(--color-error-700); } .change { color:var(--main-700); }
.scrubber { background:var(--gray-0); border:1px solid var(--gray-150); border-radius:14px; padding:12px 16px; display:grid; gap:11px; }
.range input { min-width:0;flex:1; accent-color:var(--main-700); cursor:ew-resize; }
.dates { flex-wrap:wrap; } .dates label { min-width:0; } .dates select { min-width:0; max-width:100%; }
details { position:absolute;top:52px;right:12px;max-width:min(385px,90%);padding:10px 13px;
 background:var(--gray-0);border:1px solid var(--gray-150);border-radius:10px;max-height:43%;overflow:auto;overflow-wrap:anywhere; }
summary { cursor:pointer; color:var(--main-700); }
.loading { position:absolute; inset:0; background:var(--gray-0); opacity:.85; z-index:2; }
.loading,.empty { padding:60px;text-align:center; color:var(--gray-600); }
.notice { color:var(--color-error-700); }
</style>
