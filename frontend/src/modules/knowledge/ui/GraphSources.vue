<template>
  <section class="graph-sources" aria-label="来源证据">
    <div class="source-heading">
      <span><BookOpenText :size="15" />来源证据</span>
      <button v-if="target" class="source-refresh" type="button" aria-label="刷新证据" :disabled="busy" @click="load()">
        <RefreshCw :size="14" />
      </button>
    </div>
    <p v-if="!target" class="hint" role="status">该记录没有可定位的来源。</p>
    <p v-else-if="busy && !items.length" class="hint" role="status">正在核对来源…</p>
    <div v-else-if="error" class="hint" role="alert">
      {{ error }}
      <button type="button" class="text-btn" @click="load(cursors)">重试</button>
    </div>
    <p v-else-if="!items.length" class="hint" role="status">当前页没有可用来源，请刷新证据。</p>
    <template v-else>
      <article v-for="item in items" :key="item.chunk_id" class="source-card">
        <div class="source-meta">
          <FileText :size="14" />
          <strong :title="item.filename">{{ item.filename }}</strong>
        </div>
        <span class="source-location">
          <template v-if="item.start_line && item.end_line">
            第 {{ item.start_line }}<template v-if="item.end_line !== item.start_line">–{{ item.end_line }}</template> 行
          </template>
          <template v-else>片段 {{ item.chunk_index + 1 }}</template>
          · 版本 {{ item.generation }} · 索引分块摘录
        </span>
        <p class="source-quote">{{ item.excerpt }}{{ item.truncated ? '…' : '' }}</p>
        <button class="text-btn" type="button" @click="emit('preview'); preview = item">
          定位原文<ArrowUpRight :size="14" aria-hidden="true" />
        </button>
      </article>
    </template>
    <nav v-if="cursors.length > 1 || nextCursor" aria-label="来源分页">
      <button class="text-btn" type="button" :disabled="busy || cursors.length === 1" @click="load(cursors.slice(0, -1))">
        上一页
      </button>
      <span>第 {{ cursors.length }} 页</span>
      <button class="text-btn" type="button" :disabled="busy || !nextCursor" @click="load([...cursors, nextCursor])">
        下一页
      </button>
    </nav>
    <FileDetailModal
      v-if="preview"
      :key="preview.chunk_id"
      :open="true"
      :kb-id="kbId"
      :file-id="preview.file_id"
      :chunk-id="preview.chunk_id"
      :reference-source="preview"
      :start-line="preview.start_line"
      :end-line="preview.end_line"
      @update:open="preview = null"
    />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowUpRight, BookOpenText, FileText, RefreshCw } from '@lucide/vue'
import { graphApi } from '@/apis/graph_api'
import { useUserStore } from '@/modules/identity'
import { evidenceTarget } from '@/modules/knowledge/model/graphPath'

const FileDetailModal = defineAsyncComponent(() => import('./FileDetailModal.vue'))

const props = defineProps({
  kbId: { type: String, required: true },
  fileId: { type: String, default: null },
  record: { type: Object, required: true },
  mentionEntityId: { type: String, default: null },
  generation: { type: Number, default: null }
})
const emit = defineEmits(['invalid', 'preview'])
const user = useUserStore()
const target = computed(() => evidenceTarget(props.record, props.mentionEntityId))
const preview = ref(null)
const items = ref([])
const cursors = ref([null])
const nextCursor = ref(null)
const busy = ref(false)
const error = ref('')
let pending

/** 切换节点、文件或账户时立即撤掉旧证据；晚到响应不得覆盖新选择。 */
async function load(pageKeys = [null]) {
  pending?.abort()
  pending = null
  error.value = ''
  busy.value = false
  // 只保留翻页位置，不缓存上页摘录；上一页、下一页都回源复核。
  cursors.value = pageKeys
  nextCursor.value = null
  preview.value = null
  items.value = []
  if (!target.value || !props.kbId || !user.token || !user.isAdmin) return
  const request = new AbortController()
  pending = request
  busy.value = true
  try {
    const data = await graphApi.getEvidence(props.kbId, target.value, props.fileId, pageKeys.at(-1), request.signal)
    if (request.signal.aborted) return
    if (!Array.isArray(data?.items)) throw new Error('invalid evidence')
    if (props.generation && data.items[0]?.generation !== props.generation) {
      error.value = '来源已更新，本次讲解已失效。'
      emit('invalid')
      return
    }
    if (!data.items.length) emit('invalid')
    items.value = data.items
    nextCursor.value = data.next_cursor || null
  } catch (cause) {
    if (request.signal.aborted) return
    items.value = []
    preview.value = null
    error.value = [401, 403, 404].includes(cause.status) ? '来源不可用或没有读取权限。' : '证据暂时不可用。'
    emit('invalid')
  } finally {
    if (pending === request) {
      pending = null
      busy.value = false
    }
  }
}

watch([target, () => props.kbId, () => props.fileId, () => user.token, () => user.isAdmin], () => load(),
  { immediate: true })
// 讲解返回后再核对一次。失效时父级会清除代次，此时保留原因，不循环重试。
watch(() => props.generation, generation => {
  if (generation && !busy.value) load()
})
onBeforeUnmount(() => pending?.abort())
</script>

<style scoped>
.graph-sources { border-top: 1px solid var(--gray-150); padding-top: 12px; margin-top: 12px; }
.source-heading, .source-heading > span, .source-meta, .text-btn { display: flex; align-items: center; gap: 6px; }
.source-heading { justify-content: space-between; }
.source-heading > span, .source-meta strong { font-weight: 600; color: var(--gray-900); }
.source-heading :deep(svg), .source-meta :deep(svg) { color: var(--main-700); flex-shrink: 0; }
.source-card {
  padding: 12px;
  border-radius: 11px;
  margin-top: 9px;
  background: var(--gray-10);
  border: 1px solid var(--border-surface);
  min-width: 0;
}
.source-meta strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hint, .source-location { color: var(--gray-600); font-size: 12px; line-height: 1.6; }
.source-location { display: block; margin-top: 4px; font-variant-numeric: tabular-nums; }
.hint { margin: 8px 0 0; }
.source-quote {
  color: var(--gray-800);
  font-size: 13px;
  line-height: 1.7;
  margin: 9px 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
  overflow: hidden;
}
.text-btn, .source-refresh { font: inherit; border: 0; background: transparent; cursor: pointer; padding: 0; }
.source-refresh { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 7px; }
.source-refresh:hover { background: var(--main-50); }
.text-btn { font-size: 12px; line-height: 24px; color: var(--main-700); font-weight: 600; }
.text-btn:hover { text-decoration: underline; }
.text-btn:disabled, .source-refresh:disabled { opacity: .58; cursor: wait; }
nav { display: flex; justify-content: space-between; align-items: center; font-size: 12px; margin-top: 8px; }
</style>
