<template>
  <section class="research" aria-label="专题研究工作台">
    <header class="research-header">
      <nav aria-label="研究视图">
        <button v-for="tab in tabs" :key="tab.id" type="button"
          :aria-pressed="view === tab.id" @click="view = tab.id">
          <component :is="tab.icon" :size="15" />{{ tab.label }}
          <span v-if="tab.id === 'history' && state?.unread" class="unread">{{ state.unread }}</span>
        </button>
      </nav>
      <div class="sync">
        <span v-if="state" :class="{ offline: issue }">{{ issue ? '已断开' : '更新于 ' + localTime(state.as_of) }}</span>
        <button type="button" aria-label="刷新研究数据" :disabled="loading" @click="refresh"><RefreshCw :size="15" /></button>
      </div>
    </header>
    <div v-if="issue" class="rs-error" role="alert">{{ issue }} <button type="button" @click="refresh">重试</button></div>
    <div v-if="!state && !issue" class="rs-empty" role="status">正在读取专题…</div>
    <template v-if="state">
      <div v-if="state.unread && view === 'sources'" class="rs-alert" role="status">
        <Bell :size="15" />{{ state.unread }} 条未读变化
        <button type="button" @click="view = 'history'">查看时间轴</button>
      </div>
      <ResearchSources v-if="view === 'sources'" :state="state" :busy="busy" @submit="submit" @history="openHistory" />
      <ResearchTimeline v-else-if="view === 'history'" :state="state" :source-id="selected" :busy="busy"
        @submit="submit" @source="selected = $event" @denied="deny" @report="view = 'team'" />
      <ResearchTeam v-else-if="view === 'team'" :state="state" :busy="busy" @submit="submit" @denied="deny" />
      <ResearchBoard v-else :state="state" :offline="Boolean(issue)" :busy="busy" @submit="submit" @denied="deny" />
    </template>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Bell, Earth, History, Monitor, RefreshCw, Users } from '@lucide/vue'
import { message } from 'ant-design-vue'
import { useUserStore } from '@/modules/identity'
import { researchApi } from '@/apis/research_api'
import { activeRuns, localTime, sourceFilesSignature } from '../model/research'
import ResearchSources from './ResearchSources.vue'
import ResearchTimeline from './ResearchTimeline.vue'
import ResearchTeam from './ResearchTeam.vue'
import ResearchBoard from './ResearchBoard.vue'

const props = defineProps({ kbId: { type: String, required: true } })
const emit = defineEmits(['synced'])
const tabs = [
  { id: 'sources', label: '来源', icon: Earth },
  { id: 'history', label: '时间轴', icon: History },
  { id: 'team', label: '研究团队', icon: Users },
  { id: 'board', label: '情报大屏', icon: Monitor }
]
const route = useRoute()
const view = ref(tabs.some(t => t.id === route.query.view) ? route.query.view : 'sources')
const user = useUserStore()
const state = shallowRef(null)
const issue = ref('')
const selected = ref(typeof route.query.source === 'string' && /^[a-z0-9]{32}$/.test(route.query.source) ? route.query.source : null)
const loading = ref(false)
const busy = ref(false)
const interval = computed(() => activeRuns(state.value) ? 3000 : view.value === 'board' ? 10000 : 30000)
let timer
let reader
let writer
let lastFileSignature = null
let stopped = false

function openHistory(id) {
  selected.value = id
  view.value = 'history'
}

function deny() {
  clearTimeout(timer)
  reader?.abort()
  writer?.abort()
  state.value = null
  selected.value = null
  lastFileSignature = null
  loading.value = busy.value = false
  issue.value = '专题不可用，请检查当前登录身份和知识库权限。'
}

function reschedule() {
  clearTimeout(timer)
  if (!stopped && !document.hidden) timer = setTimeout(refresh, interval.value)
}

async function refresh() {
  if (stopped || !user.token || !user.isAdmin) return
  clearTimeout(timer)
  reader?.abort()
  const request = new AbortController()
  reader = request
  loading.value = true
  try {
    const data = await researchApi.state(props.kbId, request.signal)
    if (request.signal.aborted) return
    if (data.kb_id !== props.kbId) return deny()
    const nextFileSignature = sourceFilesSignature(data)
    const filesChanged = lastFileSignature !== null && nextFileSignature !== lastFileSignature
    lastFileSignature = nextFileSignature
    if (state.value && data.unread > state.value.unread) message.info('专题有新变化，请查看时间轴')
    state.value = data
    issue.value = ''
    if (filesChanged) emit('synced', props.kbId)
  } catch (err) {
    if (request.signal.aborted) return
    if ([401, 403, 404, 423].includes(err.status)) return deny()
    issue.value = state.value ? '刷新失败，当前为上次成功读取的数据。' : '暂时无法读取专题。'
  } finally {
    if (!request.signal.aborted) {
      loading.value = false
      reschedule()
    }
  }
}

/** 禁止重复点击触发收费动作。创建后刷新读取真实队列状态，失败不推断已提交。 */
async function submit(action, args, done) {
  if (stopped || busy.value || !state.value || (!state.value.can_manage && action !== 'read')) return
  const request = new AbortController()
  writer = request
  busy.value = true
  try {
    const result = await researchApi[action](props.kbId, ...args, request.signal)
    if (request.signal.aborted) return
    if (result.job_id) message.success('已登记，可在任务记录查看进度')
    else if (action === 'capture') message.info(result.created ? '图谱快照已保存' : '图谱未变化，已保留原快照')
    else message.success('已更新')
    done?.(result)
    await refresh()
  } catch (error) {
    if (request.signal.aborted) return
    if ([401, 403, 423].includes(error.status)) return deny()
    const businessMessage = error.response?.data?.detail?.code ? error.message : ''
    message.error(businessMessage || (error.status === 422 ? '请检查网址、文本长度和输入格式。' : error.message || '操作未完成'))
    await refresh()
  } finally {
    if (!request.signal.aborted) busy.value = false
  }
}

function visibility() {
  clearTimeout(timer)
  if (document.hidden) { reader?.abort(); loading.value = false }
  else refresh()
}
watch(view, () => { if (!loading.value) refresh() })
watch([() => props.kbId, () => user.token, () => user.isAdmin], () => {
  deny()
  if (user.token && user.isAdmin) refresh()
}, { flush: 'sync' })
onMounted(() => {
  document.addEventListener('visibilitychange', visibility)
  refresh()
})
onBeforeUnmount(() => {
  stopped = true
  clearTimeout(timer)
  reader?.abort()
  writer?.abort()
  document.removeEventListener('visibilitychange', visibility)
})
</script>

<style lang="less" src="./research.less"></style>
