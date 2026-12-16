<template>
  <div class="home-container">
    <div v-if="isLoading" class="loading-container" role="status">
      <a-spin size="large" />
      <p>正在连接服务…</p>
    </div>
    <div v-else-if="error" class="error-container">
      <a-result status="error" :title="error.title" :sub-title="error.message">
        <template #extra>
          <a-button type="primary" @click="loadData">重试</a-button>
          <a-button :href="docsUrl" target="_blank" rel="noopener noreferrer">使用文档</a-button>
        </template>
      </a-result>
    </div>
    <template v-else>
      <header class="site-header page-width">
        <div class="brand">
          <img :src="infoStore.branding.logo || '/favicon.svg'" alt="" width="36" height="36" />
          <span>{{ infoStore.branding.name || 'k-graph-saas' }}</span>
        </div>
        <nav class="header-actions" aria-label="首页导航">
          <RouterLink class="header-link workspace-link" to="/workspace">
            <FolderOpen :size="16" />个人空间
          </RouterLink>
          <a class="header-link header-docs" :href="docsUrl" target="_blank" rel="noopener noreferrer">
            使用文档<ArrowUpRight :size="14" />
          </a>
          <ThemeSwitch />
          <button type="button" class="header-chat" :disabled="navigating" @click="goToChat">
            去对话<ArrowRight :size="16" />
          </button>
        </nav>
      </header>
      <main class="home-main page-width" aria-labelledby="home-title">
        <div class="home-entry">
          <h1 id="home-title" class="hero-title">{{ title }}</h1>
          <p class="hero-intro">从文档中提取实体和关系，沿着图谱找到答案的出处。</p>
          <form class="entry-shell" @submit.prevent="goToChat">
            <textarea
              id="home-prompt"
              ref="editor"
              v-model="prompt"
              aria-label="问题或任务"
              rows="3"
              placeholder="输入一个问题，或选择下方模板…"
              @keydown="handlePromptKeydown"
            ></textarea>
            <div class="entry-toolbar">
              <span class="draft-hint"><PenLine :size="15" />进入对话后可继续编辑</span>
              <button type="submit" class="primary-button" :disabled="navigating">
                {{ prompt.trim() ? '带入对话' : '新建对话' }}<ArrowRight :size="17" />
              </button>
            </div>
          </form>
          <PromptStarters @choose="chooseStarter" />
        </div>
        <div class="home-visual">
          <KnowledgeFlow :engaged="Boolean(prompt.trim())" />
        </div>
      </main>
      <footer class="site-footer page-width">
        <p>{{ infoStore.footer.copyright }}</p>
        <a :href="repoUrl" target="_blank" rel="noopener noreferrer">GitHub<ArrowUpRight :size="14" /></a>
      </footer>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowRight, ArrowUpRight, FolderOpen, PenLine } from '@lucide/vue'
import { useInfoStore } from '@/modules/settings/model/info'
import { healthApi } from '@/apis/system_api'
import KnowledgeFlow from '@/modules/home/ui/KnowledgeFlow.vue'
import PromptStarters from '@/shared/ui/PromptStarters.vue'
import ThemeSwitch from '@/shared/ui/ThemeSwitch.vue'
import { entryDraftHandoff } from '@/modules/session/model/thread_draft'

const router = useRouter()
const infoStore = useInfoStore()
const repoUrl = 'https://github.com/KrisWuli006/k-graph-saas'
const docsUrl = repoUrl + '/blob/main/docs/intro/quick-start.md'
const title = computed(() => infoStore.branding.title?.trim() || '知识图谱，一步到位')
const isLoading = ref(true)
const error = ref(null)
const prompt = ref('')
const editor = ref(null)
const navigating = ref(false)

/** 服务就绪前只显示加载或重试入口。 */
async function loadData() {
  isLoading.value = true
  error.value = null
  try {
    const response = await healthApi.checkHealth()
    if (response.status !== 'ok') throw new Error('服务不可用')
    await infoStore.loadInfoConfig()
  } catch {
    error.value = { title: '服务连接失败', message: '后端服务无法响应，请检查服务是否正常运行' }
  } finally {
    isLoading.value = false
  }
}

/** 保留手写内容，重复选择同一个模板时只将光标移到末尾。 */
async function chooseStarter(text) {
  if (!prompt.value.trimEnd().endsWith(text)) {
    prompt.value = [prompt.value, text].filter(Boolean).join('\n\n')
  }
  await nextTick()
  editor.value?.focus()
  editor.value?.setSelectionRange(prompt.value.length, prompt.value.length)
}

/** 交给工作台的只是草稿，提交由对话页的发送按钮负责。 */
async function goToChat() {
  if (navigating.value) return
  navigating.value = true
  const text = prompt.value.trim()
  if (text) entryDraftHandoff.save(text)
  try {
    const failure = await router.push('/agent')
    if (!failure) prompt.value = ''
    else if (text) entryDraftHandoff.take()
  } catch (cause) {
    if (text) entryDraftHandoff.take()
    throw cause
  } finally {
    navigating.value = false
  }
}

function handlePromptKeydown(event) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  void goToChat()
}
onMounted(loadData)
</script>

<style lang="less" scoped>
.home-container {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background:
    radial-gradient(ellipse 56% 75% at 84% 39%, var(--graph-glow), transparent 80%),
    linear-gradient(140deg, var(--gray-0) 23%, var(--graph-paper) 100%);
  color: var(--gray-900);
  overflow-x: clip;
}

.page-width {
  width: min(100%, 1560px);
  margin-inline: auto;
  padding-inline: clamp(32px, 6vw, 100px);
}

a,
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  color: inherit;
  text-decoration: none;
  font: inherit;
  cursor: pointer;
}

a:focus-visible,
button:focus-visible {
  outline: 2px solid var(--graph-focus);
  outline-offset: 4px;
}

.loading-container,
.error-container {
  min-height: 100dvh;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 18px;
  padding: 24px;
}

.site-header,
.site-footer,
.entry-toolbar,
.brand,
.header-actions {
  display: flex;
  align-items: center;
}

.site-header,
.site-footer,
.entry-toolbar {
  justify-content: space-between;
  gap: 18px;
}

.site-header { min-height: 100px; }
.brand {
  min-width: 0;
  gap: 12px;
  color: var(--gray-1000);
}
.brand img { flex-shrink: 0; object-fit: contain; }
.brand span {
  font-size: 22px;
  font-weight: 730;
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.header-actions { gap: 24px; flex-shrink: 0; }
.header-link {
  font-size: 14px;
  color: var(--gray-700);
  min-height: 38px;
}
.header-link:hover, .site-footer a:hover { color: var(--main-700); }
.header-chat {
  min-height: 40px;
  padding: 0 18px;
  border: 0;
  border-radius: 22px;
  font-size: 14px;
  font-weight: 600;
  color: var(--gray-0);
  background: var(--gray-1000);
}

.home-main {
  flex: 1;
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 1fr);
  padding-block: 30px 62px;
}

.home-entry { z-index: 1; min-width: 0; }
.hero-title {
  margin: 0;
  font-size: clamp(38px, 4vw, 60px);
  font-weight: 730;
  line-height: 1.25;
  overflow-wrap: anywhere;
  text-wrap: balance;
  background: linear-gradient(112deg, var(--gray-1000) 28%, var(--graph-indigo) 60%, var(--graph-blue) 88%);
  color: transparent;
  background-clip: text;
}
.hero-intro {
  font-size: 17px;
  color: var(--gray-600);
  margin: 18px 0 34px;
  line-height: 1.7;
  text-wrap: balance;
}
.entry-shell {
  padding: 20px 18px 16px;
  border: 1px solid var(--gray-200);
  border-radius: 22px;
  background: var(--gray-0);
  box-shadow: 0 18px 50px -20px color-mix(in srgb, var(--main-500) 24%, transparent);
}
.entry-shell:focus-within {
  border-color: var(--main-400);
  box-shadow: 0 0 0 4px var(--main-50), 0 16px 40px -18px var(--main-200);
}
#home-prompt {
  display: block;
  width: 100%;
  padding: 0 4px;
  height: 92px;
  margin-bottom: 8px;
  border: 0;
  outline: none;
  resize: none;
  background: transparent;
  color: var(--gray-1000);
  font: inherit;
  font-size: 16px;
  line-height: 1.65;
  scrollbar-width: thin;
}
#home-prompt::placeholder { color: var(--gray-600); }
.draft-hint {
  color: var(--gray-600);
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
}
.primary-button {
  min-height: 40px;
  padding-inline: 17px;
  border: none;
  border-radius: 23px;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-on-primary);
  background: var(--graph-accent);
}
.primary-button:disabled { opacity: .65; cursor: wait; }
.home-entry :deep(.prompt-starters) { justify-content: flex-start; gap: 9px; }
.home-visual {
  position: relative;
  width: 112%;
  margin-left: -3%;
  height: min(46vw, 64vh, 680px);
}
.home-visual::before {
  content: '';
  pointer-events: none;
  position: absolute;
  inset: -8%;
  background: radial-gradient(var(--main-300) .7px, transparent 1px) 50% / 20px 20px;
  mask-image: radial-gradient(ellipse closest-side, black, transparent);
  opacity: .54;
}
.site-footer {
  padding-block: 22px;
  font-size: 12px;
  color: var(--gray-600);
}
.site-footer p { margin: 0; overflow-wrap: anywhere; }
.site-footer a { min-height: 32px; }
@media (prefers-reduced-motion: no-preference) {
  .home-entry { animation: enter .6s var(--ease-out-graph) both; }
  .home-visual { animation: enter .9s var(--ease-out-graph) both; }
  .entry-shell, .primary-button, .header-chat {
    transition: box-shadow .22s, border-color .22s, transform .25s var(--ease-out-graph);
  }
  .primary-button:hover, .header-chat:hover { transform: translateY(-2px); }
  @keyframes enter {
    from { opacity: 0; transform: translateY(12px); }
    to { opacity: 1; transform: none; }
  }
}
@media (min-width: 961px) and (max-height: 760px) {
  .site-header { min-height: 80px; }
  .home-main { padding-block: 18px 34px; }
  .site-footer { padding-block: 12px; }
}

@media (max-width: 1120px) {
  .page-width { padding-inline: 38px; }
  .home-entry :deep(.prompt-starters button) { padding-inline: 10px; }
  .hero-intro { font-size: 15px; }
}
@media (max-width: 960px) {
  .home-main {
    grid-template-columns: 1fr;
    align-content: center;
    justify-items: center;
    padding-block: 8px 28px;
    gap: 6px;
  }
  .home-entry { width: min(100%, 630px); text-align: center; }
  .home-entry :deep(.prompt-starters) { justify-content: center; }
  .home-visual { order: -1; height: clamp(156px, 25vh, 240px); width: min(100%, 450px); margin: 0; }
  .site-header { min-height: 74px; }
  .site-footer { padding-block: 12px; }
  .hero-intro { margin: 12px auto 23px; }
}
@media (max-width: 700px) {
  .page-width { padding-inline: 20px; }
  .header-actions { gap: 10px; }
  .workspace-link, .header-docs { display: none; }
  .header-chat { min-height: 36px; padding-inline: 14px; }
  .brand { gap: 8px; }
  .brand span { font-size: 18px; }
  .brand img { width: 28px; height: 28px; }
  .hero-title { font-size: clamp(26px, 7.8vw, 36px); }
  .draft-hint { font-size: 12px; }
  .entry-shell { padding: 15px; }
  .entry-toolbar { gap: 5px; flex-wrap: wrap; }
  #home-prompt { height: 75px; }
}
@media (max-height: 650px) and (max-width: 960px) {
  .home-visual { height: 118px; }
}
@media (forced-colors: active) {
  .hero-title { color: CanvasText; background: none; }
}
</style>
