<template>
  <div class="rs-timeline">
    <div class="rs-options timeline-tools">
      <select aria-label="时间轴来源" :value="sourceId || ''" @change="emit('source', $event.target.value || null)">
        <option value="">所有来源</option>
        <option v-for="item in state.sources" :key="item.id" :value="item.id">{{ item.title }}</option>
      </select>
      <button type="button" :disabled="!items.length || loading" @click="toggle">
        <component :is="playing ? Pause : Play" :size="14" />{{ playing ? '暂停' : '历史回放' }}
      </button>
      <button v-if="newest && state.unread" :disabled="busy" class="rs-link" @click="emit('submit', 'read', [newest])">全部标为已读 · {{ state.unread }}</button>
      <small v-if="playing">从已载入的最早版本开始，每 4 秒切换</small>
    </div>
    <p v-if="issue" class="rs-error" role="alert">{{ issue }}<button @click="load()">重新加载</button></p>
    <p v-if="!items.length && !issue" class="rs-empty">{{ loading ? '正在读取时间轴…' : '采集完成后，首次收录和后续变化都会显示在这里。' }}</p>
    <div v-if="items.length" class="rs-split">
      <div ref="list" class="rs-events rs-card">
        <button v-for="event in items" :key="event.id" :aria-current="event.id === active ? 'true' : undefined" @click="select(event.id)">
          <small>{{ localTime(event.captured_at) }} · v{{ event.version }} <i v-if="event.version > 1 && event.id > state.through">未读</i></small>
          <strong>{{ event.title }}</strong>
          <small>{{ event.kind === 'snippet' ? '搜索摘要' : '网页正文' }} · {{ event.version === 1 ? '首次收录' : '内容变化' }}</small>
        </button>
        <button v-if="hasMore" :disabled="loading" @click="load(true)">加载更早版本</button>
      </div>
      <article class="rs-card revision" aria-live="polite">
        <template v-if="current">
          <h2>{{ current.title }}</h2>
          <small>历史快照 v{{ current.version }} · {{ localTime(current.captured_at) }} · {{ current.provider }} · {{ current.kind === 'page' ? '网页正文' : '搜索摘要' }}</small>
          <a :href="current.url" target="_blank" rel="noreferrer noopener">{{ current.url }}</a>
          <div class="rs-options">
            <select :value="compareId || ''" aria-label="对比基线" @change="compare(Number($event.target.value) || null)">
              <option value="">只看此版本</option>
              <option v-for="it in older" :key="it.id" :value="it.id">与 v{{ it.version }} 对比</option>
            </select>
            <small v-if="baseline">红色为删除，绿色为新增</small>
            <button v-if="!sourceId" class="rs-link" @click="emit('source', current.source_id)">只看此来源</button>
          </div>
          <p v-if="!loading && baseline && diff.compact" class="rs-warning">长文按变化段落展示，不逐行匹配。</p>
          <div v-if="baseline" class="diff-block">
            <div v-for="(row, i) in diff.rows" :key="i" :class="row.kind"><b>{{ row.kind === 'add' ? '+' : row.kind === 'remove' ? '−' : ' ' }}</b><span>{{ row.text }}</span></div>
          </div>
          <pre v-else>{{ current.content }}</pre>
          <small class="rs-digest">SHA-256 · {{ current.digest }}</small>
        </template>
        <p v-else-if="!issue" class="rs-empty">正在打开历史快照…</p>
      </article>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { Pause, Play } from '@lucide/vue'
import { researchApi } from '@/apis/research_api'
import { localTime, textDiff } from '../model/research'

const props = defineProps({
  state: { type: Object, required: true },
  sourceId: { type: String, default: null },
  busy: Boolean
})
const emit = defineEmits(['submit', 'source', 'denied'])
const items = shallowRef([])
const list = ref(null)
const active = ref(null)
const current = shallowRef(null)
const compareId = ref(null)
const baseline = shallowRef(null)
const issue = ref('')
const loading = ref(false)
const hasMore = ref(false)
const playing = ref(false)
const newest = computed(() => props.state.feed[0]?.id)
const older = computed(() => items.value.filter(it => it.source_id === current.value?.source_id && it.version < current.value.version))
const diff = computed(() => baseline.value && current.value ? textDiff(baseline.value.content, current.value.content) : null)
let timer
let pages, detail, other

function stop() { clearTimeout(timer); playing.value = false }
function failure(err) {
  stop()
  if ([401, 403, 423].includes(err.status)) emit('denied')
  else issue.value = '版本读取失败，请重试。'
}

async function load(more = false) {
  stop()
  pages?.abort()
  const task = new AbortController()
  pages = task
  if (!more) {
    detail?.abort()
    other?.abort()
    items.value = []
    current.value = baseline.value = null
    hasMore.value = false
  }
  issue.value = ''
  loading.value = true
  try {
    const data = await researchApi.history(props.state.kb_id, props.sourceId, more ? items.value.at(-1)?.id : null, task.signal)
    if (task.signal.aborted) return
    items.value = [...items.value, ...data.items]
    hasMore.value = data.has_more
    if (!more && items.value.length) select(items.value[0].id)
  } catch (err) {
    if (!task.signal.aborted) failure(err)
  } finally {
    if (!task.signal.aborted) loading.value = false
  }
}

async function select(id, auto = false) {
  if (!auto) stop()
  detail?.abort()
  other?.abort()
  const task = new AbortController()
  detail = task
  active.value = id
  current.value = baseline.value = compareId.value = null
  issue.value = ''
  try {
    const data = await researchApi.revision(props.state.kb_id, id, task.signal)
    if (task.signal.aborted) return
    current.value = data
    if (!auto && older.value.length) await compare(older.value[0].id)
    if (auto && playing.value && !task.signal.aborted) {
      list.value?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
      const index = items.value.findIndex(i => i.id === id)
      if (index < 1) stop()
      else timer = setTimeout(() => document.hidden ? stop() : select(items.value[index - 1].id, true), 4000)
    }
  } catch (err) {
    if (!task.signal.aborted) failure(err)
  }
}

async function compare(id) {
  stop()
  other?.abort()
  compareId.value = id
  baseline.value = null
  if (!id || !older.value.some(it => it.id === id)) return
  const task = new AbortController()
  other = task
  try {
    const data = await researchApi.revision(props.state.kb_id, id, task.signal)
    if (!task.signal.aborted && data.source_id === current.value?.source_id) baseline.value = data
  } catch (err) {
    if (!task.signal.aborted) failure(err)
  }
}

function toggle() {
  if (playing.value) return stop()
  playing.value = true
  select(items.value.at(-1).id, true)
}

watch([() => props.sourceId, () => props.state.kb_id, newest], () => load(), { immediate: true })
onBeforeUnmount(() => { stop(); pages?.abort(); detail?.abort(); other?.abort() })
</script>
