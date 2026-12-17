import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { activeRuns, frameDiff, researchQuery, sourceFilesSignature, textDiff } from '../../src/modules/knowledge/model/research.js'
import { buildScene, project } from '../../src/modules/knowledge/model/space.js'

test('研究查询清理并去重域名，拒绝完整网址和超额筛选', () => {
  const form = { sites: 'Example.org，example.org; hello.world', count: 3, query: '  主题  ', timeRange: '' }
  assert.deepEqual(researchQuery(form), { sites: ['example.org', 'hello.world'], count: 3, query: '主题', time_range: null })
  for (const sites of ['https://example.org', Array.from({ length: 9 }, (_, i) => i + '.test').join(',')]) {
    assert.throws(() => researchQuery({ ...form, sites }))
  }
})

test('增量比较保留顺序、空行与重复行，可还原任意一侧', () => {
  for (const [before, after] of [['a\nb\nc\nd', 'a\nB\nc\nD'], ['a\n\nb', 'a\nb\n'], ['a\na\nb', 'a\nb\na'], ['', 'first'], ['同一段', '同一段']]) {
    const { rows } = textDiff(before, after)
    assert.equal(rows.filter(r => r.kind !== 'add').map(r => r.text).join('\n'), before)
    assert.equal(rows.filter(r => r.kind !== 'remove').map(r => r.text).join('\n'), after)
  }
})

test('大段变化不分配无界二维数组', () => {
  const { compact, rows } = textDiff('旧\n'.repeat(10000), '新\n'.repeat(10000))
  assert.equal(compact, true)
  assert.ok(rows.length <= 3)
})

const g = {
  nodes: ['1', '2', '3'].map(id => ({ id, name: '同名', type: '实体' })),
  edges: [{ id: 'a', source_id: '1', target_id: '2', type: '供货' }]
}

test('图谱快照按稳定 ID 比较，重复名称不能合并，旋转不视为关系变化', () => {
  const copy = { nodes: [g.nodes[2], g.nodes[1], { id: '4', name: '同名' }], edges: [] }
  const delta = frameDiff(g, copy)
  assert.deepEqual(delta.nodes.added.map(n => n.id), ['4'])
  assert.deepEqual(delta.nodes.removed.map(n => n.id), ['1'])
  assert.deepEqual(delta.edges.removed.map(e => e.id), ['a'])
  assert.equal(frameDiff(g, g).nodes.removed.length, 0)
})

test('3D 坐标可复现，非法边不出现，保留邻接方向和深度透视', () => {
  const extra = { ...g, edges: [...g.edges, { source_id: '1', target_id: 'missing' }] }
  const scene = buildScene(extra)
  assert.equal(scene.edges.length, 1)
  assert.equal(scene.points.get('1').links[0].forward, true)
  assert.equal(scene.points.get('2').links[0].forward, false)
  assert.equal(scene.points.get('3').degree, 0)
  const p = scene.nodes[2]
  assert.equal(p.z, buildScene(g).nodes[2].z)
  assert.notEqual(project(p, 0, 0, 1, 800, 500).x, project(p, 1, 0, 1, 800, 500).x)
  const near = project({ ...p, z: 1 }, 0, 0, 1, 800, 500)
  const far = project({ ...p, z: -1 }, 0, 0, 1, 800, 500)
  assert.ok(near.radius > far.radius)
  assert.deepEqual(buildScene({ nodes: [], edges: [] }).nodes, [])
  const solo = buildScene({ nodes: [g.nodes[0]], edges: [] }).nodes[0]
  assert.equal(project(solo, 0, 0, 1, 800, 500).x, 400)
})

test('研究队列或索引进行时及时刷新，完成后回到空闲速率', () => {
  assert.equal(activeRuns(null), false)
  assert.equal(activeRuns({ runs: [{ status: 'running' }] }), true)
  assert.equal(activeRuns({ sources: [{ file_status: 'indexing' }] }), true)
  assert.equal(activeRuns({ runs: [{ status: 'success' }] }), false)
})

test('来源文件签名在发布、索引终态变化或删除时变化，纯轮询不重复触发', () => {
  const base = {
    as_of: '2026-12-17T08:00:00Z',
    sources: [
      { id: 'b', revision: 1, file_id: 'f2', file_status: 'indexing' },
      { id: 'a', revision: 1, file_id: 'f1', file_status: 'indexed' }
    ]
  }
  const reordered = { as_of: '2026-12-17T08:01:00Z', sources: [...base.sources].reverse() }
  assert.equal(sourceFilesSignature(base), sourceFilesSignature(reordered))
  assert.notEqual(
    sourceFilesSignature(base),
    sourceFilesSignature({
      sources: [
        { id: 'a', revision: 1, file_id: 'f1', file_status: 'indexed' },
        { id: 'b', revision: 1, file_id: 'f2', file_status: 'indexed' }
      ]
    })
  )
  assert.notEqual(
    sourceFilesSignature(base),
    sourceFilesSignature({
      sources: [
        { id: 'a', revision: 1, file_id: 'f1', file_status: 'indexed' },
        { id: 'b', revision: 1, file_id: 'f2', file_status: 'error_indexing' }
      ]
    })
  )
  assert.notEqual(sourceFilesSignature(base), sourceFilesSignature({ sources: [base.sources[1]] }))
  assert.equal(sourceFilesSignature(null), '')
})

test('研究状态变化与切回文件页签时回读同库文件与统计，无历史来源可由管理者移除', () => {
  const detailSource = readFileSync(new URL('../../src/pages/KnowledgeBaseInfoView.vue', import.meta.url), 'utf8')
  const workspaceSource = readFileSync(new URL('../../src/modules/knowledge/ui/ResearchWorkspace.vue', import.meta.url), 'utf8')
  const sourcesSource = readFileSync(new URL('../../src/modules/knowledge/ui/ResearchSources.vue', import.meta.url), 'utf8')

  assert.match(detailSource, /<ResearchWorkspace\b[^>]*@synced="handleResearchSynced"/)
  assert.match(detailSource, /targetKbId !== store\.kbId[\s\S]*?store\.getKnowledgeBaseInfo\(undefined, true\)[\s\S]*?store\.loadDocumentFiles\(\{ isBackground: true \}\)/)
  assert.match(detailSource, /previousTab === 'research' && nextTab === 'filetable'[\s\S]*?handleResearchSynced\(kbId\.value\)/)
  assert.match(workspaceSource, /if \(filesChanged\) emit\('synced', props\.kbId\)/)
  assert.match(sourcesSource, /v-if="state\.can_manage && !s\.revision"[\s\S]*?emit\('submit', 'removeSource', \[s\.id\]\)/)
})
