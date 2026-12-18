<template>
  <div class="rs-scroll">
    <div class="rs-grid team-grid">
      <div class="rs-main">
        <section v-if="state.can_manage" class="rs-card">
          <h2><Users :size="18" />研究团队</h2>
          <p class="rs-copy">资料分析师、事实核查员和行业研究员独立研读，主编汇总。只发送选中的资料和记忆，共调用默认对话模型 4 次。</p>
          <form class="rs-team-form" @submit.prevent="generate">
            <textarea v-model.trim="question" required rows="2" maxlength="500" aria-label="报告问题" placeholder="例如：哪几份凭证能证明这批货的去向？还有什么信息缺失？" />
            <div class="rs-row"><strong>引用来源 · {{ sources.length }}/8</strong><button type="button" class="rs-link" @click="selectLatest">选择最近更新</button></div>
            <div v-if="eligible.length" class="rs-choices">
              <label v-for="s in eligible" :key="s.id">
                <input v-model="sources" type="checkbox" :value="s.id" :disabled="sources.length >= 8 && !sources.includes(s.id)" />
                <span>{{ s.title }}</span><small>v{{ s.revision }}</small>
              </label>
            </div>
            <small v-else>先在来源页搜索或采集网页。</small>
            <small>每个来源最多发送 2,800 个字符。已勾选 {{ notes.length }} 条团队记忆，作为背景而非证据。报告按当前权限共享。</small>
            <button type="submit" class="rs-primary" :disabled="busy || !question || !sources.length || Boolean(running)">
              <Sparkles :size="15" />{{ running ? '团队研读中…' : '生成研究报告' }}
            </button>
            <p v-if="latest?.status === 'failed'" class="rs-warning">{{ latest.summary }}</p>
          </form>
        </section>
        <section class="rs-card">
          <div class="rs-row"><h2><BookOpen :size="18" />研究报告</h2>
            <select v-if="state.reports.length" :value="selectedId" aria-label="选择报告" @change="selectedId = $event.target.value">
              <option v-for="r in state.reports" :key="r.id" :value="r.id">{{ localTime(r.created_at) }} · {{ r.prompt }}</option>
            </select>
          </div>
          <article v-if="report" class="rs-report">
            <h3>{{ report.question }}</h3>
            <small>{{ localTime(report.created_at) }} · AI 研读 · {{ report.memory_count }} 条记忆参与分析</small>
            <div class="rs-options">
              <button v-for="type in ['md', 'html']" :key="type" :disabled="downloading" @click="download(type)">
                <Download :size="14" />{{ type === 'md' ? '导出 Markdown' : '导出可打印 HTML' }}
              </button>
            </div>
            <section v-for="section in report.sections" :key="section.role">
              <h4>{{ section.role }}</h4><p>{{ section.text }}</p>
              <button v-for="n in section.citations" :key="n" class="rs-cite" :title="report.references[n-1].title" @click="openSource(n)">
                [{{ n }}] {{ report.references[n-1].title }}
              </button>
            </section>
            <section v-if="archived" class="rs-archive">
              <button class="rs-link" @click="archived = null">收起快照</button>
              <h4>{{ archived.title }} · v{{ archived.version }}</h4>
              <small>{{ sourceKindLabel(archived.kind) }} · 采集于 {{ localTime(archived.captured_at) }}</small>
              <pre>{{ archived.content }}</pre>
            </section>
            <small>点击编号核对当时的来源。研究员可能误读材料，报告不会自动改写成新版本。</small>
          </article>
          <p v-else-if="error" class="rs-error" role="alert">{{ error }}<button @click="loadReport">重试</button></p>
          <p v-else class="rs-empty">{{ selectedId ? '正在读取报告…' : '暂无报告' }}</p>
        </section>
      </div>
      <aside class="rs-card rs-side">
        <h2><NotebookPen :size="17" />长期记忆 <span class="rs-count">{{ state.notes.length }}</span></h2>
        <p class="rs-copy">保存在当前知识库，团队可见。勾选后用于本次报告，最多 6 条。</p>
        <form v-if="state.can_manage" class="note-compose" @submit.prevent="save">
          <select v-model="draftCategory" aria-label="记忆分类">
            <option v-for="cat in MEMORY_CATEGORIES" :key="cat.key" :value="cat.key">{{ cat.label }}</option>
          </select>
          <textarea v-model.trim="draft" rows="3" aria-label="记忆内容" :maxlength="draftCategory === 'general' ? 1200 : 1180" required placeholder="记录明确结论、待核实事项或团队约定…" />
          <div class="rs-options">
            <button class="rs-primary" type="submit" :disabled="!draft || busy">{{ editing ? '保存修改' : '保存记忆' }}</button>
            <button v-if="editing" type="button" @click="clear">取消</button>
          </div>
        </form>
        <article v-for="n in state.notes" :key="n.id" class="rs-run">
          <small>
            <span v-if="noteMeta(n).category !== 'general'" class="rs-badge" :class="{ bad: noteMeta(n).category === 'rejected_inference' }">{{ noteMeta(n).label }}</span>
            {{ n.author }} · {{ localTime(n.updated_at) }} · v{{ n.version }}
          </small>
          <p>{{ noteMeta(n).body }}</p>
          <div v-if="state.can_manage" class="rs-options">
            <span v-if="noteMeta(n).category === 'expired'">已过期，不参与报告</span>
            <label v-else><input v-model="notes" type="checkbox" :value="n.id" :disabled="notes.length >= 6 && !notes.includes(n.id)" />用于报告</label>
            <button class="rs-link" @click="edit(n)">编辑</button>
            <button class="rs-link" :disabled="busy" @click="remove(n)">删除</button>
          </div>
        </article>
      </aside>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { BookOpen, Download, NotebookPen, Sparkles, Users } from '@lucide/vue'
import { Modal, message } from 'ant-design-vue'
import { useRoute } from 'vue-router'
import { researchApi } from '@/apis/research_api'
import { sourceKindLabel, localTime, MEMORY_CATEGORIES, parseMemoryText, formatMemoryText } from '../model/research'

const props = defineProps({ state: { type: Object, required: true }, busy: Boolean })
const emit = defineEmits(['submit', 'denied'])
const question = ref('')
const sources = ref([])
const notes = ref([])
const draft = ref('')
const draftCategory = ref('general')
const noteMeta = note => parseMemoryText(note.text)
const editing = shallowRef(null)
const route = useRoute()
const selectedId = ref(null)
const report = shallowRef(null)
const archived = shallowRef(null)
const downloading = ref(false)
const error = ref('')
let pending, citation, downloadTask, confirm
const eligible = computed(() => props.state.sources.filter(s => s.revision > 0))
const latest = computed(() => props.state.runs.find(r => r.kind === 'team'))
const running = computed(() => props.state.runs.find(r => r.kind === 'team' && ['pending', 'running'].includes(r.status)))

function selectLatest() {
  sources.value = [...new Set(props.state.feed.map(r => r.source_id))].slice(0, 8)
}
function generate() {
  const selected = sources.value.map(id => ({ id, version: eligible.value.find(s => s.id === id)?.revision }))
  const memory = notes.value.map(id => ({ id, version: props.state.notes.find(n => n.id === id)?.version }))
  emit('submit', 'team', [{ question: question.value, sources: selected, notes: memory }])
}
function edit(note) {
  const { category, body } = noteMeta(note)
  editing.value = note
  draftCategory.value = category
  draft.value = body
}
function clear() { editing.value = null; draft.value = ''; draftCategory.value = 'general' }
function save() {
  emit('submit', 'memory', [{ id: editing.value?.id, version: editing.value?.version, text: formatMemoryText(draftCategory.value, draft.value) }], clear)
}
function remove(note) {
  confirm = Modal.confirm({
    title: '删除这条团队记忆？', content: '已生成的历史报告不会随之删除。', okText: '删除', cancelText: '取消',
    onOk: () => emit('submit', 'removeMemory', [note], () => { if (editing.value?.id === note.id) clear() })
  })
}
function failed(err) {
  if ([401, 403, 423].includes(err.status)) emit('denied')
  else message.error('报告或来源读取失败，请稍后重试。')
}
async function loadReport() {
  pending?.abort()
  citation?.abort()
  downloadTask?.abort()
  downloading.value = false
  archived.value = report.value = null
  error.value = ''
  if (!selectedId.value) return
  const task = new AbortController()
  pending = task
  try {
    const data = await researchApi.report(props.state.kb_id, selectedId.value, task.signal)
    if (!task.signal.aborted && data.id === selectedId.value) report.value = data
  } catch (err) {
    if (task.signal.aborted) return
    failed(err)
    error.value = '暂时无法读取报告。'
  }
}
async function openSource(n) {
  citation?.abort()
  archived.value = null
  const task = new AbortController()
  citation = task
  try {
    const data = await researchApi.revision(props.state.kb_id, report.value.references[n - 1].id, task.signal)
    if (!task.signal.aborted) archived.value = data
  } catch (err) { if (!task.signal.aborted) failed(err) }
}
async function download(type) {
  if (downloading.value || !report.value) return
  const task = new AbortController()
  downloadTask = task
  downloading.value = true
  try {
    const data = await researchApi.download(props.state.kb_id, selectedId.value, type, task.signal)
    if (task.signal.aborted) return
    const link = document.createElement('a')
    link.href = URL.createObjectURL(data)
    link.download = '专题研究报告-' + selectedId.value.slice(0, 8) + '.' + type
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  } catch (err) { if (!task.signal.aborted) failed(err) }
  finally { if (downloadTask === task) downloading.value = false }
}
watch(selectedId, loadReport)
watch([() => route.query.report, () => props.state.reports[0]?.id], ([reportId, latestId]) => {
  selectedId.value = props.state.reports.find(r => r.id === reportId)?.id || latestId || null
}, { immediate: true })
watch(() => props.state, (next, old) => {
  // 共享记忆或来源有更新时必须重新勾选，避免静默把他人修订发送给模型。
  notes.value = notes.value.filter(id => next.notes.some(n => n.id === id && old.notes.find(x => x.id === id)?.version === n.version))
  sources.value = sources.value.filter(id => next.sources.some(n => n.id === id && old.sources.find(x => x.id === id)?.revision === n.revision))
  if (!next.can_manage) { clear(); confirm?.destroy() }
})
onBeforeUnmount(() => { pending?.abort(); citation?.abort(); downloadTask?.abort(); confirm?.destroy() })
</script>
