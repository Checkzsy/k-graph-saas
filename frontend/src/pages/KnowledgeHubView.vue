<template>
  <div class="hub" :key="section">
    <header>
      <div><h1>{{ title }}</h1><p>{{ hint }}</p></div>
      <div class="actions">
        <button type="button" aria-label="刷新中心" :disabled="loading" @click="load"><RefreshCw :size="16" /></button>
        <button v-if="section === 'research'" class="primary" @click="creating = true"><Plus :size="16" />新建专题</button>
        <RouterLink v-else class="soft" to="/extensions?tab=knowledge"><LibraryBig :size="15" />知识库</RouterLink>
      </div>
    </header>
    <p v-if="error" role="alert" class="notice">{{ error }} <button @click="load">重试</button></p>
    <div v-else-if="!data" class="empty" role="status">正在读取可访问的知识库…</div>
    <template v-if="data">
      <div v-if="section === 'memories'" class="memory-hub">
        <div class="filters">
          <label><Search :size="16" /><input type="search" v-model="query" maxlength="200" placeholder="搜索内容或知识库" aria-label="检索长期记忆" /></label>
          <select v-model="kb" aria-label="知识库范围"><option value="">全部知识库</option>
            <option v-for="c in data.kbs" :key="c.kb_id" :value="c.kb_id">{{ c.name }}</option>
          </select>
        </div>
        <nav class="chips" aria-label="筛选记忆">
          <button :aria-pressed="!category" @click="category = ''">全部 {{ totalNotes }}</button>
          <button v-for="c in MEMORY_CATEGORIES" :key="c.key" :aria-pressed="category === c.key" @click="category = c.key">
            {{ c.label }} {{ data.counts[c.key] || 0 }}
          </button>
        </nav>
        <div v-if="data.items.length" class="cards">
          <article v-for="n in data.items" :key="n.id" class="memory">
            <div class="row"><span class="tag" :class="n.category">{{ label(n.category) }}</span><small>v{{ n.version }} · {{ localTime(n.updated_at) }}</small></div>
            <p>{{ n.body }}</p>
            <div class="row">
              <RouterLink :to="toKb(n.kb_id, 'team')">{{ n.kb_name }} <ArrowUpRight :size="14" /></RouterLink>
              <button v-if="n.can_manage" @click="openEdit(n)"><Pencil :size="13" />编辑</button>
            </div>
          </article>
        </div>
        <p v-else class="empty">没有匹配的记忆。在专题的研究团队中保存一条，或更换筛选条件。</p>
        <p v-if="data.truncated">只展示最近 200 条匹配记录，请缩小搜索范围。</p>
        <a-modal :open="Boolean(editing)" title="修改团队记忆" ok-text="保存" cancel-text="取消" :confirm-loading="saving" @ok="saveNote" @cancel="editing = null">
          <template v-if="editing">
            <p>{{ editing.kb_name }} · 此修改对该知识库有权限的成员可见。</p>
            <select v-model="editing.category" aria-label="设置记忆分类"><option v-for="c in MEMORY_CATEGORIES" :key="c.key" :value="c.key">{{ c.label }}</option></select>
            <a-textarea v-model:value="editing.body" :rows="5" :maxlength="1200" aria-label="记忆正文" />
          </template>
        </a-modal>
      </div>
      <template v-else>
        <div v-if="section !== 'explore'" class="metrics">
          <article v-for="[key, name, icon] in metrics" :key="key"><component :is="icon" :size="18" />{{ name }}<strong>{{ data.summary[key] }}</strong></article>
        </div>
        <div v-if="!cards.length" class="empty"><LibraryBig :size="32" /><h2>暂无可读取的本地知识库</h2>
          <RouterLink to="/research">前往深度研究创建专题</RouterLink></div>
        <section v-else-if="section === 'explore'" class="explore">
          <aside>
            <h2>图谱范围 <small>{{ selected.length }} / 4</small></h2>
            <p>选取知识库并排查看，同名实体不自动合并。</p>
            <label v-for="c in cards" :key="c.kb_id">
              <input v-model="selected" type="checkbox" :value="c.kb_id" :disabled="selected.length >= 4 && !selected.includes(c.kb_id)" />
              <span>{{ c.name }}</span>
              <RouterLink :aria-label="'打开' + c.name + '的二维图谱'" :to="toKb(c.kb_id, 'graph')">2D ↗</RouterLink>
            </label>
          </aside>
          <div class="graph">
            <GraphSpace v-if="graph" :graph="graph" />
            <div v-else class="empty" role="status">{{ graphError || (selected.length ? '正在加载图谱…' : '请至少勾选一个知识库。') }}</div>
            <div v-if="graph" class="row"><span>{{ graph.nodes.length }} 个实体 · {{ graph.edges.length }} 条关系</span>
              <span>鼠标拖动旋转 · 点击节点查看原关系</span></div>
          </div>
        </section>
        <template v-else-if="section === 'research'">
          <div class="row"><h2>我的专题</h2><small>联网搜索、订阅和模型调用使用当前实例配置</small></div>
          <div class="cards">
            <article v-for="c in cards" :key="c.kb_id">
              <div class="row"><span class="emblem"><Telescope :size="20" /></span><span class="tag">{{ c.can_manage ? '可管理' : '只读' }}</span></div>
              <h3>{{ c.name }}</h3><p>{{ c.description || '进入专题，查看已收集的资料和版本。' }}</p>
              <small>{{ c.source_count }} 个来源 · {{ c.monitored_count }} 个订阅 · {{ c.memory_count }} 条记忆</small>
              <div class="row links"><RouterLink :to="toKb(c.kb_id, 'sources')">研究来源 <ArrowUpRight :size="13" /></RouterLink>
                <RouterLink :to="toKb(c.kb_id, 'team')">团队与报告</RouterLink></div>
            </article>
          </div>
        </template>
        <template v-else>
          <div class="filters">
            <select v-model="kb" aria-label="情报知识库"><option value="">全部知识库</option><option v-for="c in cards" :key="c.kb_id" :value="c.kb_id">{{ c.name }}</option></select>
            <select v-model="channel" aria-label="来源分类"><option value="">所有渠道</option><option v-for="(c, key) in SOURCE_CHANNELS" :key="key" :value="key">{{ c.label }}</option></select>
            <label><input type="checkbox" v-model="unread" />只看未读</label>
            <small>更新于 {{ lastSync }} · 分类是渠道提示，不是事实核验</small>
          </div>
          <div class="intel">
            <div>
              <h2>近期动态 <small>最近 40 条</small></h2>
              <p class="empty" v-if="!feed.length">当前筛选没有匹配的动态。</p>
              <article v-for="item in feed" :key="item.id" class="story">
                <div class="row"><span class="tag" :class="item.channel">{{ SOURCE_CHANNELS[item.channel]?.label }}</span>
                  <small>{{ item.kb_name }} · {{ localTime(item.captured_at) }} · v{{ item.version }}</small></div>
                <h3><i v-if="item.unread" />{{ item.title }}</h3><p>{{ item.excerpt }}</p>
                <div class="row"><a :href="item.url" target="_blank" rel="noopener noreferrer">打开来源 ↗</a>
                  <RouterLink :to="toKb(item.kb_id, 'history', item)">对比版本与影响 →</RouterLink></div>
              </article>
            </div>
            <aside><h2>来源分布</h2>
              <div v-for="(c, key) in SOURCE_CHANNELS" :key="key" class="bar">
                <div class="row">{{ c.label }}<strong>{{ data.channel_counts[key] || 0 }}</strong></div>
                <progress :value="data.channel_counts[key] || 0" :max="data.summary.total_sources || 1" />
              </div>
              <h2>知识库大屏</h2>
              <RouterLink v-for="c in cards" :key="c.kb_id" class="board-link" :to="toKb(c.kb_id, 'board')">
                <Monitor :size="15" />{{ c.name }} <small>{{ c.unread }} 未读</small>
              </RouterLink>
            </aside>
          </div>
        </template>
      </template>
    </template>
    <ResearchTopicModal v-if="creating" @close="creating = false" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ArrowUpRight, Bell, Database, LibraryBig, Monitor, NotebookTabs, Pencil, Plus, RefreshCw, Search, Telescope } from '@lucide/vue'
import { message } from 'ant-design-vue'
import { useUserStore } from '@/modules/identity'
import { researchApi } from '@/apis/research_api'
import { healthApi } from '@/apis/system_api'
import { MEMORY_CATEGORIES, SOURCE_CHANNELS, formatMemoryText, localTime } from '@/modules/knowledge'
import GraphSpace from '@/modules/knowledge/ui/GraphSpace.vue'
import ResearchTopicModal from '@/modules/knowledge/ui/ResearchTopicModal.vue'

const props = defineProps({ section: { type: String, required: true } })
const copy = {
  explore: ['探索图谱', '在立体视图探索关系，或进入单库 2D 画布分析路径和历史。'],
  research: ['深度研究', '从研究问题出发，收集来源、组织证据，生成可核查的报告。'],
  intelligence: ['情报中心', '跟踪可读知识库中的来源与变化，打开历史快照复核影响。'],
  memories: ['记忆中心', '跨知识库查找已保存的结论、推断和待核实问题。']
}
const title = computed(() => copy[props.section][0])
const hint = computed(() => copy[props.section][1])
const metrics = [['kb_count', '本地知识库', LibraryBig], ['total_sources', '研究来源', Database], ['total_unread', '未读变化', Bell], ['total_memories', '团队记忆', NotebookTabs]]
const user = useUserStore()
const data = shallowRef(null)
const selected = ref([])
const graph = shallowRef(null)
const graphError = ref('')
const error = ref('')
const kb = ref('')
const query = ref('')
const category = ref('')
const channel = ref('')
const unread = ref(false)
const creating = ref(false)
const loading = ref(false)
const lastSync = ref('')
const editing = ref(null)
const saving = ref(false)
const cards = computed(() => data.value?.kb_cards || [])
const totalNotes = computed(() => Object.values(data.value?.counts || {}).reduce((a, b) => a + b, 0))
const feed = computed(() => (data.value?.recent_changes || []).filter(r =>
  (!kb.value || r.kb_id === kb.value) && (!channel.value || r.channel === channel.value) && (!unread.value || r.unread)))
const label = key => MEMORY_CATEGORIES.find(c => c.key === key)?.label || '通用记忆'
function toKb(id, view, item) {
  const target = view === 'graph' ? { section: 'graph' } : { section: 'research', view }
  if (item) Object.assign(target, { source: item.source_id, revision: item.id })
  return { name: 'ExtensionKnowledgeBaseDetail', params: { kbId: id }, query: target }
}

let request, scene, editRequest, timer
let available = false
let initialSelection = true
function clear() {
  clearTimeout(timer)
  request?.abort()
  scene?.abort()
  editRequest?.abort()
  data.value = graph.value = editing.value = null
  creating.value = false
  initialSelection = true
  selected.value = []
  query.value = kb.value = category.value = channel.value = error.value = graphError.value = ''
  unread.value = saving.value = false
}
async function load() {
  request?.abort()
  clearTimeout(timer)
  const task = new AbortController()
  request = task
  loading.value = true
  error.value = ''
  try {
    if (!user.token || !user.isAdmin) throw Error('没有访问权限')
    if (!available) {
      const info = await healthApi.getDiscovery()
      if (task.signal.aborted) return
      available = info?.capabilities?.features?.knowledge === true
      if (!available) throw Error('此实例尚未启用知识库。')
    }
    const result = props.section === 'memories'
      ? await researchApi.hubMemories({ q: query.value.trim(), category: category.value, kb_id: kb.value }, task.signal)
      : await researchApi.hubOverview(task.signal)
    if (task.signal.aborted) return
    data.value = result
    lastSync.value = new Date().toLocaleTimeString('zh-CN', { hour12: false })
    if (props.section === 'explore') {
      const allowed = selected.value.filter(id => result.kb_cards.some(c => c.kb_id === id))
      selected.value = initialSelection ? result.kb_cards.slice(0, 2).map(c => c.kb_id) : allowed
      initialSelection = false
    } else if (props.section === 'memories' && editing.value) {
      const edited = editing.value
      if (!result.items.some(n => n.id === edited.id && n.kb_id === edited.kb_id && n.can_manage)) {
        editRequest?.abort()
        editing.value = null
        saving.value = false
      }
    }
  } catch (err) {
    if (task.signal.aborted) return
    data.value = graph.value = editing.value = null
    error.value = err.message || '读取失败，请重试。'
  } finally {
    if (!task.signal.aborted) {
      loading.value = false
      if (props.section === 'intelligence' && !document.hidden) timer = setTimeout(load, 15000)
    }
  }
}
async function loadGraph() {
  scene?.abort()
  graph.value = null
  graphError.value = ''
  if (props.section !== 'explore' || !selected.value.length) return
  const task = new AbortController()
  scene = task
  try {
    const result = await researchApi.hubGraph(selected.value, task.signal)
    if (task.signal.aborted) return
    const names = new Map(cards.value.map(c => [c.kb_id, c.name]))
    if (!selected.value.every(id => names.has(id))) return
    graph.value = { ...result, nodes: result.nodes.map(n => ({ ...n, type: names.get(n.kb_id) + ' · ' + n.type })) }
  } catch (err) {
    if (!task.signal.aborted) graphError.value = err.message || '图谱加载失败。'
  }
}
async function saveNote() {
  const note = editing.value
  if (!note || !note.body.trim() || saving.value) return
  const text = formatMemoryText(note.category, note.body)
  if (text.length > 1200) return message.warning('记忆连同标签不能超过 1,200 字符。')
  const task = new AbortController()
  editRequest = task
  saving.value = true
  try {
    await researchApi.memory(note.kb_id, { ...note, text }, task.signal)
    if (task.signal.aborted) return
    editing.value = null
    await load()
  } catch (err) {
    if (!task.signal.aborted) {
      message.error(err.message)
      if ([401, 403, 404].includes(err.status)) clear()
      await load()
    }
  } finally { if (!task.signal.aborted) saving.value = false }
}
function openEdit(note) { editing.value = { ...note } }
function visibility() { clearTimeout(timer); if (!document.hidden) load() }
watch(selected, loadGraph)
watch([query, kb, category], () => {
  if (props.section !== 'memories') return
  request?.abort()
  clearTimeout(timer)
  timer = setTimeout(load, 240)
})
watch([() => props.section, () => user.token, () => user.isAdmin], () => {
  clear()
  available = false
  load()
}, { flush: 'sync' })
onMounted(() => { load(); document.addEventListener('visibilitychange', visibility) })
onBeforeUnmount(() => { clear(); document.removeEventListener('visibilitychange', visibility) })
</script>

<style scoped lang="less">
.hub {
  height: 100%; min-width: 0; overflow: auto; padding: 26px clamp(18px, 3vw, 50px) 36px;
  color: var(--gray-900); background: var(--gray-10); font-size: 14px; container-type: inline-size;
  header, .actions, .row, .filters, .chips, .metrics article, .board-link, .explore label { display: flex; align-items: center; gap: 10px; }
  header, .row { justify-content: space-between; }
  header { margin-bottom: 22px; flex-wrap: wrap; }
  h1, h2, h3, p { margin: 0; color: inherit; }
  h1 { font-size: 24px; letter-spacing: -.6px; font-weight: 650; }
  h2 { font-size: 16px; margin: 16px 0 12px; font-weight: 620; }
  h3 { font-size: 16px; line-height: 1.45; margin: 12px 0 7px; }
  p { line-height: 1.65; color: var(--gray-600); margin-top: 5px; }
  small { color: var(--gray-600); font-size: 12px; }
  button, select, .soft, .filters label {
    display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 13px;
    border: 1px solid var(--gray-150); background: var(--gray-0); color: var(--gray-800); padding: 8px 12px; border-radius: 9px;
  }
  button, select { cursor: pointer; }
  button:not(:disabled):hover, .soft:hover, .chips button[aria-pressed=true] { background: var(--main-50); color: var(--main-700); border-color: var(--main-200); }
  .primary { background: var(--main-700); color: var(--color-on-primary); border-color: transparent; }
  .primary:not(:disabled):hover { background: var(--main-800); color: var(--color-on-primary); }
  a { color: var(--main-700); text-decoration: none; }
  .metrics, .cards, .intel, .explore { display: grid; gap: 14px; min-width: 0; }
  .metrics { grid-template-columns: repeat(4, minmax(0, 1fr)); margin-bottom: 21px; }
  article, aside { min-width: 0; padding: 19px; border-radius: 14px; background: var(--gray-0); border: 1px solid var(--gray-150); overflow-wrap: anywhere; }
  .metrics article { font-size: 13px; color: var(--gray-700); padding: 14px; }
  .metrics strong { margin-left: auto; font-size: 23px; color: var(--gray-900); font-variant-numeric: tabular-nums; }
  .metrics svg, .emblem { color: var(--main-600); }
  .cards { grid-template-columns: repeat(auto-fill, minmax(min(290px, 100%), 1fr)); }
  .cards article { display: flex; flex-direction: column; }
  .cards p { flex: 1; margin: 6px 0 12px; white-space: pre-wrap; }
  .memory p { color: var(--gray-900); line-height: 1.8; margin: 16px 0; }
  .tag { font-size: 12px; font-weight: 550; border-radius: 8px; background: var(--main-50); color: var(--main-700); padding: 4px 9px; flex: none; }
  .confirmed_fact, .official_release { background: #22b48618; color: var(--color-success-700); }
  .rejected_inference { background: #ef63551a; color: var(--color-error-700); }
  .expired { background: var(--gray-100); color: var(--gray-600); }
  .open_question, .unverified { background: #f0a84025; color: var(--gray-800); }
  .links { border-top: 1px solid var(--gray-150); margin-top: 14px; padding-top: 13px; }
  .links a, .row a { font-size: 13px; display: inline-flex; align-items: center; gap: 5px; }
  .chips, .filters { margin-bottom: 18px; flex-wrap: wrap; }
  .filters label { flex: none; }
  .filters input { min-width: 0; border: 0; outline: none; background: transparent; color: inherit; }
  .filters label:focus-within { outline: 2px solid var(--main-400); }
  select { max-width: min(100%, 320px); }
  .intel { grid-template-columns: minmax(0, 1fr) minmax(240px, 29%); align-items: start; }
  .story + .story { margin-top: 10px; }
  .story p { margin: 0 0 14px; }
  .story h3 i { display:inline-block; width:8px; height:8px; background:var(--main-600); border-radius:50%; margin-right:6px; }
  aside h2:first-child { margin-top: 0; }
  .bar { margin: 12px 0; }
  progress { width: 100%; height: 6px; accent-color: var(--main-600); }
  .board-link { padding: 10px 0; border-top: 1px solid var(--gray-150); }
  .board-link small, .explore a { margin-left: auto; white-space: nowrap; }
  .explore { height: calc(100% - 100px); min-height: 420px; grid-template-columns: 260px minmax(0, 1fr); }
  .explore aside { overflow: auto; }
  .explore aside p { font-size: 12px; margin-bottom: 15px; }
  .explore label { border-bottom: 1px solid var(--gray-150); padding: 13px 0; cursor: pointer; }
  .explore input { accent-color: var(--main-700); }
  .graph { min-width: 0; min-height: 340px; display: grid; grid-template-rows: minmax(0,1fr) auto; gap: 9px; color: var(--gray-600); font-size: 12px; }
  .empty { color: var(--gray-600); text-align: center; padding: 64px 8px; }
  .notice { color: var(--color-error-700); }
  @container (max-width: 810px) {
    .metrics { grid-template-columns: 1fr 1fr; }
    .intel, .explore { grid-template-columns: 1fr; }
    .explore { height: auto; }
    .explore aside { max-height: 210px; }
    .graph { height: 430px; }
  }
}
</style>
