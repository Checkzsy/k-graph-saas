<template>
  <div class="graph-canvas-container" ref="rootEl">
    <div v-show="graphData.nodes.length > 0" class="graph-canvas" ref="container"></div>
    <div class="slots">
      <div v-if="$slots.top" class="overlay top">
        <slot name="top" />
      </div>
      <div class="canvas-content">
        <slot name="content" />
      </div>
      <div
        v-if="graphData.nodes.length && zoomPercent !== null"
        class="floating-panel graph-zoom"
        role="group"
        aria-label="图谱视图"
      >
        <button type="button" title="缩小" aria-label="缩小图谱" @click="zoomBy(0.8)">
          <Minus :size="16" />
        </button>
        <span class="zoom-value">{{ zoomPercent }}%</span>
        <button type="button" title="放大" aria-label="放大图谱" @click="zoomBy(1.25)">
          <Plus :size="16" />
        </button>
        <span class="zoom-separator" aria-hidden="true"></span>
        <button type="button" title="适配全图" aria-label="适配全图" @click="fitView">
          <Maximize :size="15" />
        </button>
      </div>
      <div class="graph-stats-wrapper" v-if="graphData.nodes.length > 0">
        <transition name="stats-panel">
          <div v-if="activeStatsPanel" class="floating-panel type-stats-card">
            <div class="panel-header">
              <span class="panel-title">
                {{ activeStatsPanel === 'node' ? '实体类型' : '关系类型' }}
              </span>
            </div>
            <div class="panel-body">
              <div class="type-stats-list">
                <div
                  v-for="item in activeTypeStats"
                  :key="item.name"
                  class="type-stats-row"
                  :title="`${item.name}: ${item.count}`"
                >
                  <span class="type-color" :style="{ backgroundColor: item.color }"></span>
                  <span class="type-name">{{ item.name }}</span>
                  <span class="type-count">{{ item.count }}</span>
                </div>
              </div>
            </div>
          </div>
        </transition>
        <div class="floating-panel graph-stats-panel">
          <button
            class="stat-item"
            :class="{ active: activeStatsPanel === 'node' }"
            type="button"
            @click="toggleStatsPanel('node')"
          >
            <span class="stat-label">实体</span>
            <span class="stat-value">{{ visibleEntityCount }}</span>
          </button>
          <button
            class="stat-item"
            :class="{ active: activeStatsPanel === 'edge' }"
            type="button"
            @click="toggleStatsPanel('edge')"
          >
            <span class="stat-label">关系</span>
            <span class="stat-value">{{ visibleRelationshipCount }}</span>
          </button>
        </div>
      </div>
      <div v-if="$slots.bottom" class="overlay bottom">
        <slot name="bottom" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { Graph, GraphEvent } from '@antv/g6'
import { Maximize, Minus, Plus } from '@lucide/vue'
import { usePreferredReducedMotion } from '@vueuse/core'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useThemeStore } from '@/shared/model/theme'

const props = defineProps({
  graphData: {
    type: Object,
    required: true,
    default: () => ({ nodes: [], edges: [] })
  },
  graphInfo: {
    type: Object,
    default: () => ({})
  },
  trace: { type: Object, default: null },
  tracing: { type: Boolean, default: false },
  labelField: { type: String, default: 'name' },
  autoFit: { type: Boolean, default: true },
  autoResize: { type: Boolean, default: true },
  layoutOptions: { type: Object, default: () => ({}) },
  nodeStyleOptions: { type: Object, default: () => ({}) },
  edgeStyleOptions: { type: Object, default: () => ({}) },
  enableFocusNeighbor: { type: Boolean, default: true },
  sizeByDegree: { type: Boolean, default: true },
  highlightKeywords: { type: Array, default: () => [] }
})

const emit = defineEmits(['ready', 'data-rendered', 'node-click', 'edge-click', 'canvas-click'])

const container = ref(null)
const rootEl = ref(null)
const themeStore = useThemeStore()
const activeStatsPanel = ref('')
const zoomPercent = ref(null)
const motion = usePreferredReducedMotion()
const viewportMotion = computed(() => motion.value === 'reduce' ? false : { duration: 240 })
let graphInstance = null
let resizeObserver = null
let renderTimeout = null
let retryCount = 0
let resizeTimer = null
let rendering = null
let isMounted = false
const MAX_RETRIES = 5

const defaultLayout = {
  type: 'd3-force',
  preventOverlap: true,
  alphaDecay: 0.1,
  alphaMin: 0.01,
  velocityDecay: 0.6,
  iterations: 150,
  force: {
    center: { x: 0.5, y: 0.5, strength: 0.1 },
    charge: { strength: -400, distanceMax: 600 },
    link: { distance: 100, strength: 0.8 }
  },
  collide: { radius: 40, strength: 0.8, iterations: 3 }
}

const CHUNK_NODE_LABEL = 'Chunk'
const CHUNK_NODE_COLOR = '#6b7280'
const CHUNK_MENTION_EDGE_LABEL = 'MENTIONS'
const NODE_LABEL_COLORS = [
  '#1c96ca',
  '#1bb69f',
  '#eda536',
  '#5b58ed',
  '#9674e9',
  '#4b92f4',
  '#ef7857',
  '#69b64f',
  '#df629e'
]
const EDGE_LABEL_COLORS = [
  '#7dd3fc',
  '#1aa3c4',
  '#14b8a6',
  '#f59e0b',
  '#ff5c5c',
  '#a78bfa',
  '#22c55e',
  '#ff8a3d'
]

// CSS 变量解析工具函数
function getCSSVariable(variableName, element = document.documentElement) {
  return getComputedStyle(element).getPropertyValue(variableName).trim()
}

function hashString(value) {
  let hash = 0
  for (let i = 0; i < value.length; i++) {
    hash = (hash << 5) - hash + value.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

function getPaletteColor(label, colors) {
  return colors[hashString(label) % colors.length]
}

function getNodeVisualLabel(node) {
  return node?.type || node?.normalized?.type || node?.properties?.label || 'Entity'
}

function getNodeColor(node) {
  const label = getNodeVisualLabel(node)
  if (label === CHUNK_NODE_LABEL) return CHUNK_NODE_COLOR
  return getPaletteColor(label, NODE_LABEL_COLORS)
}

function getEdgeVisualLabel(edge) {
  return edge?.type || edge?.normalized?.type || 'RELATED_TO'
}

function getEdgeColor(edge) {
  return getPaletteColor(getEdgeVisualLabel(edge), EDGE_LABEL_COLORS)
}

function isEntityNode(node) {
  return getNodeVisualLabel(node) !== CHUNK_NODE_LABEL
}

function isEntityRelationEdge(edge) {
  return getEdgeVisualLabel(edge) !== CHUNK_MENTION_EDGE_LABEL
}

function buildTypeStats(items, getName, getColor) {
  const counts = new Map()
  for (const item of items || []) {
    const name = getName(item)
    counts.set(name, (counts.get(name) || 0) + 1)
  }
  return Array.from(counts, ([name, count]) => ({
    name,
    count,
    color: getColor({ type: name, normalized: { type: name } })
  })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

const visibleEntityNodes = computed(() => (props.graphData?.nodes || []).filter(isEntityNode))

const visibleRelationshipEdges = computed(() =>
  (props.graphData?.edges || []).filter(isEntityRelationEdge)
)

const visibleEntityCount = computed(() => visibleEntityNodes.value.length)
const visibleRelationshipCount = computed(() => visibleRelationshipEdges.value.length)

const nodeTypeStats = computed(() =>
  buildTypeStats(visibleEntityNodes.value, getNodeVisualLabel, getNodeColor)
)

const edgeTypeStats = computed(() =>
  buildTypeStats(visibleRelationshipEdges.value, getEdgeVisualLabel, getEdgeColor)
)

const activeTypeStats = computed(() =>
  activeStatsPanel.value === 'node' ? nodeTypeStats.value : edgeTypeStats.value
)

function toggleStatsPanel(type) {
  activeStatsPanel.value = activeStatsPanel.value === type ? '' : type
}

function handleStatsOutsideClick(event) {
  if (!activeStatsPanel.value || !rootEl.value) return
  const statsWrapper = rootEl.value.querySelector('.graph-stats-wrapper')
  if (!statsWrapper?.contains(event.target)) activeStatsPanel.value = ''
}

function formatData() {
  const data = props.graphData || { nodes: [], edges: [] }
  const degrees = new Map()

  for (const n of data.nodes) {
    degrees.set(String(n.id), 0)
  }
  for (const e of data.edges) {
    const s = String(e.source_id)
    const t = String(e.target_id)
    degrees.set(s, (degrees.get(s) || 0) + 1)
    degrees.set(t, (degrees.get(t) || 0) + 1)
  }

  const entityIds = new Map(data.nodes.map(n => [String(n.id), n.properties?.entity_id]))
  const nodes = (data.nodes || []).map((n) => ({
    id: String(n.id),
    data: {
      label: n[props.labelField] ?? n.name ?? String(n.id),
      visualLabel: getNodeVisualLabel(n),
      color: getNodeColor(n),
      degree: degrees.get(String(n.id)) || 0,
      original: n // 保存原始数据
    }
  }))

  const edges = (data.edges || []).map((e, idx) => ({
    id: e.id != null ? String(e.id) : `edge-${idx}`,
    source: String(e.source_id),
    target: String(e.target_id),
    data: {
      label: e.type ?? '',
      visualLabel: getEdgeVisualLabel(e),
      mentionEntityId: e.type === 'MENTIONS' ? entityIds.get(String(e.target_id)) : undefined,
      color: getEdgeColor(e),
      original: e // 保存原始数据
    }
  }))

  return { nodes, edges }
}

function initGraph() {
  if (!container.value) return

  const width = container.value.offsetWidth
  const height = container.value.offsetHeight

  if (width === 0 && height === 0) {
    if (retryCount < MAX_RETRIES) {
      retryCount++
      clearTimeout(renderTimeout)
      renderTimeout = setTimeout(initGraph, 200)
    }
    return
  }

  retryCount = 0
  container.value.innerHTML = ''

  if (graphInstance) {
    try {
      graphInstance.destroy()
    } catch {
      // ignore cleanup error
    }
    graphInstance = null
  }

  graphInstance = new Graph({
    container: container.value,
    width,
    height,
    autoFit: props.autoFit ? { type: 'view', options: { when: 'overflow' }, animation: false } : undefined,
    // 让顶部工具与底部缩放控件留在可点击节点之外。
    padding: [58, 20, 60, 20],
    animation: motion.value === 'reduce' ? false : { duration: 280 },
    autoResize: props.autoResize,
    layout: props.layoutOptions.type === 'circular' ? props.layoutOptions : { ...defaultLayout, ...props.layoutOptions },
    node: {
      type: 'circle',
      style: {
        labelText: (d) => d.data.label,
        labelFill: getCSSVariable('--gray-800'),
        labelBackground: true,
        labelBackgroundFill: getCSSVariable('--gray-10'),
        labelBackgroundOpacity: 0.85,
        labelBackgroundRadius: 4,
        labelWordWrap: true, // enable label ellipsis
        labelMaxWidth: '430%',
        size: (d) => {
          if (d.data.original?.cluster) return Math.min(40 + 4 * Math.sqrt(d.data.original.size), 72)
          if (!props.sizeByDegree) return 24
          const deg = d.data.degree || 0
          return Math.min(15 + deg * 5, 50)
        },
        fill: (d) => d.data.original?.change === 'added' ? '#14ae83' : d.data.original?.change === 'removed' ? '#cb8596' : d.data.color,
        opacity: 0.9,
        stroke: d => d.data.original?.cluster ? getCSSVariable('--main-200') : getCSSVariable('--color-bg-container'),
        lineWidth: 1.5,
        shadowColor: getCSSVariable('--gray-400'),
        shadowBlur: 3,
        ...(props.nodeStyleOptions.style || {})
      },
      state: {
        pathDim: { opacity: 0.17, labelOpacity: 0.27 },
        pathNode: { stroke: getCSSVariable('--main-500'), lineWidth: 2.5, opacity: 1 },
        pathCurrent: {
          stroke: getCSSVariable('--main-700'), lineWidth: 3, opacity: 1,
          halo: true, haloStroke: getCSSVariable('--main-400'), haloLineWidth: 12, haloStrokeOpacity: 0.32
        }
      },
      palette: props.nodeStyleOptions.palette
    },
    edge: {
      type: 'quadratic',
      style: {
        labelText: (d) => d.data.label,
        labelFill: getCSSVariable('--gray-600'),
        labelFontSize: 11,
        labelBackground: true,
        labelBackgroundFill: getCSSVariable('--gray-0'),
        stroke: (d) => ({ added: '#0bac88', removed: '#dc6875', changed: '#8a4dff' })[d.data.original?.change] || d.data.color,
        lineDash: (d) => d.data.original?.change === 'removed' ? [7, 5] : [],
        curveOffset: (d) => d.data.original?.change === 'removed' ? -32 : 24,
        opacity: 0.77,
        lineWidth: (d) => d.data.original?.change ? 3 : d.data.original?.count ? Math.min(1.5 + Math.log2(d.data.original.count), 5) : 1.15,
        endArrow: true,
        ...(props.edgeStyleOptions.style || {})
      },
      state: {
        pathDim: { opacity: 0.1, labelOpacity: 0.12 },
        pathEdge: { stroke: getCSSVariable('--main-500'), opacity: 1, lineWidth: 2.6 },
        pathCurrent: { stroke: getCSSVariable('--main-700'), opacity: 1, lineWidth: 4, labelFontSize: 13, shadowBlur: 9, shadowColor: getCSSVariable('--main-400') }
      },
      palette: props.edgeStyleOptions.palette
    },
    behaviors: [
      'drag-element',
      'zoom-canvas',
      'drag-canvas',
      { type: 'hover-activate', enable: () => !props.tracing },
      { type: 'auto-adapt-label', padding: 3 },
      {
        type: 'click-select',
        enable: () => !props.tracing,
        degree: 1,
        state: 'selected', // 选中的状态
        neighborState: 'active', // 相邻节点附着状态
        unselectedState: 'inactive', // 未选中节点状态
        multiple: true,
        trigger: ['shift'],
        // 禁用默认的选中效果，避免与自定义事件冲突
        disableDefault: false
      }
    ]
  })

  // 用画布自身的比例回显滚轮、手势、按钮和适配变化，避免维护第二套视口状态。
  const instance = graphInstance
  const syncZoom = () => {
    if (instance === graphInstance && isMounted) {
      zoomPercent.value = Math.round(instance.getZoom() * 100)
    }
  }
  instance.on(GraphEvent.AFTER_RENDER, () => {
    syncZoom()
    if (instance !== graphInstance || !isMounted) return
    if (props.trace) paintPath(props.trace)
    if (motion.value !== 'reduce') {
      for (const { id, data } of instance.getData().nodes) {
        if (data.original?.change === 'added' || data.original?.cluster || data.original?.expanded) {
          instance.context.element?.getElement(id)?.getShape('key')?.animate(
            [{ opacity: 0.1 }, { opacity: 1 }], { duration: 520 })
        }
      }
    }
  })
  instance.on(GraphEvent.AFTER_TRANSFORM, syncZoom)

  // 绑定事件
  graphInstance.on('node:click', (evt) => {
    activeStatsPanel.value = ''
    const { target } = evt
    // 获取节点ID
    const nodeId = target.id
    const nodeData = graphInstance.getNodeData(nodeId)
    emit('node-click', nodeData)
  })

  graphInstance.on('edge:click', (evt) => {
    activeStatsPanel.value = ''
    const { target } = evt
    const edgeId = target.id
    const edgeData = graphInstance.getEdgeData(edgeId)
    emit('edge-click', edgeData)
  })

  graphInstance.on('canvas:click', () => {
    activeStatsPanel.value = ''
    emit('canvas-click')
  })

  emit('ready', graphInstance)
}

// 每个实例只运行一次布局；展开分组时若有新数据，当前渲染完成后只绘制最新版本。
async function setGraphData() {
  if (!isMounted) return
  if (!graphInstance) initGraph()
  const instance = graphInstance
  if (!instance) return
  if (rendering?.instance === instance) {
    rendering.pending = true
    return
  }
  const job = { instance, pending: false }
  rendering = job
  try {
    do {
      job.pending = false
      instance.setData(formatData())
      await instance.render()
      if (instance !== graphInstance || !isMounted) return
    } while (job.pending)
    applyHighlightKeywords()
    emit('data-rendered')
  } catch (error) {
    if (instance === graphInstance && isMounted) console.error('图谱渲染失败:', error)
  } finally {
    if (rendering === job) rendering = null
  }
}

// 关键词高亮功能
function applyHighlightKeywords() {
  if (props.tracing || !graphInstance || !props.highlightKeywords || props.highlightKeywords.length === 0) return

  const { nodes } = graphInstance.getData()
  const updates = {}

  nodes.forEach((node) => {
    const nodeLabel = node.data.label || node.data[props.labelField] || String(node.id)
    const shouldHighlight = props.highlightKeywords.some(
      (keyword) => keyword.trim() !== '' && nodeLabel.toLowerCase().includes(keyword.toLowerCase())
    )

    if (shouldHighlight) {
      updates[node.id] = ['highlighted']
    }
  })

  if (Object.keys(updates).length > 0) {
    graphInstance.setElementState(updates)
    graphInstance.draw()
  }
}

// 清除高亮
function clearHighlights() {
  if (!graphInstance) return

  const { nodes } = graphInstance.getData()
  const updates = {}

  nodes.forEach((node) => {
    updates[node.id] = []
  })

  if (Object.keys(updates).length > 0) {
    graphInstance.setElementState(updates)
    graphInstance.draw()
  }
}

function renderGraph() {
  if (!graphInstance) initGraph()
  setGraphData()
}

function refreshGraph() {
  stopFlow()
  if (!isMounted) return
  zoomPercent.value = null
  if (graphInstance) {
    try {
      graphInstance.destroy()
    } catch {
      // ignore cleanup error
    }
    graphInstance = null
  }
  if (container.value) container.value.innerHTML = ''
  retryCount = 0
  clearTimeout(renderTimeout)
  renderTimeout = setTimeout(() => {
    if (isMounted) renderGraph()
  }, 300)
}

/** 缩放围绕画布中心，兼容快捷按钮与触控板混合操作。 */
function zoomBy(factor) {
  return graphInstance?.zoomBy(factor, viewportMotion.value)
}

/** 仅恢复画面范围，不清空搜索与当前文件筛选。 */
function fitView() {
  return graphInstance?.fitView({}, viewportMotion.value)
}
function fitCenter() {
  if (graphInstance)
    try {
      graphInstance.fitCenter()
    } catch {
      // ignore
    }
}
function getInstance() {
  return graphInstance
}

/** 高亮整条路径及当前一步；退出时恢复图形，不修改业务数据和节点布局。 */
let flow, paintVersion = 0
function stopFlow() {
  paintVersion++
  flow?.cancel()
  flow = null
}
function paintPath(trace) {
  stopFlow()
  const version = paintVersion
  const instance = graphInstance
  if (!instance?.rendered || !isMounted) return
  const { nodes, edges } = instance.getData()
  const steps = trace?.steps || []
  const step = steps[trace?.index]
  const ids = new Set(steps.flatMap(item => [item.from, item.to]))
  const relations = new Set(steps.map(item => String(item.edge.id)))
  const states = Object.create(null)
  for (const { id } of nodes) {
    if (step ? id === step.from || id === step.to : trace?.start === id) states[id] = ['pathCurrent']
    else if (ids.has(id)) states[id] = ['pathNode']
    else states[id] = step ? ['pathDim'] : []
  }
  for (const { id } of edges) {
    if (step && id === String(step.edge.id)) states[id] = ['pathCurrent']
    else if (relations.has(id)) states[id] = ['pathEdge']
    else states[id] = step ? ['pathDim'] : []
  }
  instance.setElementState(states, false).then(() => {
    if (version !== paintVersion || !step || motion.value === 'reduce' || document.hidden ||
      !isMounted || graphInstance !== instance) return
    const shape = instance.context.element?.getElement(String(step.edge.id))?.getShape('key')
    if (!shape) return
    flow = shape.animate([
      { lineDash: [14, 5], lineDashOffset: 0 },
      { lineDash: [14, 5], lineDashOffset: step.reverse ? 38 : -38 }
    ], { duration: 1100, iterations: Infinity })
  }).catch(() => {
    if (isMounted && graphInstance === instance) console.warn('路径高亮暂不可用')
  })
}

watch(() => props.trace, paintPath)
function updateFlow() {
  if (document.hidden || motion.value === 'reduce') stopFlow()
  else if (props.trace) paintPath(props.trace)
}
watch(motion, updateFlow)

async function focusNode(id) {
  if (!graphInstance || !props.enableFocusNeighbor) return
  const { nodes, edges } = graphInstance.getData()
  const nodeIds = nodes.map((n) => n.id)
  const edgeIds = edges.map((e) => e.id)
  const updates = {}
  nodeIds.forEach((nid) => (updates[nid] = ['hidden']))
  edgeIds.forEach((eid) => (updates[eid] = ['hidden']))
  const neighborSet = new Set()
  const related = []
  edges.forEach((e) => {
    if (e.source === id) {
      neighborSet.add(e.target)
      related.push(e.id)
    } else if (e.target === id) {
      neighborSet.add(e.source)
      related.push(e.id)
    }
  })
  updates[id] = ['focus']
  Array.from(neighborSet).forEach((nid) => (updates[nid] = ['focus']))
  related.forEach((eid) => (updates[eid] = ['focus']))
  const instance = graphInstance
  await instance.setElementState(updates)
  if (instance === graphInstance && isMounted) await instance.draw()
}

async function clearFocus() {
  if (!graphInstance) return
  const { nodes, edges } = graphInstance.getData()
  const nodeIds = nodes.map((n) => n.id)
  const edgeIds = edges.map((e) => e.id)
  const updates = {}
  nodeIds.forEach((nid) => (updates[nid] = []))
  edgeIds.forEach((eid) => (updates[eid] = []))
  const instance = graphInstance
  await instance.setElementState(updates)
  if (instance === graphInstance && isMounted) await instance.draw()
}

watch(
  () => props.graphData,
  () => {
    if (!isMounted) return
    clearTimeout(renderTimeout)
    renderTimeout = setTimeout(() => setGraphData(), 50)
  },
  { deep: true }
)

// 监听关键词变化
watch(
  () => props.highlightKeywords,
  () => {
    if (graphInstance && isMounted) {
      clearHighlights()
      setTimeout(() => {
        if (isMounted) applyHighlightKeywords()
      }, 50)
    }
  },
  { deep: true }
)

// 监听主题切换，重新加载图形
watch(
  () => themeStore.isDark,
  () => {
    if (graphInstance && isMounted) {
      refreshGraph()
    }
  }
)

onMounted(() => {
  isMounted = true
  document.addEventListener('visibilitychange', updateFlow)
  document.addEventListener('click', handleStatsOutsideClick)
  // ResizeObserver 监听容器尺寸，自动重渲染
  if (window.ResizeObserver) {
    resizeObserver = new ResizeObserver(() => {
      if (!container.value || !graphInstance || !isMounted) return
      const width = container.value.offsetWidth
      const height = container.value.offsetHeight
      if (width === 0 || height === 0) return
      graphInstance.setSize(width, height)
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        if (graphInstance?.rendered && isMounted) {
          fitView()
        }
      }, 150)
    })
    if (container.value) resizeObserver.observe(container.value)
  } else {
    window.addEventListener('resize', refreshGraph)
  }

  clearTimeout(renderTimeout)
  renderTimeout = setTimeout(() => {
    if (isMounted) renderGraph()
  }, 300)

})

onUnmounted(() => {
  isMounted = false
  stopFlow()
  document.removeEventListener('visibilitychange', updateFlow)
  document.removeEventListener('click', handleStatsOutsideClick)
  window.removeEventListener('resize', refreshGraph)
  resizeObserver?.disconnect()
  clearTimeout(renderTimeout)
  clearTimeout(resizeTimer)
  try {
    graphInstance?.destroy()
  } catch {
    // ignore cleanup error
  }
  graphInstance = null
})

// 暴露方法
defineExpose({
  refreshGraph,
  fitView,
  fitCenter,
  getInstance,
  focusNode,
  clearFocus,
  setData: setGraphData,
  applyHighlightKeywords,
  clearHighlights
})
</script>

<style lang="less">
.graph-canvas-container {
  position: relative;
  width: 100%;
  height: 100%;
  background-color: var(--gray-10);
  background-image: radial-gradient(color-mix(in srgb, var(--main-300) 20%, transparent) .75px, transparent 1px);
  background-size: 22px 22px;
  container-type: inline-size;
  border-radius: 14px;
  overflow: hidden;

  @media (prefers-reduced-motion: no-preference) {
    .graph-canvas, .graph-zoom { animation: reveal-graph .42s var(--ease-out-graph) both; }
  }
  @keyframes reveal-graph {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  .graph-canvas {
    width: 100%;
    height: 100%;
  }

  .graph-zoom {
    position: absolute;
    left: 12px;
    bottom: 12px;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    pointer-events: auto;
    z-index: 10;
    color: var(--gray-800);

    button {
      display: grid;
      place-items: center;
      cursor: pointer;
      width: 32px;
      height: 32px;
      border: 0;
      border-radius: 7px;
      color: inherit;
      background: transparent;
      &:hover, &:focus-visible {
        color: var(--main-800);
        background: var(--main-50);
      }
      &:focus-visible { outline: 2px solid var(--main-500); }
    }

    .zoom-value {
      min-width: 48px;
      text-align: center;
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .zoom-separator { width: 1px; height: 17px; margin-inline: 3px; background: var(--gray-200); }
  }

  @container (max-width: 375px) {
    .graph-zoom { left: 6px; bottom: 8px; }
    .graph-zoom .zoom-value, .graph-zoom .zoom-separator { display: none; }
    .graph-zoom button { width: 28px; height: 28px; }
  }

  .graph-stats-wrapper {
    position: absolute;
    bottom: 12px;
    right: 12px;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    pointer-events: auto;
    z-index: 10;
  }

  .floating-panel {
    background: color-mix(in srgb, var(--gray-0) 93%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border: 1px solid var(--border-surface);
    border-radius: 12px;
    box-shadow: 0 3px 14px -4px var(--shadow-3);
    font-size: 13px;
    user-select: auto;

    .panel-header {
      display: flex;
      align-items: center;
      padding: 10px 14px;
      border-bottom: 1px solid var(--gray-200);
    }

    .panel-title {
      color: var(--gray-1000);
      font-size: 13px;
      font-weight: 600;
      line-height: 1.2;
    }

    .panel-body {
      padding: 10px 14px;
    }
  }

  .graph-stats-panel {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 6px 12px;

    .stat-item {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 2px 0;
      border: 0;
      background: transparent;
      cursor: pointer;
      font: inherit;
      line-height: 1.4;

      &:hover,
      &.active {
        .stat-label,
        .stat-value {
          color: var(--main-color);
        }
      }

      .stat-label {
        color: var(--color-text-secondary);
        font-weight: 500;
      }

      .stat-value {
        color: var(--color-text);
        font-weight: 600;
      }

      .stat-total {
        color: var(--gray-400);
        font-size: 11px;
      }
    }
  }

  .type-stats-card {
    width: 220px;
    max-width: calc(100vw - 40px);
    overflow: hidden;
    transform-origin: bottom right;
  }

  .type-stats-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 220px;
    overflow-y: auto;
    padding-right: 2px;
  }

  .type-stats-row {
    display: grid;
    grid-template-columns: 12px minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    padding: 4px 6px;
    border-radius: 6px;

    &:hover {
      background: var(--gray-50);
    }
  }

  .type-color {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    box-shadow:
      0 0 0 1px var(--color-bg-container),
      0 0 0 2px var(--gray-200);
  }

  .type-name {
    min-width: 0;
    overflow: hidden;
    color: var(--gray-800);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .type-count {
    color: var(--gray-1000);
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .slots {
    // 让整层覆盖容器默认不接收指针事件（便于穿透到底下画布）
    pointer-events: none;
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    z-index: 999;

    .overlay {
      width: 100%;
      flex-shrink: 0;
      flex-grow: 0;
      pointer-events: auto;

      &.top {
        top: 0;
      }
      &.bottom {
        bottom: 0;
      }
    }
    .canvas-content {
      // 中间内容层及其子元素全部穿透
      pointer-events: none;
      flex: 1;
      background: transparent !important;
    }
    .canvas-content * {
      pointer-events: none;
    }
  }
}

.stats-panel-enter-active,
.stats-panel-leave-active {
  transform-origin: bottom right;
  transition: transform 0.2s ease, opacity 0.2s ease;
}

.stats-panel-enter-from,
.stats-panel-leave-to {
  transform: translateY(8px) scaleY(0.96);
  opacity: 0;
}

/* 高亮节点的脉冲动画效果 */
@keyframes highlightPulse {
  0% {
    filter: brightness(1);
  }
  50% {
    filter: brightness(1.3) drop-shadow(0 0 8px color-mix(in srgb, var(--color-error-500) 80%, transparent));
  }
  100% {
    filter: brightness(1);
  }
}

.highlight-animation {
  animation: highlightPulse 2s infinite ease-in-out;
}
@media (prefers-reduced-motion: reduce) {
  .stats-panel-enter-active, .stats-panel-leave-active { transition: none; }
}
</style>
