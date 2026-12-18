import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { createRenderer, h, nextTick, reactive, ssrContextKey } from 'vue'
import { createTestServer } from '../helpers/createTestServer.js'

const host = () => ({})
const renderer = createRenderer({
  createElement: host, createText: host, createComment: host, insert() {}, remove() {},
  setText() {}, setElementText() {}, parentNode: () => null, nextSibling: () => null, patchProp() {}
})
const user = reactive({ token: 'fixture', isAdmin: true })
let server, panel, sources, api
before(async () => {
  globalThis.__graphEvidenceUser = user
  server = await createTestServer({
    server: { middlewareMode: true },
    plugins: [{
      name: 'graph-evidence-io', enforce: 'pre',
      load(id) {
        if (id.endsWith('/src/modules/identity/index.js')) return 'export const useUserStore = () => globalThis.__graphEvidenceUser'
        if (id.endsWith('/src/apis/base.js')) return 'export const apiGet = (...args) => globalThis.__evidenceIo(...args); export const apiPost = apiGet'
      }
    }]
  })
  api = (await server.ssrLoadModule('/src/apis/graph_api.js')).graphApi
  panel = (await server.ssrLoadModule('/src/modules/knowledge/ui/GraphPathPanel.vue')).default
  sources = (await server.ssrLoadModule('/src/modules/knowledge/ui/GraphSources.vue')).default
})
after(async () => {
  await server?.close()
  delete globalThis.__evidenceIo
  delete globalThis.__graphEvidenceUser
})

const edge = (id, a, b) => ({ id, source_id: a, target_id: b, properties: { triple_id: id, chunk_id: 'c' + id } })
const ab = edge('ab', 'a', 'b')
const cb = edge('cb', 'c', 'b')
const item = (chunk_id, generation = 1) => ({ chunk_id, generation, excerpt: '原文' })
const response = { summary: '讲解', steps: [{ index: 1, text: '依据', triple_id: 'ab', chunk_id: 'cab', generation: 1 }] }

/** 挂载真实组件状态，网络替身即使中止也能晚到，验证旧请求不能写回。 */
function mount(t, component) {
  const requests = []
  const events = []
  globalThis.__evidenceIo = (...args) => new Promise((resolve, reject) => requests.push({ args, resolve, reject }))
  const props = reactive({
    kbId: 'kb & 1', fileId: 'file & 2', record: ab, generation: null,
    graphData: { nodes: ['a', 'b', 'c'].map(id => ({ id, properties: { entity_id: 'e' + id }, name: id })), edges: [ab, cb] },
    initial: { start: 'a', end: 'b', edge: ab }
  })
  let state
  const app = renderer.createApp({
    setup() {
      state = component.setup(props, { expose() {}, emit: (...args) => events.push(args) })
      return () => h('div')
    }
  })
  app.provide(ssrContextKey, { modules: new Set() })
  app.mount(host())
  t.after(() => { app.unmount(); user.isAdmin = true; user.token = 'fixture' })
  return { requests, props, state, events }
}

test('导出消费二进制响应，保留文件范围与取消信号', async () => {
  const signal = new AbortController().signal
  const steps = [{ triple_id: 'ab', chunk_id: 'cab', reverse: false }]
  globalThis.__evidenceIo = async (url, data, opts, auth, format) => {
    assert.equal(new URL(url, 'https://example.test').searchParams.get('kb_id'), 'kb & 1')
    assert.deepEqual(data, { file_id: 'a', steps })
    assert.equal(opts.signal, signal)
    assert.equal(auth, true)
    assert.equal(format, 'blob')
    return new Response('# 原文', { headers: { 'Content-Type': 'text/markdown' } })
  }
  const blob = await api.downloadPath('kb & 1', steps, 'a', signal)
  assert.ok(blob instanceof Blob)
  assert.equal(await blob.text(), '# 原文')
})

test('切换边后晚到的原文不能覆盖新来源，失去角色后清空预览', async t => {
  const { requests, props, state } = mount(t, sources)
  const url = new URL(requests[0].args[0], 'https://example.test')
  assert.equal(url.searchParams.get('record_id'), 'ab')
  assert.equal(url.searchParams.get('chunk_id'), 'cab')
  assert.equal(url.searchParams.get('file_id'), 'file & 2')
  props.record = cb
  await nextTick()
  assert.equal(requests[0].args[1].signal.aborted, true)
  requests[1].resolve({ items: [item('ccb')] })
  requests[0].resolve({ items: [item('cab')] })
  await nextTick()
  assert.deepEqual(state.items.value.map(e => e.chunk_id), ['ccb'])
  state.preview.value = state.items.value[0]
  user.isAdmin = false
  await nextTick()
  assert.equal(state.items.value.length, 0)
  assert.equal(state.preview.value, null)
})

test('翻页移除旧证据；回到上一页时按新版本重查，不保留已删除条目', async t => {
  const { requests, state, props } = mount(t, sources)
  props.record = { properties: { entity_id: 'a' } }
  await nextTick()
  const cursor = JSON.stringify({ file_id: 'a', chunk_id: 'e', chunk_index: 4 })
  requests[1].resolve({ items: ['a', 'b', 'c', 'd', 'e'].map(id => item(id)), next_cursor: cursor })
  await nextTick()
  const next = state.load([...state.cursors.value, state.nextCursor.value])
  assert.equal(state.items.value.length, 0)
  assert.equal(new URL(requests[2].args[0], 'https://example.test').searchParams.get('cursor'), cursor)
  requests[2].resolve({ items: [item('f')], next_cursor: null })
  await next
  assert.deepEqual(state.items.value.map(row => row.chunk_id), ['f'])
  const back = state.load(state.cursors.value.slice(0, -1))
  assert.ok(!new URL(requests[3].args[0], 'https://example.test').searchParams.has('cursor'))
  requests[3].resolve({ items: [item('b', 2), item('c')], next_cursor: null })
  await back
  assert.deepEqual(state.items.value.map(row => [row.chunk_id, row.generation]), [['b', 2], ['c', 1]])
})

test('代次不匹配使讲解失效并保留错误提示，不循环获取', async t => {
  const { requests, props, state, events } = mount(t, sources)
  requests[0].resolve({ items: [item('cab')] })
  await nextTick()
  props.generation = 1
  await nextTick()
  requests[1].resolve({ items: [item('cab', 2)] })
  await nextTick()
  assert.deepEqual(events, [['invalid']])
  props.generation = null
  await nextTick()
  assert.match(state.error.value, /失效/)
  assert.equal(state.items.value.length, 0)
  assert.equal(requests.length, 2)
})

test('快速重复讲解只发一次；路径切换拒绝旧结果，点击路径内的边只变更步骤', async t => {
  const { requests, state } = mount(t, panel)
  const old = state.run('explain')
  await state.run('explain')
  assert.equal(requests.length, 1)
  assert.deepEqual(requests[0].args[1], { file_id: 'file & 2', steps: [{ triple_id: 'ab', chunk_id: 'cab', reverse: false }] })
  state.setEndpoint('end', 'c')
  assert.ok(requests[0].args[2].signal.aborted)
  requests[0].resolve(response)
  await old
  assert.equal(state.answer.value, null)
  assert.equal(state.path.value.length, 2)
  assert.ok(state.pickEdge('cb'))
  assert.equal(state.active.value, 1)
  assert.equal(state.pickEdge('other'), false)
  assert.equal(state.path.value.length, 2)
})

test('用户切换清理讲解；来源变更后不继续导出', async t => {
  const { requests, state } = mount(t, panel)
  const first = state.run('explain')
  requests[0].resolve(response)
  await first
  assert.equal(state.answer.value.summary, '讲解')
  user.token = 'another'
  assert.equal(state.answer.value, null)
  const second = state.run('explain')
  requests[1].reject({ status: 409 })
  await second
  assert.equal(state.stale.value, true)
  await state.run('download')
  assert.equal(requests.length, 2)
})

test('交互故事走 HTML 下载接口，保留路径和文件范围，不触发 AI 讲解', async t => {
  const { requests, state } = mount(t, panel)
  const run = state.run('story')
  await state.run('explain')
  assert.equal(requests.length, 1)
  const [url, data, options, auth, type] = requests[0].args
  assert.equal(new URL(url, 'https://example.test').pathname, '/api/graph/story-report')
  assert.deepEqual(data, { file_id: 'file & 2', steps: [{ triple_id: 'ab', chunk_id: 'cab', reverse: false }] })
  assert.ok(auth && !options.signal.aborted)
  assert.equal(type, 'blob')
  requests[0].reject({ status: 409 })
  await run
  assert.equal(state.stale.value, true)
  assert.equal(state.answer.value, null)
})
