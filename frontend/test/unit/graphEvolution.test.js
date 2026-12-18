import assert from 'node:assert/strict'
import test from 'node:test'
import { getExtension } from '@antv/g6'
import { evolutionView, groupEntities, groupedGraphLayout } from '../../src/modules/knowledge/model/graphEvolution.js'
import { MEMORY_CATEGORIES, formatMemoryText, parseMemoryText, subscriptionUrl } from '../../src/modules/knowledge/model/research.js'

const node = (id, type = '人') => ({ id, type, name: '同名' })
const edge = (id, source_id, target_id, type = '采购') => ({ id, source_id, target_id, type })
const before = {
  nodes: [node('a'), node('b'), node('c', '仓库')],
  edges: [edge('1', 'a', 'b'), edge('2', 'a', 'c', '送达'), edge('3', 'b', 'a')]
}
const after = {
  nodes: [node('a'), node('b'), node('d', '仓库')],
  edges: [edge('1', 'a', 'b', '供应'), edge('7', 'a', 'd', '送达'), edge('8', 'b', 'a'), edge('9', 'd', 'a')],
  limited: true
}

test('对照保留方向相反的稳定边，识别关系更名、目标漂移，历史失效项不写回实时图', () => {
  const original = structuredClone(after)
  const { graph, diff } = evolutionView({ target_graph: after, baseline_graph: before })
  assert.deepEqual(diff, { emerged: 1, retired: 1, added: 1, invalid: 2, changed: 2 })
  assert.deepEqual(graph.edges.map(e => e.change), ['changed', 'changed', undefined, 'added', 'removed', 'removed'])
  assert.equal(new Set(graph.edges.map(e => e.id)).size, graph.edges.length)
  assert.equal(graph.limited, true)
  assert.equal(graph.nodes.find(n => n.id === 'c').change, 'removed')
  assert.equal(graph.nodes.find(n => n.id === 'd').change, 'added')
  assert.deepEqual(after, original)
  assert.equal(evolutionView({ target_graph: after }).graph, after)
})

test('聚合只显示跨组边，点开分组可恢复原始节点和每条边', () => {
  const graph = { nodes: before.nodes, edges: [...before.edges, edge('4', 'b', 'c'), edge('5', 'b', 'b')] }
  const grouped = groupEntities(graph, [])
  assert.equal(grouped.nodes.length, 2)
  assert.equal(grouped.nodes[0].cluster, '人')
  assert.equal(grouped.edges.length, 1)
  assert.equal(grouped.edges[0].count, 2)
  const restored = groupEntities(graph, ['人'])
  assert.deepEqual(restored.nodes.map(n => n.id), ['a', 'b', 'c'])
  assert.deepEqual(restored.edges, graph.edges)
  assert.equal(graph.nodes[0].expanded, undefined)
})

test('标签和历史纯文本双向兼容，前缀不在开头时不改变分类', () => {
  for (const { key } of MEMORY_CATEGORIES) {
    const parsed = parseMemoryText(formatMemoryText(key, ' 记录 '))
    assert.equal(parsed.category, key)
    assert.equal(parsed.body, '记录')
  }
  assert.equal(parseMemoryText('历史 [已过期] 说明').category, 'general')
  assert.equal(formatMemoryText('expired', ' '), '')
})

test('订阅转换保留明确的 RSS、Atom 地址，GitHub 仓库转 releases.atom', () => {
  for (const value of ['project.git', 'project/releases/', 'project/releases.atom', 'project']) {
    assert.equal(subscriptionUrl('https://github.com/owner/' + value, 'release'), 'https://github.com/owner/project/releases.atom')
  }
  for (const path of ['blog/rss', 'index.xml?lang=zh', 'a.atom', 'feed/']) {
    const url = 'https://example.org/' + path
    assert.equal(subscriptionUrl(url, 'feed'), url)
  }
  assert.equal(subscriptionUrl('https://example.org/a', 'feed'), 'https://example.org/a')
  assert.throws(() => subscriptionUrl('https://example.org/owner/name', 'release'))
  assert.throws(() => subscriptionUrl('https://me@example.org/feed', 'feed'))
})

test('大量类型与展开成员使用真实 G6 布局后仍保有可点击的间距', async () => {
  const raw = { nodes: Array.from({ length: 100 }, (_, i) => node(String(i), '类型' + (i % 30))), edges: [] }
  for (const expanded of [[], ['类型0'], [...new Set(raw.nodes.map(n => n.type))]]) {
    const data = groupEntities(raw, expanded)
    const Layout = getExtension('layout', groupedGraphLayout.type)
    const layout = new Layout(groupedGraphLayout)
    try {
      await layout.execute(data)
      const placed = []
      layout.forEachNode(n => placed.push([n.x, n.y]))
      assert.equal(placed.length, data.nodes.length)
      for (const [i, [x, y]] of placed.entries()) {
        for (const [a, b] of placed.slice(i + 1)) {
          assert.ok(Math.hypot(a - x, b - y) >= 80, '节点间距不足 80，圆点或点击区域重叠')
        }
      }
    } finally { layout.destroy() }
  }
})
