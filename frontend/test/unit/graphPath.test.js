import assert from 'node:assert/strict'
import test from 'node:test'
import { evidenceTarget, graphEntities, matchesExplanation, pathReferences, shortestPath } from '../../src/modules/knowledge/model/graphPath.js'

const entity = id => ({ id, name: '同名', type: '企业', properties: { entity_id: 'e' + id } })
const link = (id, source_id, target_id) => ({
  id, source_id, target_id, type: '提供', properties: { triple_id: 't' + id, chunk_id: 'c' + id }
})
const nodes = ['a', 'b', 'c', 'd', 'isolated'].map(entity)
const ab = link('ab', 'a', 'b')
const cb = link('cb', 'c', 'b')
const two = shortestPath(nodes, [ab, cb], 'a', 'c', true)

test('来源只取持久化标识；缺少片段的关系不能借其他来源补位', () => {
  assert.deepEqual(evidenceTarget(entity(0)), { kind: 'entity', record_id: 'e0' })
  assert.deepEqual(evidenceTarget(ab), { kind: 'triple', record_id: 'tab', chunk_id: 'cab' })
  assert.deepEqual(evidenceTarget({ properties: { chunk_id: 'cc' } }), { kind: 'chunk', record_id: 'cc' })
  assert.equal(evidenceTarget({ id: 'visual', properties: { triple_id: 't' } }), null)
  assert.equal(evidenceTarget({ id: 'visual', name: '同名' }), null)
})

test('提及边始终按目标实体和分块联合核验，缺少目标不能降级为分块查询', () => {
  const mention = { type: 'MENTIONS', source_id: 'raw-chunk', target_id: 'raw-node', properties: { chunk_id: 'c1' } }
  assert.deepEqual(evidenceTarget(mention, 'e1'), { kind: 'entity', record_id: 'e1', chunk_id: 'c1' })
  assert.equal(evidenceTarget(mention), null)
  assert.equal(evidenceTarget({ ...mention, type: '供应' }, 'e1'), null)
  assert.equal(evidenceTarget({ ...mention, properties: {} }, 'e1'), null)
})

test('同名实体按 ID 独立寻路，逆向仅改变遍历方向而不翻转原关系', () => {
  assert.deepEqual(two, [
    { from: 'a', to: 'b', edge: ab, reverse: false },
    { from: 'b', to: 'c', edge: cb, reverse: true }
  ])
  assert.equal(two[1].edge.source_id, 'c')
  assert.deepEqual(shortestPath(nodes, [ab, cb], 'a', 'c', false), [])
  assert.deepEqual(shortestPath(nodes, [ab], 'b', 'a', false), [])
  assert.deepEqual(shortestPath([entity(0), entity(1)], [link(0, 0, 1)], 0, 1, false).map(s => s.edge.id), [0])
})

test('BFS 选跳数最少的路径，不被回边、平行边、循环和自指干扰', () => {
  const links = [link('aa', 'a', 'a'), ab, link('ba', 'b', 'a'), link('bc', 'b', 'c'), link('cd', 'c', 'd'),
    link('second', 'a', 'b'), link('bd', 'b', 'd')]
  assert.deepEqual(shortestPath(nodes, links, 'a', 'd', false).map(s => s.edge.id), ['ab', 'bd'])
  assert.deepEqual(shortestPath(nodes, [...links, link('ad', 'a', 'd')], 'a', 'd', false).map(s => s.edge.id), ['ad'])
  for (const end of ['isolated', 'a', 'missing', null]) {
    assert.deepEqual(shortestPath(nodes, links, 'a', end, true), [])
  }
})

test('同一分块中的共同提及与未载入的节点均不构成可分析的跳', () => {
  const chunk = { id: 'chunk', type: 'Chunk', properties: { chunk_id: 'chunk' } }
  const mixed = [...nodes, chunk]
  assert.deepEqual(graphEntities(mixed), nodes)
  for (const via of ['chunk', 'missing']) {
    const edges = ['a', 'c'].map(id => ({ id, source_id: via, target_id: id, type: 'MENTIONS' }))
    assert.deepEqual(shortestPath(mixed, edges, 'a', 'c', true), [])
    assert.deepEqual(shortestPath(mixed, edges, via, 'c', true), [])
  }
})

test('长路径仍可浏览，但讲解和导出只允许 1–8 条精确引用', () => {
  assert.deepEqual(pathReferences(two), [
    { triple_id: 'tab', chunk_id: 'cab', reverse: false },
    { triple_id: 'tcb', chunk_id: 'ccb', reverse: true }
  ])
  const many = Array.from({ length: 1000 }, (_, i) => entity(i))
  const edges = many.slice(1).map(({ id }) => link(id, id - 1, id))
  const path = shortestPath(many, edges, '0', '999', false)
  assert.equal(path.length, 999)
  assert.equal(pathReferences(path.slice(0, 8)).length, 8)
  assert.equal(pathReferences(path.slice(0, 9)), null)
  assert.equal(pathReferences([]), null)
  assert.equal(pathReferences([{ edge: { properties: { triple_id: 't' } } }]), null)
})

test('拒绝跨来源、跳步、缺版本及损坏的讲解响应', () => {
  const refs = pathReferences(two)
  const steps = refs.map((step, i) => ({ ...step, index: i + 1, generation: 2, text: '解读' }))
  const valid = { steps, summary: '摘要' }
  assert.equal(matchesExplanation(refs, valid), true)
  for (const change of [{ index: 2 }, { generation: 0 }, { chunk_id: 'changed' }, { triple_id: 'different' }, { text: ' ' }, { text: 123 }]) {
    assert.equal(matchesExplanation(refs, { ...valid, steps: [{ ...steps[0], ...change }, steps[1]] }), false)
  }
  for (const change of [{ summary: '' }, { summary: {} }, { steps: [] }, { steps: [steps[1], steps[0]] }]) {
    assert.equal(matchesExplanation(refs, { ...valid, ...change }), false)
  }
})
