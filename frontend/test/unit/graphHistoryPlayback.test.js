import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { after, before } from 'node:test'
import { createRenderer, h, nextTick, reactive, ssrContextKey } from 'vue'
import { createTestServer } from '../helpers/createTestServer.js'

const sectionSourcePath = '../../src/modules/knowledge/ui/KnowledgeGraphSection.vue'

const node = () => ({ children: [], parent: null })
const renderer = createRenderer({
  createElement: node,
  createText: node,
  createComment: node,
  insert(child, parent) {
    child.parent = parent
    parent.children.push(child)
  },
  remove(child) {
    const idx = child.parent?.children.indexOf(child) ?? -1
    if (idx >= 0) child.parent.children.splice(idx, 1)
  },
  setText() {},
  setElementText() {},
  parentNode: (el) => el.parent,
  nextSibling: () => null,
  patchProp() {}
})

let server
let sectionComponent
let historyComponent

before(async () => {
  server = await createTestServer({
    server: { middlewareMode: true, hmr: false },
    ssr: { noExternal: ['ant-design-vue'] },
    plugins: [
      {
        name: 'graph-history-playback-boundaries',
        enforce: 'pre',
        resolveId(id) {
          if (id === 'ant-design-vue') return '\0ghp-ant'
        },
        load(id) {
          if (id === '\0ghp-ant') {
            return 'export const message = { info() {}, success() {}, error() {}, warning() {} }; export const Modal = { confirm() {} }'
          }
          if (id.endsWith('/src/modules/knowledge/model/knowledgeBase.js')) {
            return 'export const useKnowledgeBaseStore = () => globalThis.__ghp.kbStore'
          }
          if (id.endsWith('/src/modules/background-jobs/index.js')) {
            return 'export const useBackgroundJobsStore = () => ({ createJobRegistration: () => () => {} })'
          }
          if (id.endsWith('/src/modules/settings/index.js')) {
            return 'export const useConfigStore = () => ({ config: {} })'
          }
          if (id.endsWith('/src/modules/identity/index.js')) {
            return 'export const useUserStore = () => globalThis.__ghp.userStore'
          }
          if (id.endsWith('/src/apis/graph_api.js')) {
            return 'export const graphApi = new Proxy({}, { get: (_, k) => (...a) => globalThis.__ghp.graphApi[k](...a) })'
          }
          if (id.endsWith('/src/apis/knowledge_api.js')) {
            return 'export const documentApi = new Proxy({}, { get: (_, k) => (...a) => globalThis.__ghp.documentApi[k](...a) }); export const graphBuildApi = new Proxy({}, { get: (_, k) => (...a) => globalThis.__ghp.graphBuildApi[k](...a) })'
          }
          if (id.endsWith('/src/apis/research_api.js')) {
            return 'export const researchApi = new Proxy({}, { get: (_, k) => (...a) => globalThis.__ghp.researchApi[k](...a) })'
          }
          if (
            id.endsWith('.vue') &&
            !id.endsWith('/KnowledgeGraphSection.vue') &&
            !id.endsWith('/GraphHistory.vue')
          ) {
            return '<script>export default {}</script>'
          }
        }
      }
    ]
  })
  sectionComponent = (await server.ssrLoadModule('/src/modules/knowledge/ui/KnowledgeGraphSection.vue')).default
  historyComponent = (await server.ssrLoadModule('/src/modules/knowledge/ui/GraphHistory.vue')).default
})

after(async () => {
  await server?.close()
})

function makeGraph(tag) {
  return {
    nodes: [{ id: `n-${tag}`, name: `实体-${tag}`, type: 'Entity', properties: { entity_id: `e-${tag}` } }],
    edges: []
  }
}

async function flushMicrotasks(rounds = 4) {
  for (let i = 0; i < rounds; i++) {
    await nextTick()
    await Promise.resolve()
  }
}

/** 统一管理假定时器、document 替身与组件卸载顺序，确保 unmount 先于定时器恢复。 */
function createHarness(t, overrides = {}) {
  const realSetTimeout = globalThis.setTimeout
  const realClearTimeout = globalThis.clearTimeout
  const prevDocument = globalThis.document
  let nextId = 1
  const pending = new Map()
  const apps = []

  globalThis.setTimeout = (fn, ms) => {
    const id = nextId++
    pending.set(id, { fn, ms })
    return id
  }
  globalThis.clearTimeout = (id) => {
    pending.delete(id)
  }

  const kbStore = reactive({
    kbId: 'kb-live',
    knowledgeBase: { kb_id: 'kb-live', kb_type: 'milvus', stats: { file_count: 1 } }
  })
  const userStore = reactive({ token: 'tok-1', isAdmin: true })
  const graphCalls = []
  const historyCalls = []

  const env = {
    kbStore,
    userStore,
    graphCalls,
    historyCalls,
    graphApi: {
      getSubgraph: async (params) => {
        graphCalls.push(params)
        return { success: true, data: makeGraph(`live-${graphCalls.length}`) }
      },
      ...overrides.graphApi
    },
    documentApi: {
      getDocumentBasicInfo: async () => ({ meta: { filename: 'a.md' } }),
      ...overrides.documentApi
    },
    graphBuildApi: {
      getStatus: async () => ({
        kb_id: kbStore.kbId,
        locked: true,
        build_job_status: 'completed',
        total_chunks: 10,
        pending_chunks: 0,
        entity_count: 2,
        relationship_count: 1
      }),
      getFileStatus: async () => ({ pending_chunks: 0 }),
      ...overrides.graphBuildApi
    },
    researchApi: {
      compareFrames: (kbId, baseId, targetId, signal) =>
        new Promise((resolve, reject) => {
          historyCalls.push({ kind: 'compare', kbId, baseId, targetId, signal, resolve, reject })
        }),
      frame: (kbId, frameId, signal) =>
        new Promise((resolve, reject) => {
          historyCalls.push({ kind: 'frame', kbId, frameId, signal, resolve, reject })
        }),
      earlierFrames: async () => ({ items: [], has_more: false }),
      capture: async () => ({ created: false }),
      ...overrides.researchApi
    }
  }
  globalThis.__ghp = env
  globalThis.document = {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null
  }

  t.after(() => {
    for (const app of apps.splice(0)) app.unmount()
    globalThis.setTimeout = realSetTimeout
    globalThis.clearTimeout = realClearTimeout
    delete globalThis.__ghp
    if (prevDocument === undefined) delete globalThis.document
    else globalThis.document = prevDocument
  })

  const timers = {
    pending,
    fireByDelay(delayMs) {
      const match = [...pending.entries()].find(([, item]) => item.ms === delayMs)
      assert.ok(match, `expected timer with delay ${delayMs}ms`)
      const [id, item] = match
      pending.delete(id)
      item.fn()
    },
    hasDelay(delayMs) {
      return [...pending.values()].some((item) => item.ms === delayMs)
    }
  }

  function mountSection(propsInit = {}) {
    const props = reactive({ active: true, readonly: false, fileId: null, ...propsInit })
    let state
    const app = renderer.createApp({
      setup() {
        state = sectionComponent.setup(props, { expose() {}, emit() {} })
        return () => h('div')
      }
    })
    app.provide(ssrContextKey, { modules: new Set() })
    app.mount(node())
    apps.push(app)
    return { props, state, app }
  }

  function mountHistory(propsInit = {}) {
    const props = reactive({ kbId: 'kb-live', readonly: false, ...propsInit })
    const events = []
    let state
    const app = renderer.createApp({
      setup() {
        state = historyComponent.setup(props, { expose() {}, emit: (...a) => events.push(a) })
        return () => h('div')
      }
    })
    app.provide(ssrContextKey, { modules: new Set() })
    app.mount(node())
    apps.push(app)
    return { props, state, events, app }
  }

  return { env, timers, mountSection, mountHistory }
}

const timelinePayload = {
  timeline: [
    { frame_id: 10, captured_at: '2026-12-18T01:00:00Z', title: '帧一' },
    { frame_id: 20, captured_at: '2026-12-18T02:00:00Z', title: '帧二' }
  ],
  baseline_graph: makeGraph('f20'),
  target_graph: makeGraph('now'),
  fact_conflicts: []
}

test('播放期间构图轮询收尾与实时图刷新均不关闭时间轴，且不中断自动回放', async (t) => {
  // 模板中 GraphHistory 仅受 historyOpen 与 kbId 控制，不得绑定实时图数据 key 导致刷新重挂载。
  const templateSource = readFileSync(new URL(sectionSourcePath, import.meta.url), 'utf8')
  const historyTag = templateSource.match(/<GraphHistory\b[^>]*>/)?.[0]
  assert.ok(historyTag, 'KnowledgeGraphSection 应挂载 GraphHistory')
  assert.match(historyTag, /v-if="historyOpen"/)
  assert.match(historyTag, /:kb-id="kbId"/)
  assert.doesNotMatch(historyTag, /:key=/)

  let buildStatus = 'running'
  const { env, timers, mountSection, mountHistory } = createHarness(t, {
    graphBuildApi: {
      getStatus: async () => ({
        kb_id: env.kbStore.kbId,
        locked: true,
        build_job_status: buildStatus,
        total_chunks: 10,
        pending_chunks: buildStatus === 'running' ? 3 : 0,
        entity_count: 2,
        relationship_count: 1
      }),
      getFileStatus: async () => ({ pending_chunks: 0 })
    }
  })

  const section = mountSection({ active: true })
  await section.state.loadGraphBuildStatus()
  await flushMicrotasks()
  assert.equal(section.state.isBuildActive.value, true, '初始应处于构图运行态')
  assert.equal(timers.hasDelay(5000), true, '构图运行态应预约 5000ms 状态轮询')

  // 打开时间轴并进入自动播放。
  section.state.openHistory()
  assert.equal(section.state.historyOpen.value, true)
  const history = mountHistory({ kbId: env.kbStore.kbId })
  env.historyCalls[0].resolve(timelinePayload)
  await flushMicrotasks()
  assert.equal(history.state.frames.value.length, 3)

  history.state.toggle()
  assert.equal(history.state.playing.value, true)
  assert.equal(history.state.cursor.value, 0)
  assert.equal(env.historyCalls[1].kind, 'frame')
  env.historyCalls[1].resolve({ graph: makeGraph('f10') })
  await flushMicrotasks()
  assert.equal(history.state.playing.value, true)
  assert.equal(timers.hasDelay(3500), true)

  // 1) 通过真实的 5000ms 构图状态轮询转入 completed，验证轮询自身触发了实时图刷新且未关闭时间轴。
  const callsBeforePoll = env.graphCalls.length
  buildStatus = 'completed'
  timers.fireByDelay(5000)
  await flushMicrotasks()
  assert.equal(section.state.isBuildActive.value, false)
  assert.equal(env.graphCalls.length, callsBeforePoll + 1, '构图轮询收尾应自动触发一次实时图刷新')
  const liveNodeAfterPoll = section.state.graph.graphData.nodes[0]?.id
  assert.equal(liveNodeAfterPoll, `n-live-${env.graphCalls.length}`)
  assert.equal(section.state.historyOpen.value, true, '构图收尾触发的实时图刷新不得关闭时间轴')
  assert.equal(history.state.playing.value, true)

  // 2) 再手动触发一次实时图刷新，确认 graph.graphData.nodes 变更触发了实时图相关重置（如 grouped），同时保留时间轴。
  section.state.grouped.value = true
  await section.state.loadGraph()
  await flushMicrotasks()
  assert.equal(section.state.graph.graphData.nodes[0]?.id, `n-live-${env.graphCalls.length}`)
  assert.notEqual(section.state.graph.graphData.nodes[0]?.id, liveNodeAfterPoll)
  assert.equal(section.state.grouped.value, false, '实时图节点更新应重置实时图聚合状态')
  assert.equal(section.state.historyOpen.value, true, '手动实时图刷新不得关闭已打开的时间轴')
  assert.equal(history.state.playing.value, true)
  assert.equal(history.events.length, 0)

  // 3) 播放定时器继续推进 0 -> 1 -> 2，并在最后一帧自然停止。
  timers.fireByDelay(3500)
  assert.equal(history.state.cursor.value, 1)
  assert.equal(history.state.base.value, 0)
  assert.equal(env.historyCalls[2].kind, 'compare')
  assert.equal(env.historyCalls[2].baseId, 10)
  assert.equal(env.historyCalls[2].targetId, 20)
  env.historyCalls[2].resolve({ baseline_graph: makeGraph('f10'), target_graph: makeGraph('f20'), fact_conflicts: [] })
  await flushMicrotasks()
  assert.equal(history.state.playing.value, true)

  timers.fireByDelay(3500)
  assert.equal(history.state.cursor.value, 2)
  assert.equal(history.state.base.value, 1)
  assert.equal(env.historyCalls[3].targetId, null)
  env.historyCalls[3].resolve({ baseline_graph: makeGraph('f20'), target_graph: makeGraph('now-2'), fact_conflicts: [] })
  await flushMicrotasks()
  assert.equal(history.state.playing.value, false, '到达最新帧后应停止播放')
  assert.equal(timers.hasDelay(3500), false)
})

test('负向案例：切换知识库、文件筛选或切出页签时同步关闭时间轴，避免跨库串帧', async (t) => {
  const { env, mountSection } = createHarness(t)
  const section = mountSection({ active: true })

  section.state.openHistory()
  assert.equal(section.state.historyOpen.value, true)
  env.kbStore.kbId = 'kb-other'
  assert.equal(section.state.historyOpen.value, false)

  section.state.openHistory()
  assert.equal(section.state.historyOpen.value, true)
  section.props.fileId = 'file-1'
  assert.equal(section.state.historyOpen.value, false)

  section.props.fileId = null
  section.state.openHistory()
  assert.equal(section.state.historyOpen.value, true)
  section.props.active = false
  assert.equal(section.state.historyOpen.value, false)
})

test('负向案例：切后台暂停播放；手动 seek 或权限变化中止在途请求且丢弃晚到结果', async (t) => {
  const { env, timers, mountHistory } = createHarness(t)
  const history = mountHistory({ kbId: 'kb-live' })

  env.historyCalls[0].resolve(timelinePayload)
  await flushMicrotasks()

  // 启动播放并在切后台时触发定时器：应立即暂停且不再推进游标。
  history.state.toggle()
  env.historyCalls[1].resolve({ graph: makeGraph('f10') })
  await flushMicrotasks()
  assert.equal(history.state.playing.value, true)

  globalThis.document.hidden = true
  timers.fireByDelay(3500)
  assert.equal(history.state.playing.value, false)
  assert.equal(history.state.cursor.value, 0)
  assert.equal(env.historyCalls.length, 2)
  globalThis.document.hidden = false

  // 重新播放并手动 seek：旧请求被中止，晚到响应不得覆盖用户目标帧或重启定时器。
  history.state.toggle()
  const staleCall = env.historyCalls[2]
  history.state.seek(1)
  assert.equal(history.state.playing.value, false)
  assert.equal(staleCall.signal.aborted, true)
  const seekCall = env.historyCalls[3]
  seekCall.resolve({ baseline_graph: makeGraph('f10'), target_graph: makeGraph('f20'), fact_conflicts: [] })
  staleCall.resolve({ graph: makeGraph('stale-f10') })
  await flushMicrotasks()
  assert.equal(history.state.result.value.graph.nodes[0].id, 'n-f20')
  assert.equal(timers.hasDelay(3500), false)

  // 账号令牌变化：中止在途请求、清空结果并通知父组件关闭时间轴。
  history.state.seek(2)
  const authStaleCall = env.historyCalls[4]
  env.userStore.token = 'tok-2'
  await nextTick()
  assert.equal(authStaleCall.signal.aborted, true)
  assert.equal(history.state.result.value, null)
  assert.deepEqual(history.events, [['close']])
  authStaleCall.resolve({ baseline_graph: makeGraph('f20'), target_graph: makeGraph('leaked'), fact_conflicts: [] })
  await flushMicrotasks()
  assert.equal(history.state.result.value, null)
})
