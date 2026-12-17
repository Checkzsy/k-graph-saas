<template>
  <div class="graph-insights-panel">
    <a-tabs v-model:activeKey="activeTab">
      <a-tab-pane key="communities" tab="社区与健康度">
        <div class="insights-toolbar">
          <span class="insights-subtitle">GraphRAG 社区聚类 · PageRank 枢纽 · Cognee 图谱体检</span>
          <a-button size="small" :loading="insightsLoading" @click="loadInsights">刷新分析</a-button>
        </div>
        <a-alert v-if="insightsError" type="error" :message="insightsError" show-icon class="insights-alert" />
        <a-spin :spinning="insightsLoading">
          <div v-if="insights" class="insights-grid">
            <div class="insights-card health-card">
              <div class="health-score-row">
                <div>
                  <div class="card-kicker">图谱健康度</div>
                  <div class="health-score">{{ insights.health.score }}<span>/100</span></div>
                </div>
                <div class="health-metrics">
                  <span>实体 {{ insights.summary.node_count }}</span>
                  <span>关系 {{ insights.summary.edge_count }}</span>
                  <span>社区 {{ insights.summary.community_count }}</span>
                  <span>孤立实体 {{ insights.health.orphan_count }}</span>
                  <span>平均度 {{ insights.summary.avg_degree }}</span>
                </div>
              </div>
              <ul class="recommend-list">
                <li v-for="(tip, idx) in insights.health.recommendations" :key="idx">{{ tip }}</li>
              </ul>
            </div>

            <div class="insights-card">
              <div class="card-kicker">核心枢纽（PageRank）与跨社区桥梁</div>
              <div class="chip-group">
                <a-tag
                  v-for="hub in insights.top_hubs.slice(0, 8)"
                  :key="hub.id"
                  color="blue"
                  class="clickable-chip"
                  @click="emit('focus-entity', hub.name)"
                >
                  {{ hub.name }} · deg {{ hub.degree }}
                </a-tag>
              </div>
              <div v-if="insights.bridge_entities.length" class="bridge-block">
                <div class="card-sub">跨社区桥梁实体</div>
                <div class="chip-group">
                  <a-tag
                    v-for="bridge in insights.bridge_entities.slice(0, 6)"
                    :key="bridge.id"
                    color="cyan"
                    class="clickable-chip"
                    @click="emit('focus-entity', bridge.name)"
                  >
                    {{ bridge.name }}（连接 {{ bridge.bridge_span }} 个社区）
                  </a-tag>
                </div>
              </div>
            </div>

            <div class="insights-card full-span">
              <div class="card-kicker">语义社区集群 ({{ insights.communities.length }})</div>
              <a-empty v-if="!insights.communities.length" description="暂无实体社区" />
              <div v-else class="community-list">
                <div v-for="comm in insights.communities.slice(0, 12)" :key="comm.id" class="community-item">
                  <div class="community-head">
                    <strong>#{{ comm.id }} {{ comm.label }}</strong>
                    <span class="community-meta">{{ comm.size }} 实体 · 内部边 {{ comm.internal_edges }} · 内聚度 {{ comm.cohesion }}</span>
                  </div>
                  <div class="community-summary">{{ comm.summary }}</div>
                  <div class="chip-group">
                    <a-tag
                      v-for="ent in comm.top_entities"
                      :key="ent.id"
                      class="clickable-chip"
                      @click="emit('focus-entity', ent.name)"
                    >
                      {{ ent.name }} ({{ ent.type }})
                    </a-tag>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </a-spin>
      </a-tab-pane>

      <a-tab-pane key="dual" tab="双层图谱检索">
        <div class="dual-controls">
          <a-input
            v-model:value="dualQuery"
            :maxlength="400"
            placeholder="输入问题或实体关键词（LightRAG 本地邻域 + 全局社区 RRF 融合）"
            allow-clear
            @keydown.enter="runDualRetrieve"
          />
          <a-select v-model:value="dualMode" style="width: 140px">
            <a-select-option value="hybrid">Hybrid 融合</a-select-option>
            <a-select-option value="local">Local 本地</a-select-option>
            <a-select-option value="global">Global 全局</a-select-option>
          </a-select>
          <a-button type="primary" :loading="dualLoading" :disabled="!dualQuery.trim()" @click="runDualRetrieve">
            执行双层检索
          </a-button>
        </div>
        <a-alert v-if="dualError" type="error" :message="dualError" show-icon class="insights-alert" />
        <div v-if="dualResult" class="dual-result">
          <div class="insights-card">
            <div class="card-head-row">
              <span class="card-kicker">RRF 融合命中实体 ({{ dualResult.fused_entities.length }})</span>
              <a-button size="small" @click="copyContext">复制 Markdown 上下文</a-button>
            </div>
            <div class="chip-group">
              <a-tag
                v-for="ent in dualResult.fused_entities"
                :key="ent.id"
                :color="ent.channels.length === 2 ? 'purple' : 'blue'"
                class="clickable-chip"
                @click="emit('focus-entity', ent.name)"
              >
                {{ ent.name }} [{{ ent.channels.join('+') }}]
              </a-tag>
            </div>
            <pre class="context-preview">{{ dualResult.fused_context_markdown }}</pre>
          </div>
        </div>
      </a-tab-pane>

      <a-tab-pane key="evolution" tab="时序演化与冲突雷达">
        <div class="insights-toolbar">
          <span class="insights-subtitle">Graphiti 风格跨历史帧事实演化 · 关系变更与目标漂移检测</span>
          <a-button size="small" :loading="evoLoading" @click="loadEvolution">刷新演化</a-button>
        </div>
        <a-alert v-if="evoError" type="error" :message="evoError" show-icon class="insights-alert" />
        <a-spin :spinning="evoLoading">
          <div v-if="evolution" class="evo-stack">
            <div class="evo-summary-row">
              <a-tag color="green">+{{ evolution.emerged_entities.length }} 新增实体</a-tag>
              <a-tag color="red">-{{ evolution.retired_entities.length }} 退场实体</a-tag>
              <a-tag color="blue">+{{ evolution.new_relations.length }} 新增关系</a-tag>
              <a-tag color="orange">-{{ evolution.invalidated_relations.length }} 失效关系</a-tag>
              <a-tag :color="evolution.fact_conflicts.length ? 'volcano' : 'default'">
                {{ evolution.fact_conflicts.length }} 项事实冲突/漂移
              </a-tag>
            </div>

            <div class="insights-card">
              <div class="card-kicker">事实冲突与漂移雷达</div>
              <a-empty v-if="!evolution.fact_conflicts.length" description="当前基线与实时图谱间未检测到关系变更或目标漂移" />
              <div v-else class="conflict-list">
                <div v-for="(c, idx) in evolution.fact_conflicts" :key="idx" class="conflict-item">
                  <a-tag :color="c.severity === 'high' ? 'red' : 'orange'">{{ c.kind }}</a-tag>
                  <span>{{ c.description }}</span>
                </div>
              </div>
            </div>

            <div class="insights-card">
              <div class="card-kicker">历史快照时间轴 ({{ evolution.timeline.length }} 帧)</div>
              <a-empty v-if="!evolution.timeline.length" description="尚未保存图谱历史帧，可在「专题研究 → 情报大屏」保存快照后追踪时序演化" />
              <div v-else class="timeline-list">
                <div v-for="fr in evolution.timeline" :key="fr.frame_id" class="timeline-row">
                  <strong>#{{ fr.frame_id }} {{ fr.title }}</strong>
                  <span>实体 {{ fr.node_count }} · 关系 {{ fr.edge_count }} · 密度 {{ fr.density }}</span>
                </div>
              </div>
            </div>
          </div>
        </a-spin>
      </a-tab-pane>
    </a-tabs>
  </div>
</template>

<script setup>
import { onUnmounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { graphApi } from '@/apis/graph_api'
import { researchApi } from '@/apis/research_api'

const props = defineProps({
  kbId: { type: String, required: true }
})

const emit = defineEmits(['focus-entity'])

const activeTab = ref('communities')
const insights = ref(null)
const insightsLoading = ref(false)
const insightsError = ref('')

const dualQuery = ref('')
const dualMode = ref('hybrid')
const dualResult = ref(null)
const dualLoading = ref(false)
const dualError = ref('')

const evolution = ref(null)
const evoLoading = ref(false)
const evoError = ref('')

const controllers = { insights: null, dual: null, evolution: null }
const seq = { insights: 0, dual: 0, evolution: 0 }

function abortChannel(channel) {
  if (controllers[channel]) {
    controllers[channel].abort()
    controllers[channel] = null
  }
}

function isAbortError(err) {
  return err?.name === 'AbortError' || err?.code === 'ERR_CANCELED'
}

async function loadInsights() {
  const targetKb = props.kbId
  if (!targetKb) return
  abortChannel('insights')
  const controller = new AbortController()
  controllers.insights = controller
  const token = ++seq.insights
  insightsLoading.value = true
  insightsError.value = ''
  try {
    const data = await graphApi.getInsights(targetKb, controller.signal)
    if (token === seq.insights && props.kbId === targetKb) {
      insights.value = data
    }
  } catch (err) {
    if (!isAbortError(err) && token === seq.insights && props.kbId === targetKb) {
      insightsError.value = err?.message || '加载图谱洞察失败'
    }
  } finally {
    if (token === seq.insights) {
      insightsLoading.value = false
    }
  }
}

async function runDualRetrieve() {
  const targetKb = props.kbId
  if (!targetKb || !dualQuery.value.trim()) return
  abortChannel('dual')
  const controller = new AbortController()
  controllers.dual = controller
  const token = ++seq.dual
  dualLoading.value = true
  dualError.value = ''
  try {
    const data = await graphApi.dualRetrieve(
      targetKb,
      { query: dualQuery.value.trim(), mode: dualMode.value },
      controller.signal
    )
    if (token === seq.dual && props.kbId === targetKb) {
      dualResult.value = data
    }
  } catch (err) {
    if (!isAbortError(err) && token === seq.dual && props.kbId === targetKb) {
      dualError.value = err?.message || '双层图谱检索失败'
    }
  } finally {
    if (token === seq.dual) {
      dualLoading.value = false
    }
  }
}

async function loadEvolution() {
  const targetKb = props.kbId
  if (!targetKb) return
  abortChannel('evolution')
  const controller = new AbortController()
  controllers.evolution = controller
  const token = ++seq.evolution
  evoLoading.value = true
  evoError.value = ''
  try {
    const data = await researchApi.evolution(targetKb, null, controller.signal)
    if (token === seq.evolution && props.kbId === targetKb) {
      evolution.value = data
    }
  } catch (err) {
    if (!isAbortError(err) && token === seq.evolution && props.kbId === targetKb) {
      evoError.value = err?.message || '加载时序演化失败'
    }
  } finally {
    if (token === seq.evolution) {
      evoLoading.value = false
    }
  }
}

async function copyContext() {
  if (!dualResult.value?.fused_context_markdown) return
  try {
    await navigator.clipboard.writeText(dualResult.value.fused_context_markdown)
    message.success('已复制双层检索上下文')
  } catch {
    message.warning('复制失败，请手动选中复制')
  }
}

watch(
  () => props.kbId,
  () => {
    abortChannel('insights')
    abortChannel('dual')
    abortChannel('evolution')
    insights.value = null
    dualResult.value = null
    evolution.value = null
    loadInsights()
    if (activeTab.value === 'evolution') {
      loadEvolution()
    }
  },
  { immediate: true }
)

watch(activeTab, (tab) => {
  if (tab === 'evolution' && !evolution.value && !evoLoading.value) {
    loadEvolution()
  }
})

onUnmounted(() => {
  abortChannel('insights')
  abortChannel('dual')
  abortChannel('evolution')
})
</script>

<style scoped lang="less">
.graph-insights-panel {
  min-height: 420px;
}

.insights-toolbar,
.card-head-row,
.community-head,
.timeline-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.insights-toolbar {
  margin-bottom: 12px;
}

.insights-subtitle,
.community-meta,
.card-sub {
  color: var(--gray-500);
  font-size: 12px;
}

.insights-alert {
  margin-bottom: 12px;
}

.insights-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

@media (max-width: 720px) {
  .insights-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.insights-card {
  border: 1px solid var(--gray-200);
  border-radius: 10px;
  padding: 12px;
  background: var(--gray-0);
}

.full-span {
  grid-column: 1 / -1;
}

.card-kicker {
  font-weight: 600;
  font-size: 13px;
  margin-bottom: 8px;
}

.health-score-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.health-score {
  font-size: 28px;
  font-weight: 700;
  color: var(--main-600);
  span {
    font-size: 13px;
    font-weight: 400;
    color: var(--gray-500);
  }
}

.health-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: var(--gray-600);
}

.recommend-list {
  margin: 10px 0 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--gray-600);
}

.chip-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.clickable-chip {
  cursor: pointer;
}

.bridge-block {
  margin-top: 10px;
}

.community-list,
.evo-stack,
.conflict-list,
.timeline-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.community-item {
  border: 1px solid var(--gray-150, #ebeef5);
  border-radius: 8px;
  padding: 10px;
}

.community-summary {
  margin: 6px 0 8px;
  font-size: 12px;
  color: var(--gray-600);
}

.dual-controls {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.context-preview {
  margin: 10px 0 0;
  padding: 10px;
  border-radius: 8px;
  background: var(--gray-50);
  border: 1px solid var(--gray-200);
  font-size: 12px;
  max-height: 280px;
  overflow: auto;
  white-space: pre-wrap;
}

.evo-summary-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.conflict-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.timeline-row {
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--gray-50);
  font-size: 12px;
}
</style>
