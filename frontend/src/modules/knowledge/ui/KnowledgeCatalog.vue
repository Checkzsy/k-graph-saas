<template>
  <div class="knowledge-base-container layout-container">
    <PageHeader
      v-if="!props.embedded"
      title="知识库"
      :active-key="knowledgeActiveView"
      :tabs="knowledgeViewItems"
      :loading="knowledgeBaseState.listLoading"
      :show-border="true"
      aria-label="知识库视图切换"
    />

    <PageShoulder v-model:search="searchQuery" search-placeholder="搜索知识库...">
      <template #filters>
        <a-select
          v-model:value="typeFilter"
          style="width: 120px"
          placeholder="全部类型"
          allow-clear
        >
          <a-select-option :value="null">全部类型</a-select-option>
          <a-select-option v-for="t in kbTypes" :key="t" :value="t">
            {{ getKbTypeLabel(t) }}
          </a-select-option>
        </a-select>
      </template>
      <template #actions>
        <a-button v-if="kbTypes.includes('milvus')" class="lucide-icon-btn" @click="topicOpen = true">
          <Telescope :size="16" /> 全网研究
        </a-button>
        <a-button
          type="primary"
          class="lucide-icon-btn"
          :disabled="!kbTypes.length"
          @click="state.openNewKnowledgeBaseModel = true"
        >
          <Plus :size="16" /> 新建知识库
        </a-button>
      </template>
    </PageShoulder>

    <ResearchTopicModal v-if="topicOpen" @close="topicOpen = false" />
    <KnowledgeBaseCreateFlowModal
      v-model:open="state.openNewKnowledgeBaseModel"
      :supported-kb-types="supportedKbTypes"
    />

    <!-- 加载状态 -->
    <div v-if="knowledgeBaseState.listLoading" class="loading-container">
      <a-spin size="large" />
      <p>正在加载知识库...</p>
    </div>

    <!-- 空状态显示 -->
    <ResourceEmptyState
      v-else-if="!knowledgeBases || knowledgeBases.length === 0"
      title="暂无知识库"
      description="创建知识库后，可以上传文件并配置检索、图谱和评估能力。"
      :icon="getKbTypeIcon('milvus')"
    >
      <template #actions>
        <a-button v-if="kbTypes.includes('milvus')" class="lucide-icon-btn" @click="topicOpen = true">
          <Telescope :size="16" /> 全网研究
        </a-button>
        <a-button
          type="primary"
          size="large"
          class="lucide-icon-btn"
          :disabled="!kbTypes.length"
          @click="state.openNewKnowledgeBaseModel = true"
        >
          <template #icon>
            <Plus :size="16" />
          </template>
          创建知识库
        </a-button>
      </template>
    </ResourceEmptyState>

    <ResourceEmptyState
      v-else-if="!filteredKnowledgeBases.length"
      title="没有匹配的知识库"
      description="试试别的关键词，或清除当前筛选。"
      :icon="Search"
    >
      <template #actions>
        <a-button @click="clearFilters">清除筛选</a-button>
      </template>
    </ResourceEmptyState>

    <!-- 知识库列表 -->
    <ExtensionCardGrid v-else>
      <InfoCard
        v-for="knowledgeBase in filteredKnowledgeBases"
        :key="knowledgeBase.kb_id"
        :title="knowledgeBase.name"
        :subtitle="cardSubtitle(knowledgeBase)"
        :description="knowledgeBase.description || '暂无描述'"
        :tags="cardTags(knowledgeBase)"
        :icon-color="getExtensionIconColor(knowledgeBase.kb_id, themeStore.isDark)"
        :disabled="!kbUtils.supportsKnowledgeBaseDetail(knowledgeBase)"
        @click="navigateToKnowledgeBase(knowledgeBase)"
      >
        <template #icon>
          <component :is="getKbTypeIcon(knowledgeBase.kb_type || 'milvus')" :size="20" />
        </template>
        <template
          v-if="kbUtils.supportsGraphShortcut(knowledgeBase)"
          #tag-actions
        >
          <RouterLink
            class="graph-shortcut"
            :aria-label="'查看' + knowledgeBase.name + '的知识图谱'"
            :to="{ name: 'ExtensionKnowledgeBaseDetail', params: { kbId: knowledgeBase.kb_id }, query: { section: 'graph' } }"
            @click.stop
          >
            <Network :size="14" aria-hidden="true" />查看图谱
          </RouterLink>
          <RouterLink
            v-if="alerts[knowledgeBase.kb_id]"
            class="graph-shortcut research-alert"
            :to="{ name: 'ExtensionKnowledgeBaseDetail', params: { kbId: knowledgeBase.kb_id }, query: { section: 'research', view: 'history' } }"
            @click.stop
          >
            {{ alerts[knowledgeBase.kb_id] }} 条变化
          </RouterLink>
        </template>
        <template #card-more-action-corner>
          <a-menu
            class="knowledge-base-action-menu"
            @click="({ key }) => handleKnowledgeBaseAction(key, knowledgeBase)"
          >
            <a-menu-item key="copy">
              <span class="lucide-menu-item">
                <Copy :size="15" />
                <span>复制 ID</span>
              </span>
            </a-menu-item>
            <a-menu-item v-if="knowledgeBase.can_manage" key="edit">
              <span class="lucide-menu-item">
                <Pencil :size="15" />
                <span>编辑知识库</span>
              </span>
            </a-menu-item>
            <a-menu-divider />
            <a-menu-item v-if="knowledgeBase.can_manage" key="delete" danger>
              <span class="lucide-menu-item">
                <Trash2 :size="15" />
                <span>删除知识库</span>
              </span>
            </a-menu-item>
          </a-menu>
        </template>
      </InfoCard>
    </ExtensionCardGrid>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, reactive, watch, computed, defineAsyncComponent } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { storeToRefs } from 'pinia'
import { useKnowledgeBaseStore } from '@/modules/knowledge/model/knowledgeBase'
import { Copy, Network, Pencil, Plus, Search, Telescope, Trash2 } from '@lucide/vue'
import { message, Modal } from 'ant-design-vue'
import { researchApi } from '@/apis/research_api'
import { useUserStore } from '@/modules/identity'
import { knowledgeBaseApi, typeApi } from '@/apis/knowledge_api'
import PageHeader from '@/shared/ui/PageHeader.vue'
import PageShoulder from '@/shared/ui/PageShoulder.vue'
import ResourceEmptyState from '@/shared/ui/ResourceEmptyState.vue'
import KnowledgeBaseCreateFlowModal from '@/modules/knowledge/ui/KnowledgeBaseCreateFlowModal.vue'
import ExtensionCardGrid from '@/modules/extensions/ui/ExtensionCardGrid.vue'
import InfoCard from '@/shared/ui/InfoCard.vue'
import { getExtensionIconColor } from '@/shared/lib/extensionIconColor'
import { useThemeStore } from '@/shared/model/theme'
import dayjs, { parseToShanghai } from '@/shared/lib/time'
import { getKbTypeLabel, getKbTypeIcon, getKbTypeColor, kbUtils } from '@/modules/knowledge/model/kb_utils'
import { getShareConfigLabel } from '@/modules/agents'

const ResearchTopicModal = defineAsyncComponent(() => import('./ResearchTopicModal.vue'))
const topicOpen = ref(false)
const themeStore = useThemeStore()
const route = useRoute()
const router = useRouter()
const knowledgeBaseStore = useKnowledgeBaseStore()

const props = defineProps({
  embedded: { type: Boolean, default: false }
})

// 使用 store 的状态
const { knowledgeBases, state: knowledgeBaseState } = storeToRefs(knowledgeBaseStore)

const knowledgeActiveView = 'documents'
const knowledgeViewItems = [
  { key: 'documents', label: '文档知识库', path: '/extensions?tab=knowledge' }
]

const kbTypes = computed(() => Object.keys(supportedKbTypes.value))
const searchQuery = ref('')
const typeFilter = ref(null)

/** 重置关键词和类型，不重新加载已获取的目录。 */
function clearFilters() {
  searchQuery.value = ''
  typeFilter.value = null
}

const filteredKnowledgeBases = computed(() => {
  let list = knowledgeBases.value
  const q = searchQuery.value.trim().toLowerCase()
  if (q) {
    list = list.filter(
      (kb) =>
        kb.name.toLowerCase().includes(q) ||
        (kb.description && kb.description.toLowerCase().includes(q))
    )
  }
  if (typeFilter.value) {
    list = list.filter((kb) => (kb.kb_type || 'milvus') === typeFilter.value)
  }
  return list
})

const state = reactive({
  openNewKnowledgeBaseModel: false
})

// 支持的知识库类型
const supportedKbTypes = ref({})

// 加载支持的知识库类型
const loadSupportedKbTypes = async () => {
  try {
    const data = await typeApi.getKnowledgeBaseTypes()
    supportedKbTypes.value = data.kb_types || {}
  } catch (error) {
    console.error('加载知识库类型失败:', error)
    supportedKbTypes.value = {}
    message.error('加载知识库类型失败，请稍后重试')
  }
}

// 格式化创建时间
const formatCreatedTime = (createdAt) => {
  if (!createdAt) return ''
  const parsed = parseToShanghai(createdAt)
  if (!parsed) return ''

  const today = dayjs().startOf('day')
  const createdDay = parsed.startOf('day')
  const diffInDays = today.diff(createdDay, 'day')

  if (diffInDays === 0) {
    return '今天创建'
  }
  if (diffInDays === 1) {
    return '昨天创建'
  }
  if (diffInDays < 7) {
    return `${diffInDays} 天前创建`
  }
  if (diffInDays < 30) {
    const weeks = Math.floor(diffInDays / 7)
    return `${weeks} 周前创建`
  }
  if (diffInDays < 365) {
    const months = Math.floor(diffInDays / 30)
    return `${months} 个月前创建`
  }
  const years = Math.floor(diffInDays / 365)
  return `${years} 年前创建`
}

const cardSubtitle = (knowledgeBase) => {
  const parts = []
  if (knowledgeBase.created_at) {
    parts.push(formatCreatedTime(knowledgeBase.created_at))
  }
  if (!kbUtils.isReadOnlyKnowledgeBase(knowledgeBase)) {
    parts.push(`${knowledgeBase.stats?.file_count || 0} 文件`)
  }
  return parts.join(' · ')
}

const cardTags = (knowledgeBase) => {
  const tags = [
    {
      name: getKbTypeLabel(knowledgeBase.kb_type || 'milvus'),
      color: getKbTypeColor(knowledgeBase.kb_type || 'milvus')
    },
    {
      name: getShareConfigLabel(knowledgeBase.share_config),
      color: 'gray'
    }
  ]
  if (knowledgeBase.embedding_model_spec) {
    tags.push({
      name: knowledgeBase.embedding_model_spec.split('/').slice(-1)[0],
      color: 'gray'
    })
  }
  return tags
}

const navigateToKnowledgeBase = (knowledgeBase) => {
  if (!kbUtils.supportsKnowledgeBaseDetail(knowledgeBase)) return
  router.push({ path: `/extensions/knowledge-bases/${knowledgeBase.kb_id}` })
}

const copyKnowledgeBaseId = async (knowledgeBase) => {
  try {
    await navigator.clipboard.writeText(knowledgeBase.kb_id)
  } catch {
    const textArea = document.createElement('textarea')
    textArea.value = knowledgeBase.kb_id
    document.body.appendChild(textArea)
    textArea.select()
    document.execCommand('copy')
    document.body.removeChild(textArea)
  }
  message.success('知识库 ID 已复制')
}

const deleteKnowledgeBase = (knowledgeBase) => {
  Modal.confirm({
    title: '删除知识库',
    content: `确定要删除知识库“${knowledgeBase.name}”吗？此操作不可撤销。`,
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    onOk: async () => {
      try {
        await knowledgeBaseApi.deleteKnowledgeBase(knowledgeBase.kb_id)
        message.success('知识库已删除')
        await knowledgeBaseStore.loadKnowledgeBases()
      } catch (error) {
        message.error(error.message || '删除失败')
        throw error
      }
    }
  })
}

const handleKnowledgeBaseAction = (key, knowledgeBase) => {
  if (key === 'copy') {
    copyKnowledgeBaseId(knowledgeBase)
    return
  }
  if (key === 'edit') {
    router.push({
      path: `/extensions/knowledge-bases/${knowledgeBase.kb_id}`,
      query: { action: 'edit' }
    })
    return
  }
  if (key === 'delete') {
    deleteKnowledgeBase(knowledgeBase)
  }
}

watch(
  () => route.path,
  (newPath) => {
    if (newPath === '/extensions' && route.query.tab === 'knowledge') {
      knowledgeBaseStore.loadKnowledgeBases()
    }
  }
)

const alerts = ref({})
const user = useUserStore()
let notice

/** 随目录加载读取提醒；账号切换和离开目录时不沿用旧结果。 */
async function loadAlerts() {
  notice?.abort()
  alerts.value = {}
  if (!user.isAdmin || !user.token) return
  const request = new AbortController()
  notice = request
  try {
    const data = await researchApi.alerts(request.signal)
    if (!request.signal.aborted) alerts.value = data
  } catch {
    if (!request.signal.aborted) message.warning('暂时无法同步专题提醒')
  }
}

watch([() => user.token, () => user.isAdmin], loadAlerts)
onBeforeUnmount(() => notice?.abort())
onMounted(() => {
  loadAlerts()
  loadSupportedKbTypes()
  knowledgeBaseStore.loadKnowledgeBases()
})

defineExpose({
  loading: computed(() => knowledgeBaseState.value.listLoading)
})
</script>

<style lang="less" scoped>
.knowledge-base-container {
  padding: 0;
}

.graph-shortcut {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 8px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 550;
  color: var(--main-700);
  text-decoration: none;

  &:hover, &:focus-visible { color: var(--main-800); background: var(--main-50); }
}

.loading-container {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  height: 300px;
  gap: 16px;
}
</style>

<style lang="less">
/* 下拉层 teleport 到 body，需使用菜单命名空间修正 Ant 默认的 inline 行盒高度。 */
.knowledge-base-action-menu .ant-dropdown-menu-title-content {
  display: flex;
  align-items: center;
  width: 100%;
}
</style>
