import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { setImmediate } from 'node:timers'
import { createRenderer, h, nextTick, reactive, ssrContextKey } from 'vue'
import { createTestServer } from '../helpers/createTestServer.js'

const host = () => ({})
const renderer = createRenderer({
  createElement: host, createText: host, createComment: host, insert() {}, remove() {},
  setText() {}, setElementText() {}, parentNode: () => null, nextSibling: () => null, patchProp() {}
})
let server, component
before(async () => {
  server = await createTestServer({ server: { middlewareMode: true }, plugins: [{
    name: 'knowledge-hub-io', enforce: 'pre',
    load(id) {
      if (id.endsWith('/apis/research_api.js')) return 'export const researchApi = globalThis.__hubApi'
      if (id.endsWith('/apis/system_api.js')) return 'export const healthApi = {getDiscovery: async () => ({capabilities:{features:{knowledge:true}}})}'
      if (id.endsWith('/modules/identity/index.js')) return "export const useUserStore = () => ({token:'local-test',isAdmin:true})"
      if (id.endsWith('/modules/knowledge/index.js')) return "export { MEMORY_CATEGORIES, SOURCE_CHANNELS, formatMemoryText, localTime } from './model/research'"
    }
  }] })
  globalThis.__hubApi = {}
  component = (await server.ssrLoadModule('/src/pages/KnowledgeHubView.vue')).default
})
after(async () => { delete globalThis.__hubApi; await server?.close() })

const tick = () => new Promise(done => setImmediate(done))
function mount(t, section) {
  const existing = globalThis.document
  globalThis.document = { addEventListener() {}, removeEventListener() {} }
  let state
  const app = renderer.createApp({ setup() {
    state = component.setup(reactive({ section }), { expose() {}, emit() {} })
    return () => h('div')
  } })
  app.provide(ssrContextKey, { modules: new Set() })
  app.mount(host())
  t.after(() => { app.unmount(); if (existing) globalThis.document = existing; else delete globalThis.document })
  return state
}

test('刷新只保留已选可读库，没有交集时不改查别的库', async t => {
  let ids = ['a', 'b', 'c']
  const read = []
  globalThis.__hubApi.hubOverview = async () => ({ kb_cards: ids.map(kb_id => ({ kb_id, name: kb_id })) })
  globalThis.__hubApi.hubGraph = async keys => { read.push([...keys]); return { nodes: [], edges: [] } }
  const hub = mount(t, 'explore')
  await tick()
  assert.deepEqual(hub.selected.value, ['a', 'b'])
  hub.selected.value = ['a']
  await nextTick()
  ids = ['b', 'c']
  await hub.load()
  await tick()
  assert.deepEqual(hub.selected.value, [])
  assert.deepEqual(read, [['a', 'b'], ['a']])
  assert.equal(hub.graph.value, null)
})

test('撤销编辑权限后刷新，清除已打开的记忆草稿', async t => {
  const note = { id: 'n', kb_id: 'a', can_manage: true, body: '本地示例正文' }
  let items = [note]
  globalThis.__hubApi.hubMemories = async () => ({ items, kbs: [], counts: {} })
  const hub = mount(t, 'memories')
  await tick()
  hub.openEdit(note)
  assert.equal(hub.editing.value.body, note.body)
  items = [{ ...note, can_manage: false }]
  await hub.load()
  assert.equal(hub.editing.value, null)
})
