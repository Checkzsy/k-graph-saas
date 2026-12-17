/** 真实三维坐标。Fibonacci 球面提供可复现的初值，邻接约束拉近关系节点。 */
export function buildScene(graph) {
  const points = new Map()
  const count = graph.nodes.length
  const types = new Map()
  const colors = ['#61deff', '#ad9aff', '#56ebc4', '#ffbd79', '#fc91bd', '#93b9ff', '#d8fa92']
  const nodes = graph.nodes.map((entry, index) => {
    const y = count > 1 ? 1 - 2 * (index + 0.5) / count : 0
    const r = count > 1 ? Math.sqrt(1 - y * y) : 0
    const angle = index * Math.PI * (3 - Math.sqrt(5))
    const type = entry.type || '实体'
    if (!types.has(type)) types.set(type, colors[types.size % colors.length])
    const point = {
      id: String(entry.id), name: entry.name || String(entry.id), type, degree: 0,
      color: types.get(type), x: Math.cos(angle) * r, y, z: Math.sin(angle) * r, links: []
    }
    points.set(point.id, point)
    return point
  })
  const edges = []
  for (const rel of graph.edges) {
    const a = points.get(String(rel.source_id))
    const b = points.get(String(rel.target_id))
    if (!a || !b || a === b) continue
    a.degree++
    b.degree++
    a.links.push({ other: b, label: rel.type, forward: true })
    b.links.push({ other: a, label: rel.type, forward: false })
    edges.push({ id: rel.id, a, b })
  }
  // 每轮只访问实际关系，不为 500 个节点构造 N² 距离矩阵。
  for (let i = 0; i < 9; i++) {
    for (const { a, b } of edges) {
      for (const dim of ['x', 'y', 'z']) {
        const delta = (b[dim] - a[dim]) * 0.044
        a[dim] += delta / Math.sqrt(a.degree)
        b[dim] -= delta / Math.sqrt(b.degree)
      }
    }
  }
  return { nodes, edges, types, points }
}

/** 绕 Y、X 轴旋转，用视距做透视除法。缩放不改变原始拓扑。 */
export function project(point, yaw, pitch, scale, width, height) {
  const x = point.x * Math.cos(yaw) - point.z * Math.sin(yaw)
  const z = point.x * Math.sin(yaw) + point.z * Math.cos(yaw)
  const y = point.y * Math.cos(pitch) - z * Math.sin(pitch)
  const depth = point.y * Math.sin(pitch) + z * Math.cos(pitch)
  const zoom = 3 / (3 - depth)
  const size = Math.min(width * 0.45, height * 0.51) * scale * zoom
  return {
    x: width / 2 + x * size, y: height / 2 + y * size, z: depth,
    radius: Math.min(15, (4.2 + Math.sqrt(point.degree) * 1.5) * zoom * Math.sqrt(scale))
  }
}
