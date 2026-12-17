<template>
  <a-modal :open="true" title="全网研究 · 新建专题" width="530px" :footer="null" :mask-closable="!busy" @cancel="close">
    <form class="topic-create" @submit.prevent="create">
      <p>先检索公开网页，按来源自动整理成文档，再加入新的 Milvus 知识库。默认仅创建者可读。</p>
      <label>专题名称<input v-model.trim="name" required maxlength="96" placeholder="例如：冷链物流追踪" /></label>
      <label>研究问题<textarea v-model.trim="form.query" required maxlength="240" rows="3" placeholder="想了解哪些变化？可指定机构或范围。" /></label>
      <div class="pair">
        <label>搜索范围<select v-model="form.timeRange">
          <option value="">不限时间</option><option value="OneDay">最近一天</option><option value="OneWeek">最近一周</option>
          <option value="OneMonth">最近一月</option><option value="OneYear">最近一年</option>
        </select></label>
        <label>最多来源数<input v-model.number="form.count" type="number" required min="1" max="12" /></label>
      </div>
      <label>限定站点（可选）<input v-model="form.sites" placeholder="example.org, example.com" maxlength="512" /></label>
      <div class="embedding">嵌入模型
        <EmbeddingModelSelector v-model:value="model" placeholder="选择用于文档入库的模型" size="large" />
      </div>
      <small>搜索词和站点会发送到已配置的搜索服务。未获取全文的资料会标为摘要，不会自动订阅。</small>
      <p v-if="error" role="alert">{{ error }}</p>
      <a-button type="primary" html-type="submit" :loading="busy" :disabled="!model || !name || !form.query">开始研究并创建知识库</a-button>
    </form>
  </a-modal>
</template>

<script setup>
import { onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { useUserStore } from '@/modules/identity'
import { researchApi } from '@/apis/research_api'
import EmbeddingModelSelector from '@/modules/settings/ui/EmbeddingModelSelector.vue'
import { researchQuery } from '../model/research'

const emit = defineEmits(['close'])
const router = useRouter()
const user = useUserStore()
const name = ref('')
const model = ref('')
const form = reactive({ query: '', count: 6, timeRange: '', sites: '' })
const error = ref('')
const busy = ref(false)
const controller = new AbortController()
function close() {
  if (!busy.value) emit('close')
}
async function create() {
  if (busy.value || !model.value || !form.query || !name.value) return
  busy.value = true
  error.value = ''
  try {
    const created = await researchApi.create({ ...researchQuery(form), name: name.value, embedding_model_spec: model.value }, controller.signal)
    if (controller.signal.aborted) return
    if (!created.job_id) message.warning(created.message)
    emit('close')
    await router.push({ name: 'ExtensionKnowledgeBaseDetail', params: { kbId: created.kb_id }, query: { section: 'research' } })
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause.message || '创建失败，请检查模型和搜索配置。'
  } finally {
    busy.value = false
  }
}
watch(() => user.token, () => { controller.abort(); emit('close') })
onBeforeUnmount(() => controller.abort())
</script>

<style scoped lang="less">
.topic-create {
  display: grid; gap: 14px; margin-top: 15px; color: var(--gray-900);
  label, .embedding { display: grid; gap: 6px; font-size: 13px; font-weight: 550; min-width: 0; }
  p, small { margin: 0; color: var(--gray-600); line-height: 1.65; }
  [role=alert] { color: var(--color-error-700); }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  input, select, textarea {
    background: var(--gray-10); padding: 9px 11px; color: var(--gray-900); font: inherit; font-weight: 400;
    border-radius: 9px; border: 1px solid var(--gray-200); resize: vertical; width: 100%;
    &:focus { outline: 2px solid var(--main-400); outline-offset: 1px; }
  }
  :deep(.ant-btn) { height: 40px; border-radius: 10px; }
}
</style>
