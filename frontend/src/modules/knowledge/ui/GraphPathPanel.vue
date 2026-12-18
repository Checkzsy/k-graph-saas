<template>
  <aside class="path-panel" aria-label="路径分析">
    <header>
      <span><Route :size="17" />路径分析</span>
      <button
        v-if="steps && !stale"
        type="button"
        class="download"
        :disabled="Boolean(busy)"
        aria-label="交互报告" title="导出离线可交互的 HTML 故事报告（含分步图解、分块摘录与打印 PDF）"
        @click="run('story')"
      >
        <FileCode2 :size="14" />{{ busy === 'story' ? '生成中…' : '交互报告' }}
      </button>
      <button
        v-if="steps && !stale"
        type="button"
        class="download"
        :disabled="Boolean(busy)"
        title="重新核验并下载 Markdown 证据，不含 AI 讲解"
        @click="run('download')"
      >
        <Download :size="14" />{{ busy === 'download' ? '核验中…' : '导出证据' }}
      </button>
      <button type="button" class="icon-btn" aria-label="关闭路径分析" @click="emit('close')">
        <X :size="16" />
      </button>
    </header>
    <div ref="scroll" class="path-scroll">
      <div class="path-controls">
        <div class="endpoints">
          <div class="selects">
            <label v-for="point in endpoints" :key="point.key">
              <span>{{ point.label }}</span>
              <a-select
                :value="selection[point.key] || undefined"
                :aria-label="point.label"
                :placeholder="'选择' + point.label"
                :options="options"
                :filter-option="filterOption"
                :dropdown-match-select-width="false"
                size="small"
                show-search
                allow-clear
                @change="setEndpoint(point.key, $event)"
              />
            </label>
          </div>
          <button type="button" class="icon-btn swap" aria-label="交换起点和终点" title="交换起点和终点" @click="swap">
            <ArrowUpDown :size="16" />
          </button>
        </div>
        <div class="path-mode">
          <a-checkbox v-model:checked="reverse">允许逆向查找</a-checkbox>
          <button type="button" class="reset" @click="reset">清空</button>
        </div>
      </div>
      <div v-if="!path.length" class="path-empty" role="status">
        <Waypoints :size="29" :stroke-width="1.5" />
        <strong>{{ emptyHint }}</strong>
        <p>{{ help }}</p>
      </div>
      <template v-else>
        <div class="path-label">
          <span>当前视图 · {{ path.length }} 跳</span>
          <span>箭头表示原始关系方向</span>
        </div>
        <ol ref="list" class="path-list">
          <li v-for="(step, i) in path" :key="step.edge.id">
            <button
              type="button"
              class="path-step"
              :aria-current="i === active ? 'step' : undefined"
              :title="stepLabel(step)"
              :aria-label="stepLabel(step)"
              @click="selectStep(i)"
            >
              <span class="step-index">{{ i + 1 }}</span>
              <strong>{{ labels.get(step.from) }}</strong>
              <span class="relation">
                <ArrowLeft v-if="step.reverse" :size="14" />
                <span>{{ step.edge.type }}</span>
                <ArrowRight v-if="!step.reverse" :size="14" />
              </span>
              <strong>{{ labels.get(step.to) }}</strong>
            </button>
          </li>
        </ol>
        <div v-if="path.length > 1" class="pager">
          <button type="button" :disabled="active === 0" @click="selectStep(active - 1)">
            <ChevronLeft :size="14" />上一步
          </button>
          <button type="button" :aria-pressed="playing" @click="togglePlayback">
            <component :is="playing ? Pause : Play" :size="12" />
            {{ playing ? '暂停' : '播放' }} · {{ active + 1 }}/{{ path.length }}
          </button>
          <button type="button" :disabled="active === path.length - 1" @click="selectStep(active + 1)">
            下一步<ChevronRight :size="14" />
          </button>
        </div>
        <p v-if="path[active].reverse" class="reverse-hint">逆向阅读 · 原关系为 {{ originalFact(path[active]) }}</p>
        <p v-if="error" class="explain-error" role="alert">{{ error }}</p>
        <div v-if="!stale" class="narration">
          <div v-if="answer" class="answer" aria-live="polite">
            <strong><Sparkles :size="14" />AI 讲解</strong>
            <p>{{ answer.summary }}</p>
            <p class="note">第 {{ active + 1 }} 步 · {{ answer.steps[active].text }}</p>
            <small>AI 解读仅供辅助，请核对来源文档。</small>
          </div>
          <template v-else-if="steps">
            <a-button type="primary" block :loading="busy === 'explain'" :disabled="busy === 'download' || busy === 'story'" @click="run('explain')">
              <template #icon><Sparkles v-if="busy !== 'explain'" :size="15" /></template>
              {{ busy === 'explain' ? '正在讲解…' : 'AI 讲解路径' }}
            </a-button>
            <small>点击后将关系及每步最多 1,200 字符的索引分块发送给默认模型。</small>
          </template>
          <small v-else>{{ path.length > 8 ? '讲解和导出最多支持 8 跳，请选择更短的一段。' : '部分关系缺少精确来源，仅提供逐步浏览。' }}</small>
        </div>
        <GraphSources
          v-if="!stale"
          :kb-id="kbId"
          :file-id="fileId"
          :record="path[active].edge"
          :generation="answer?.steps[active]?.generation"
          @invalid="invalidateAnswer"
          @preview="playing = false"
        />
      </template>
    </div>
  </aside>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ArrowLeft, ArrowRight, ArrowUpDown, ChevronLeft, ChevronRight, Download, FileCode2, Pause, Play, Route, Sparkles, Waypoints, X } from '@lucide/vue'
import { graphApi } from '@/apis/graph_api'
import { useUserStore } from '@/modules/identity'
import { graphEntities, matchesExplanation, pathReferences, shortestPath } from '../model/graphPath'
import GraphSources from './GraphSources.vue'

const props = defineProps({
  kbId: { type: String, required: true },
  fileId: { type: String, default: null },
  graphData: { type: Object, required: true },
  initial: { type: Object, required: true }
})
const emit = defineEmits(['close', 'trace'])
const user = useUserStore()
const selection = reactive({ start: props.initial.start || '', end: props.initial.end || '' })
const pinnedEdge = ref(props.initial.edge || null)
const endpoints = [{ key: 'start', label: '起点' }, { key: 'end', label: '终点' }]
const reverse = ref(true)
const active = ref(0)
const playing = ref(false)
const scroll = ref(null)
const list = ref(null)
const busy = ref('')
const error = ref('')
const answer = ref(null)
const stale = ref(false)
let pending
const entities = computed(() => graphEntities(props.graphData.nodes))
const labels = computed(() => new Map(entities.value.map(n => [String(n.id), n.name])))
const options = computed(() => entities.value.map(n => ({
  value: String(n.id), label: n.name + ' · ' + (n.type || '实体')
})))
const path = computed(() => {
  const edge = pinnedEdge.value
  if (edge && labels.value.has(selection.start) && labels.value.has(selection.end)) {
    return [{ from: selection.start, to: selection.end, edge, reverse: false }]
  }
  return shortestPath(props.graphData.nodes, props.graphData.edges, selection.start, selection.end, reverse.value)
})
const steps = computed(() => pathReferences(path.value))
const emptyHint = computed(() => {
  if (!selection.start || !selection.end) return '选择两个实体'
  if (selection.start === selection.end) return '起点与终点相同'
  return '当前视图内未找到路径'
})
const help = computed(() => {
  if (!selection.start || !selection.end) return '在图上依次点击节点，或在上方搜索起点和终点。只分析已加载的关系。'
  if (selection.start === selection.end) return '请改选一个不同的实体。'
  return reverse.value ? '可调整搜索范围或节点上限后再试。未加载的路径不在结果中。' : '可尝试允许逆向查找。'
})

function originalFact({ edge }) {
  return [labels.value.get(String(edge.source_id)), edge.type, labels.value.get(String(edge.target_id))].join(' → ')
}

function stepLabel(step) {
  return (step.reverse ? '逆向阅读：' : '') + originalFact(step)
}

function filterOption(input, option) {
  return option.label.toLowerCase().includes(input.trim().toLowerCase())
}

function setEndpoint(key, id) {
  pinnedEdge.value = null
  selection[key] = id || ''
}

function reset() {
  pinnedEdge.value = null
  selection.start = ''
  selection.end = ''
}

function swap() {
  pinnedEdge.value = null
  const start = selection.start
  selection.start = selection.end
  selection.end = start
}

/** 点击画布补全端点，完整路径上再次选点则开始新的路径。 */
function pickNode(id) {
  if (!labels.value.has(id)) return
  if (selection.start && selection.end) reset()
  setEndpoint(selection.start ? 'end' : 'start', id)
}

/** 已选路径上的边只切换当前步，不丢弃整条路径和讲解。 */
function pickEdge(id) {
  const index = path.value.findIndex(step => step.edge.id === id)
  if (index < 0) return false
  selectStep(index)
  return true
}

function selectStep(index) {
  playing.value = false
  active.value = index
}

function togglePlayback() {
  if (!playing.value && active.value === path.value.length - 1) active.value = 0
  playing.value = !playing.value
}

watch([playing, active], ([play, index], _, onCleanup) => {
  const el = list.value
  const row = el?.children[index]
  if (row && row.offsetTop < el.scrollTop) el.scrollTop = row.offsetTop
  if (row && row.offsetTop + row.offsetHeight > el.scrollTop + el.clientHeight) {
    el.scrollTop = row.offsetTop + row.offsetHeight - el.clientHeight
  }
  if (!play) return
  if (index >= path.value.length - 1) {
    playing.value = false
    return
  }
  const timer = setTimeout(() => {
    if (document.hidden) playing.value = false
    else active.value++
  }, 3500)
  onCleanup(() => clearTimeout(timer))
}, { flush: 'post' })

function invalidateAnswer() {
  playing.value = false
  pending?.abort()
  pending = null
  busy.value = ''
  answer.value = null
  error.value = ''
}

watch([path, () => props.kbId, () => props.fileId, () => user.token, () => user.isAdmin], () => {
  active.value = 0
  stale.value = false
  if (scroll.value) scroll.value.scrollTop = 0
  invalidateAnswer()
}, { flush: 'sync' })

watch([path, active, () => selection.start, () => selection.end], () => {
  emit('trace', { steps: path.value, index: active.value, start: selection.start || selection.end })
}, { immediate: true })

/** 讲解与导出始终由用户发起；路径或登录状态切换后不展示也不下载旧结果。 */
async function run(action) {
  if (busy.value || stale.value || !steps.value || !user.token || !user.isAdmin) return
  playing.value = false
  const request = new AbortController()
  pending = request
  const current = steps.value
  busy.value = action
  error.value = ''
  try {
    if (action === 'download' || action === 'story') {
      const download = action === 'story' ? graphApi.downloadStory : graphApi.downloadPath
      const blob = await download(props.kbId, current, props.fileId, request.signal)
      if (request.signal.aborted) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = action === 'story' ? '图谱证据故事.html' : '图谱路径证据.md'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      return
    }
    const data = await graphApi.explainPath(props.kbId, current, props.fileId, request.signal)
    if (request.signal.aborted) return
    if (!matchesExplanation(current, data)) throw new Error('invalid steps')
    answer.value = data
  } catch (cause) {
    if (request.signal.aborted) return
    if ([401, 403, 404, 409, 423].includes(cause.status)) {
      answer.value = null
      stale.value = true
      error.value = cause.status === 409 ? '证据有变化，请重新加载图谱。' : '来源不可用或没有读取权限。'
      return
    }
    if (cause.status === 422) error.value = '路径无效，请重新选择起点和终点。'
    else if (action !== 'explain') error.value = '证据导出失败，请稍后重试。'
    else error.value = cause.status === 504 ? '讲解超时，可重试或直接查看原文。' : '讲解暂不可用，请检查默认模型配置。仍可逐步查看原文。'
  } finally {
    if (pending === request) {
      pending = null
      busy.value = ''
    }
  }
}

onBeforeUnmount(invalidateAnswer)
defineExpose({ pickNode, pickEdge })
</script>

<style scoped lang="less">
.path-panel {
  width: clamp(312px, 26vw, 388px);
  flex: none;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  background: var(--gray-0);
  border: 1px solid var(--gray-150);
  border-radius: 14px;
  color: var(--gray-900);
  font-size: 13px;
  container-type: inline-size;
}
header, header > span, .endpoints, .path-mode, .selects label, .pager, .pager button, .download,
.path-label, .path-step, .relation, .answer strong {
  display: flex;
  gap: 8px;
  align-items: center;
}
header, .path-mode, .pager, .path-label { justify-content: space-between; }
header {
  padding: 9px 14px;
  border-bottom: 1px solid var(--gray-150);
  > span { font-size: 15px; font-weight: 650; margin-right: auto; }
  :deep(svg) { color: var(--main-700); }
}
.path-controls { margin-bottom: 12px; padding-bottom: 9px; border-bottom: 1px solid var(--gray-150); }
.selects { flex: 1; min-width: 0; display: grid; gap: 6px; }
.selects label {
  color: var(--gray-600);
  font-size: 12px;
  padding: 4px 6px 4px 10px;
  background: var(--gray-10);
  border-radius: 9px;
  border: 1px solid var(--gray-150);
  min-width: 0;
  > span { flex-shrink: 0; }
  &:focus-within { border-color: var(--main-400); }
}
.selects :deep(.ant-select) { flex: 1; min-width: 0; }
.selects :deep(.ant-select-selector) { background: transparent !important; border: none !important; box-shadow: none !important; }
.path-mode { margin-top: 8px; }
.path-mode :deep(.ant-checkbox-wrapper) { font-size: 12px; }
button:not(.ant-btn) { cursor: pointer; border: 0; background: transparent; color: var(--gray-700); padding: 0; font: inherit; }
button:focus-visible { outline: 2px solid var(--main-500); outline-offset: 1px; }
.icon-btn { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; }
button.icon-btn:hover, button.swap, button.download:hover { color: var(--main-700); background: var(--main-50); }
button.reset, button.download, .pager button { font-size: 12px; color: var(--main-700); }
button.download { white-space: nowrap; border-radius: 7px; padding: 5px 4px; gap: 5px; }
.path-scroll { overflow: auto; min-height: 0; flex: 1; padding: 12px 14px 14px; }
.path-empty { padding: 36px 8px; text-align: center; color: var(--gray-600); }
.path-empty :deep(svg) { display: block; margin: 0 auto 12px; color: var(--main-500); }
.path-empty strong { font-size: 15px; font-weight: 650; color: var(--gray-900); }
.path-empty p { margin: 7px auto; max-width: 220px; line-height: 1.7; }
.path-label { color: var(--gray-600); font-size: 12px; }
.path-list { position: relative; padding: 0; list-style: none; display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; margin: 8px 0; max-height: 182px; overflow: auto; }
button.path-step {
  width: 100%; padding: 7px 9px; text-align: left; border-radius: 9px;
  background: var(--gray-20); border: 1px solid transparent;
  &[aria-current], &:hover { background: var(--main-50); color: var(--main-800); border-color: var(--main-100); }
  &[aria-current] .step-index { background: var(--main-700); color: var(--color-on-primary); }
}
.step-index {
  display: grid; place-items: center; width: 21px; height: 21px; flex: none; border-radius: 50%;
  font-size: 11px; color: var(--gray-600); background: var(--gray-100); font-weight: 600;
}
.path-step strong, .relation span { font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.relation { gap: 4px; font-size: 12px; max-width: 34%; min-width: 0; color: var(--main-700); }
.relation :deep(svg) { flex: none; }
.pager { padding: 0 2px 8px; color: var(--gray-600); }
.pager button { min-height: 28px; gap: 4px; }
.pager button:disabled, button.download:disabled { color: var(--gray-400); cursor: default; }
.narration :deep(.ant-btn) { display: flex; justify-content: center; align-items: center; gap: 6px; border-radius: 9px; }
.narration small, .reverse-hint { display: block; font-size: 12px; line-height: 1.6; color: var(--gray-600); margin: 6px 0 0; }
.reverse-hint { margin: 0 0 8px; overflow-wrap: anywhere; }
.explain-error { color: var(--color-error-700); }
.answer { padding: 10px 12px; border-radius: 12px; background: var(--main-30); border: 1px solid var(--main-100); line-height: 1.6; overflow-wrap: anywhere; }
.answer strong { font-weight: 600; color: var(--main-700); }
.answer p { margin: 5px 0 0; }
.note { border-top: 1px solid var(--main-100); padding-top: 6px; }
@media (max-width: 1050px) { .path-panel { width: 290px; } }
@container (max-width: 330px) {
  header { gap: 4px; padding-inline: 8px; }
  header > span { font-size: 13px; }
  button.download :deep(svg) { display: none; }
}
@container (min-width: 430px) {
  .selects { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .swap :deep(svg) { transform: rotate(90deg); }
}
@media (prefers-reduced-motion: no-preference) {
  .path-panel, .answer { animation: path-in .28s var(--ease-out-graph); }
  .path-step { transition: background-color .18s; }
  @keyframes path-in { from { transform: translateX(8px); opacity: .15; } to { transform: none; opacity: 1; } }
}
</style>
