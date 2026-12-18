/** 保留基线消失项供对照，不把它们混入实时寻路。 */
export function evolutionView(data) {
  const next = data.target_graph
  const prev = data.baseline_graph
  const diff = { emerged: 0, retired: 0, changed: 0, invalid: 0, added: 0 }
  if (!prev) return { graph: next, diff }
  const nodes = new Map(next.nodes.map(n => [n.id, n]))
  const old = new Set(prev.nodes.map(n => n.id))
  for (const n of next.nodes) {
    if (!old.has(n.id)) {
      nodes.set(n.id, { ...n, change: 'added' })
      diff.emerged++
    }
  }
  for (const n of prev.nodes) {
    if (!nodes.has(n.id)) {
      nodes.set(n.id, { ...n, change: 'removed' })
      diff.retired++
    }
  }
  const key = e => JSON.stringify([e.source_id, e.type, e.target_id])
  const active = new Set(next.edges.map(key))
  const previous = new Set(prev.edges.map(key))
  const retired = prev.edges.filter(e => !active.has(key(e)))
  const replaced = new Set(retired.map(e => JSON.stringify([e.source_id, e.target_id])))
  const drifted = new Set(retired.map(e => JSON.stringify([e.source_id, e.type])))
  const edges = next.edges.map(e => {
    if (previous.has(key(e))) return e
    const changed = replaced.has(JSON.stringify([e.source_id, e.target_id])) || drifted.has(JSON.stringify([e.source_id, e.type]))
    if (changed) diff.changed++
    else diff.added++
    return { ...e, change: changed ? 'changed' : 'added' }
  })
  diff.invalid = retired.length
  for (const e of retired) edges.push({ ...e, id: 'history:' + e.id, change: 'removed' })
  return { graph: { nodes: [...nodes.values()], edges, limited: next.limited || prev.limited }, diff }
}

// G6 按周长分配每个位置；最大圆点直径为 72，额外留出标签和点击间隙。
export const groupedGraphLayout = { type: 'circular', nodeSize: 72, nodeSpacing: 76 }

/** 只在用户明确开启聚合时才把类型收拢为可展开的分组。 */
export function groupEntities(graph, expanded) {
  const groups = new Map()
  for (const node of graph.nodes) {
    const type = node.type || node.normalized?.type || node.properties?.label || '实体'
    if (!groups.has(type)) groups.set(type, [])
    groups.get(type).push(node)
  }
  const endpoints = new Map()
  const nodes = []
  for (const [type, members] of groups) {
    if (members.length === 1 || expanded.includes(type)) {
      for (const node of members) { nodes.push(members.length > 1 ? { ...node, expanded: true } : node); endpoints.set(String(node.id), node.id) }
    } else {
      const id = 'cluster:' + type
      nodes.push({ id, type, name: type + ' · ' + members.length, cluster: type, size: members.length })
      for (const item of members) endpoints.set(String(item.id), id)
    }
  }
  const edges = new Map()
  for (const edge of graph.edges) {
    const source = endpoints.get(String(edge.source_id))
    const target = endpoints.get(String(edge.target_id))
    if (source == null || target == null) continue
    if (source === edge.source_id && target === edge.target_id) {
      edges.set(edge.id, edge)
      continue
    }
    if (source === target) continue
    const key = 'group:' + JSON.stringify([source, target])
    const count = (edges.get(key)?.count || 0) + 1
    edges.set(key, { id: key, type: count + ' 条关系', source_id: source, target_id: target, count })
  }
  return { nodes, edges: [...edges.values()] }
}
