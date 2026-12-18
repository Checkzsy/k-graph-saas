<template>
  <div class="rs-scroll">
    <div class="rs-grid">
      <div class="rs-main">
        <section v-if="state.can_manage" class="rs-card capture">
          <h2><Telescope :size="19" />在这个知识库继续研究</h2>
          <div class="rs-mode">
            <button type="button" :aria-pressed="!webpage" @click="webpage = false">全网搜索</button>
            <button type="button" :aria-pressed="webpage" @click="webpage = true">网页订阅</button>
          </div>
          <form v-if="!webpage" @submit.prevent="search">
            <div class="rs-entry">
              <input v-model.trim="form.query" aria-label="研究问题" required maxlength="240" placeholder="输入研究问题，例如：冷链配送记录有哪些更新？" />
              <button class="rs-primary" :disabled="busy || !form.query"><Search :size="15" />开始研究</button>
            </div>
            <div class="rs-options">
              <select v-model="form.timeRange" aria-label="搜索时间">
                <option value="">不限时间</option><option value="OneDay">最近一天</option>
                <option value="OneWeek">最近一周</option><option value="OneMonth">最近一月</option><option value="OneYear">最近一年</option>
              </select>
              <select v-model.number="form.count" aria-label="最多来源数">
                <option v-for="n in [3, 6, 10, 12]" :key="n" :value="n">最多 {{ n }} 条</option>
              </select>
              <select v-model="platform" aria-label="检索平台" @change="form.sites = platform">
                <option value="">全部平台 / 自定义</option>
                <option value="x.com,twitter.com">X</option><option value="reddit.com">Reddit</option>
                <option value="youtube.com,youtu.be">YouTube</option><option value="github.com">GitHub</option>
              </select>
              <input v-model="form.sites" @input="platform = ''" aria-label="限定站点" placeholder="可选域名，用逗号分隔" maxlength="512" />
            </div>
            <small>通过现有搜索供应商按域名检索公开网页，不读取平台私有内容。生成的资料会自动提交向量入库。</small>
          </form>
          <form v-else @submit.prevent="subscribe">
            <div class="rs-options">
              <select v-model="feedType" aria-label="订阅类型">
                <option value="web">网页</option><option value="feed">RSS / Atom</option><option value="release">GitHub Releases</option>
              </select>
              <small v-if="feedType !== 'web'">使用原始订阅，域名须在实例的 URL 白名单内。</small>
            </div>
            <div class="rs-entry">
              <input v-model.trim="url" type="url" required maxlength="2048" aria-label="网页地址"  :placeholder="feedType === 'release' ? 'https://github.com/组织/仓库' : feedType === 'feed' ? 'https://example.org/feed.xml' : 'https://example.org/news'" />
              <select v-model.number="hours" aria-label="检查频率"><option v-for="o in intervals" :key="o.value" :value="o.value">{{ o.label }}</option></select>
              <button class="rs-primary" :disabled="busy || !url"><Plus :size="15" />添加来源</button>
            </div>
            <small>添加时检查一次。选定周期后将自动检查，外部服务可能产生费用。资料和历史对有权限的团队成员可见。</small>
          </form>
        </section>
        <section class="rs-card">
          <div class="rs-row"><h2>来源库 <span class="rs-count">{{ state.sources.length }}</span></h2>
            <button class="rs-link" @click="emit('history', null)">全部变化<ArrowUpRight :size="14" /></button>
          </div>
          <p v-if="!state.sources.length" class="rs-empty">{{ activeRuns(state) ? '正在整理公开来源…' : '还没有研究资料。可从搜索问题或添加网址开始。' }}</p>
          <article v-for="s in state.sources" :key="s.id" class="rs-source">
            <div class="rs-row">
              <a :href="s.url" rel="noreferrer noopener" target="_blank" :title="s.url">{{ s.title }} <ExternalLink :size="13" /></a>
              <span :class="['rs-badge', { bad: s.last_error || s.file_status === 'error_indexing' }]">{{ statusText(s.file_status) }}</span>
            </div>
            <small><span class="rs-badge">{{ SOURCE_CHANNELS[s.channel]?.label }}</span> {{ host(s.url) }} · {{ s.revision ? 'v' + s.revision : '待采集' }} · 最近核对 {{ localTime(s.checked_at) }}</small>
            <p v-if="s.last_error" class="rs-warning">{{ s.last_error }}</p>
            <div class="rs-options">
              <select v-if="state.can_manage" :value="s.interval_hours" :disabled="busy" :aria-label="s.title + ' 检查频率'" @change="schedule($event, s)">
                <option v-for="o in intervals" :key="o.value" :value="o.value">{{ o.label }}</option>
              </select>
              <small v-if="s.next_check_at">下次 {{ localTime(s.next_check_at) }}</small>
              <button v-if="state.can_manage" :disabled="busy" class="rs-link" @click="emit('submit', 'refresh', [s.id])">立即检查</button>
              <button v-if="state.can_manage && !s.revision" :disabled="busy" class="rs-link" @click="emit('submit', 'removeSource', [s.id])">移除</button>
              <button v-if="s.revision" class="rs-link" @click="emit('history', s.id)">版本历史</button>
            </div>
          </article>
        </section>
      </div>
      <aside class="rs-card rs-side">
        <h2><Activity :size="17" />任务记录</h2>
        <p v-if="!state.runs.length" class="rs-empty">暂无研究委托</p>
        <div v-for="run in state.runs" :key="run.id" class="rs-run">
          <div class="rs-row"><small>{{ kinds[run.kind] }} · {{ localTime(run.created_at) }}</small>
            <span class="rs-badge" :class="{ bad: run.status === 'failed' }">{{ statusText(run.status) }}</span></div>
          <strong>{{ run.prompt }}</strong>
          <progress v-if="run.status === 'running'" max="100" :value="run.progress" aria-label="任务进度" />
          <small v-if="run.summary">{{ run.summary }}</small>
        </div>
      </aside>
    </div>
  </div>
</template>

<script setup>
import { reactive, ref } from 'vue'
import { Activity, ArrowUpRight, ExternalLink, Plus, Search, Telescope } from '@lucide/vue'
import { message } from 'ant-design-vue'
import { activeRuns, intervals, localTime, researchQuery, statusText, SOURCE_CHANNELS, subscriptionUrl } from '../model/research'

defineProps({ state: { type: Object, required: true }, busy: Boolean })
const emit = defineEmits(['submit', 'history'])
const webpage = ref(false)
const url = ref('')
const hours = ref(0)
const platform = ref('')
const feedType = ref('web')
const form = reactive({ query: '', count: 6, sites: '', timeRange: '' })
const kinds = { team: '团队研读', check: '网页检查', search: '全网搜索' }
const host = value => new URL(value).hostname
function search() {
  try {
    emit('submit', 'search', [researchQuery(form)])
  } catch (err) { message.error(err.message) }
}
function subscribe() {
  try {
    const endpoint = subscriptionUrl(url.value, feedType.value)
    emit('submit', 'subscribe', [{ url: endpoint, fetch_kind: feedType.value === 'web' ? 'web' : 'feed', interval_hours: hours.value }], () => { url.value = '' })
  } catch (error) { message.error(error.message) }
}
function schedule(event, source) {
  const value = Number(event.target.value)
  event.target.value = String(source.interval_hours)
  emit('submit', 'schedule', [source.id, value])
}
</script>
