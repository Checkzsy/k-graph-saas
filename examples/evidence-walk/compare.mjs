// Node.js 22+; no npm install, model credentials or running services required.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { shortestPath, pathReferences } from '../../frontend/src/modules/knowledge/model/graphPath.js'

export function loadRows() {
  const dir = new URL('./sources/', import.meta.url)
  return readdirSync(dir).filter(f => f.endsWith('.md')).sort().flatMap(file =>
    readFileSync(new URL(file, dir), 'utf8').split(/\r?\n/).flatMap((text, i) =>
      text && !text.startsWith('#') ? [{ id: file + '#L' + (i + 1), text }] : []))
}

export const questions = [
  { text: '谁负责潮汐索引？', start: '潮汐索引', role: 'owner' },
  { text: '潮汐索引中断，可能影响哪些客户？', start: '潮汐索引', role: 'customer' },
  { text: '北湾库存中断，可能影响哪些客户？', start: '北湾库存', role: 'customer' },
]

// Sparse vector retrieval: character bigram TF-IDF + cosine. No external vocabulary.
export function rank(rows, query) {
  function tf(text) {
    const counts = new Map()
    for (const run of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
      for (let i = 0; i < Math.max(1, run.length - 1); i++) {
        const term = run.slice(i, i + 2)
        counts.set(term, (counts.get(term) ?? 0) + 1)
      }
    }
    return counts
  }
  const docs = rows.map(r => tf(r.text)), df = new Map()
  for (const doc of docs) for (const t of doc.keys()) df.set(t, (df.get(t) ?? 0) + 1)
  const vec = counts => new Map([...counts].map(([t, n]) =>
    [t, n * (1 + Math.log((1 + rows.length) / (1 + (df.get(t) ?? 0))))]))
  const norm = v => Math.sqrt([...v.values()].reduce((a, n) => a + n * n, 0))
  const q = vec(tf(query)), qn = norm(q)
  return rows.map((row, i) => {
    const v = vec(docs[i]), denom = norm(v) * qn
    const dot = [...v].reduce((a, [t, w]) => a + w * (q.get(t) ?? 0), 0)
    return { row, score: denom ? dot / denom : 0 }
  }).sort((a, b) => b.score - a.score || a.row.id.localeCompare(b.row.id))
}

// These three explicit sentence forms replace LLM extraction in the offline fixture.
// A casual co-mention does not become an edge.
const forms = [
  ['owner', /^「([^」]+)」由「([^」]+)」负责。$/u],
  ['feeds', /^「([^」]+)」为「([^」]+)」提供数据。$/u],
  ['customer', /^「([^」]+)」交付给「([^」]+)」。$/u],
]
export function answer(rows, { start, role }) {
  const edges = [], terminals = new Set(), ids = new Set()
  for (const r of rows) for (const [type, pattern] of forms) {
    if (type !== role && !(role === 'customer' && type === 'feeds')) continue
    const m = pattern.exec(r.text)
    if (!m) continue
    const [, a, b] = m
    ids.add(a); ids.add(b)
    edges.push({ id: r.id, source_id: a, target_id: b, type,
      properties: { triple_id: 'fact:' + r.id, chunk_id: r.id } })
    if (type === role) terminals.add(b)
  }
  const nodes = [...ids].map(id => ({ id, properties: { entity_id: id } }))
  // Walk only feed edges first; the requested relation must be the final step.
  const results = []
  for (const name of terminals) {
    const incoming = edges.filter(e => e.type === role && e.target_id === name)
    const candidates = incoming.flatMap(edge => {
      const prefix = start === edge.source_id ? [] : shortestPath(nodes,
        edges.filter(e => e.type === 'feeds'), start, edge.source_id, false)
      if (start !== edge.source_id && !prefix.length) return []
      const steps = [...prefix, { edge, reverse: false }]
      const refs = pathReferences(steps)
      return refs ? [{ name, citations: refs.map(r => r.chunk_id) }] : []
    })
    if (candidates.length) results.push(candidates.sort((a,b) => a.citations.length - b.citations.length)[0])
  }
  return results
}
export function compare(rows, k = 3) {
  return questions.map(q => {
    const hits = rank(rows, q.text).slice(0, k).map(hit => hit.row)
    return { question: q.text, hits: hits.map(r => r.id), flat: answer(hits, q), graph: answer(rows, q) }
  })
}
const cite = id => '[' + id + '](sources/' + id.replace('#L', '?plain=1#L') + ')'
const cell = answers => answers.length ? answers.map(a => a.name + '：' + a.citations.map(cite).join(' → ')).join('；') : '不知道（缺少完整证据链）'
export function render(rows, k = 3) {
  return ['# 检索对照实测', '', '文本基线每题取前 ' + k + ' 行；图谱在同一批原文的有向边中查找。链接指向虚构资料的原始行。', '',
    '| 问题 | 文本检索 + 同一答题器 | 图谱检索 + 同一答题器 |', '|---|---|---|',
    ...compare(rows, k).map(r => '| ' + r.question + ' | ' + cell(r.flat) + ' | ' + cell(r.graph) + ' |'), '',
    '## 文本基线实际取回的行', '', ...compare(rows, k).map(r => '- ' + r.question + '　' + r.hits.map(cite).join('、')), ''].join('\n')
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [opt, value, ...extra] = process.argv.slice(2)
  if (extra.length || (opt !== undefined && (opt !== '--top-k' || !/^[1-9]\d*$/.test(value ?? '')))) {
    console.error('用法：node ' + fileURLToPath(import.meta.url) + ' [--top-k 正整数]'); process.exit(2)
  }
  console.log(render(loadRows(), Number(value ?? 3)).trimEnd())
}
