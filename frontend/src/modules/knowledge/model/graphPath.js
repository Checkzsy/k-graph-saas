/** 可视化节点用 Neo4j id，查证据只用领域 ID。MENTIONS 不是实体间关系。 */
export function evidenceTarget(record, mentionEntityId) {
  const { entity_id, triple_id, chunk_id } = record?.properties || {}
  if (triple_id && chunk_id) return { kind: 'triple', record_id: triple_id, chunk_id }
  if (record?.target_id != null || record?.source_id != null) {
    // MENTIONS 表示某个分块提到了特定实体。重新抽取后，分块存在不代表这条提及仍存在。
    if (record.type !== 'MENTIONS' || !mentionEntityId || !chunk_id) return null
    return { kind: 'entity', record_id: mentionEntityId, chunk_id }
  }
  if (entity_id) return { kind: 'entity', record_id: entity_id }
  if (chunk_id && !triple_id) return { kind: 'chunk', record_id: chunk_id }
  return null
}

/** 仅已加载的实体可作为端点。文件块共同提及两个实体不构成业务边。 */
export function graphEntities(nodes) {
  return nodes.filter((n) => n.id != null && n.properties?.entity_id)
}

/** 在当前可见子图中按跳数做 BFS；反向行进不翻转原三元组。 */
export function shortestPath(nodes, edges, start, end, allowReverse) {
  const adjacent = new Map(graphEntities(nodes).map(n => [String(n.id), []]))
  if (start == null || end == null) return []
  start = String(start)
  end = String(end)
  if (!adjacent.has(start) || !adjacent.has(end) || start === end) return []
  for (const edge of edges) {
    const a = String(edge.source_id)
    const b = String(edge.target_id)
    if (!adjacent.has(a) || !adjacent.has(b) || a === b || edge.id == null) continue
    adjacent.get(a).push({ from: a, to: b, edge, reverse: false })
    if (allowReverse) adjacent.get(b).push({ from: b, to: a, edge, reverse: true })
  }
  const previous = new Map([[start, null]])
  const pending = [start]
  for (let i = 0; i < pending.length; i++) {
    for (const step of adjacent.get(pending[i])) {
      if (previous.has(step.to)) continue
      previous.set(step.to, step)
      if (step.to === end) {
        const path = []
        for (let at = end; at !== start; at = previous.get(at).from) path.push(previous.get(at))
        return path.reverse()
      }
      pending.push(step.to)
    }
  }
  return []
}

/** 不向服务端传入客户端拼接的名称、正文或文件路径。 */
export function pathReferences(path) {
  if (!path.length || path.length > 8) return null
  const steps = []
  for (const { edge, reverse } of path) {
    const { triple_id, chunk_id } = edge.properties || {}
    if (!triple_id || !chunk_id) return null
    steps.push({ triple_id, chunk_id, reverse })
  }
  return steps
}

/** 模型结果必须对应本次请求的每条边，不能跨步或跨来源复用。 */
export function matchesExplanation(steps, answer) {
  if (!steps?.length || typeof answer?.summary !== 'string' || !answer.summary.trim()) return false
  if (!Array.isArray(answer.steps) || answer.steps.length !== steps.length) return false
  return steps.every((step, i) => {
    const item = answer.steps[i]
    return item?.index === i + 1 && item.triple_id === step.triple_id && item.chunk_id === step.chunk_id &&
      Number.isInteger(item.generation) && item.generation > 0 && typeof item.text === 'string' && item.text.trim()
  })
}
