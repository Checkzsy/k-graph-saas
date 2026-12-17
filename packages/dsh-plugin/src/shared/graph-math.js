/**
 * Pure graph algorithms shared by Host tools and Client 2D/3D UI:
 * - Subgraph normalization across /api/graph/subgraph & /api/knowledge/research/{kb}/frames
 * - Shortest path search (1..8 hops, directed or reverse-traversable without mutating edges)
 * - Deterministic 2D force-relaxed radial layout & 3D Fibonacci-sphere projection
 * - Historical frame diff (added/removed entities & relations)
 */

export const MAX_PATH_HOPS = 8;

/**
 * Normalize heterogeneous graph payloads into `{ nodes, edges }`.
 * Handles both Neo4j subgraph payloads (`nodes`/`edges`) and research frame payloads.
 */
export function normalizeGraphPayload(payload) {
  const root = payload?.data && (Array.isArray(payload.data.nodes) || Array.isArray(payload.data.edges))
    ? payload.data
    : payload?.graph && (Array.isArray(payload.graph.nodes) || Array.isArray(payload.graph.edges))
      ? payload.graph
      : payload || {};

  const rawNodes = Array.isArray(root.nodes) ? root.nodes : [];
  const rawEdges = Array.isArray(root.edges) ? root.edges : (Array.isArray(root.relationships) ? root.relationships : []);

  const nodeMap = new Map();
  for (const item of rawNodes) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id ?? item.node_id ?? item.name ?? '').trim();
    if (!id) continue;
    const name = String(item.name ?? item.label ?? item.title ?? id);
    const labels = Array.isArray(item.labels)
      ? item.labels.map(String)
      : item.entity_type
        ? [String(item.entity_type)]
        : item.type
          ? [String(item.type)]
          : [];
    const props = item.properties && typeof item.properties === 'object' ? item.properties : {};
    const primaryLabel = String(item.type || props.label || labels[0] || item.group || 'Entity');
    const entityId = String(props.entity_id ?? item.entity_id ?? '').trim();
    const chunkId = String(props.chunk_id ?? props.source_chunk_id ?? item.chunk_id ?? '').trim();
    const fileIds = Array.isArray(item.file_ids)
      ? item.file_ids.map(String)
      : props.file_id
        ? [String(props.file_id)]
        : [];
    nodeMap.set(id, {
      id,
      name,
      labels,
      type: primaryLabel,
      entityId: entityId || id,
      chunkId,
      recordKind: primaryLabel === 'Chunk' ? 'chunk' : 'entity',
      recordId: primaryLabel === 'Chunk' ? (chunkId || id) : (entityId || id),
      description: String(item.description ?? props.description ?? props.content_preview ?? item.summary ?? ''),
      file_ids: fileIds,
      properties: props,
      raw: item,
    });
  }

  const edges = [];
  const seenEdge = new Set();
  for (let i = 0; i < rawEdges.length; i += 1) {
    const item = rawEdges[i];
    if (!item || typeof item !== 'object') continue;
    const props = item.properties && typeof item.properties === 'object' ? item.properties : {};
    const source = String(item.source ?? item.source_id ?? item.from ?? item.start ?? '').trim();
    const target = String(item.target ?? item.target_id ?? item.to ?? item.end ?? '').trim();
    if (!source || !target) continue;
    if (!nodeMap.has(source)) {
      nodeMap.set(source, { id: source, name: source, labels: ['Entity'], type: 'Entity', entityId: source, chunkId: '', recordKind: 'entity', recordId: source, description: '', file_ids: [], properties: {}, raw: { id: source } });
    }
    if (!nodeMap.has(target)) {
      nodeMap.set(target, { id: target, name: target, labels: ['Entity'], type: 'Entity', entityId: target, chunkId: '', recordKind: 'entity', recordId: target, description: '', file_ids: [], properties: {}, raw: { id: target } });
    }
    const label = String(props.type ?? item.type ?? item.label ?? item.relation ?? item.r ?? 'RELATED_TO');
    const tripleId = String(props.triple_id ?? item.triple_id ?? '').trim();
    const chunkId = String(props.chunk_id ?? item.chunk_id ?? '').trim();
    const id = String(item.id ?? item.edge_id ?? tripleId ?? `${source}::${label}::${target}::${i}`);
    if (seenEdge.has(id)) continue;
    seenEdge.add(id);
    const fileIds = Array.isArray(item.file_ids)
      ? item.file_ids.map(String)
      : props.file_id
        ? [String(props.file_id)]
        : [];
    edges.push({
      id,
      source,
      target,
      label,
      tripleId,
      chunkId,
      recordKind: 'triple',
      recordId: tripleId || id,
      description: String(item.description ?? props.description ?? item.summary ?? ''),
      file_ids: fileIds,
      properties: props,
      raw: item,
    });
  }

  return {
    nodes: Array.from(nodeMap.values()),
    edges,
  };
}

/**
 * Shortest path between `startId` and `targetId` within loaded subgraph.
 * When `allowReverse` is true, edges can be traversed against their arrow direction
 * while preserving original `{ source, target }` and marking `reversed: true`.
 */
export function findShortestPath(graph, startId, targetId, options = {}) {
  const maxHops = Math.max(1, Math.min(MAX_PATH_HOPS, Number(options.maxHops) || MAX_PATH_HOPS));
  const allowReverse = options.allowReverse !== false;
  const fileId = options.fileId ? String(options.fileId) : null;

  const start = String(startId || '').trim();
  const target = String(targetId || '').trim();
  if (!start || !target || start === target) {
    return null;
  }

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  if (!nodeById.has(start) || !nodeById.has(target)) {
    return null;
  }

  const adjacency = new Map();
  for (const edge of graph.edges) {
    if (fileId && edge.file_ids.length > 0 && !edge.file_ids.includes(fileId)) {
      continue;
    }
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, []);
    adjacency.get(edge.source).push({ next: edge.target, edge, reversed: false });
    if (allowReverse) {
      if (!adjacency.has(edge.target)) adjacency.set(edge.target, []);
      adjacency.get(edge.target).push({ next: edge.source, edge, reversed: true });
    }
  }

  const queue = [{ nodeId: start, steps: [] }];
  const visited = new Set([start]);

  while (queue.length > 0) {
    const current = queue.shift();
    if (current.steps.length >= maxHops) continue;
    const neighbors = adjacency.get(current.nodeId) || [];
    for (const hop of neighbors) {
      if (visited.has(hop.next)) continue;
      const nextSteps = [
        ...current.steps,
        {
          from: current.nodeId,
          to: hop.next,
          edge: hop.edge,
          reversed: hop.reversed,
        },
      ];
      if (hop.next === target) {
        const nodeIds = [start, ...nextSteps.map((s) => s.to)];
        return {
          start: nodeById.get(start),
          target: nodeById.get(target),
          hops: nextSteps.length,
          nodeIds,
          edgeIds: nextSteps.map((s) => s.edge.id),
          steps: nextSteps.map((s, idx) => ({
            index: idx + 1,
            fromId: s.from,
            fromName: nodeById.get(s.from)?.name ?? s.from,
            toId: s.to,
            toName: nodeById.get(s.to)?.name ?? s.to,
            edgeId: s.edge.id,
            tripleId: s.edge.tripleId || '',
            chunkId: s.edge.chunkId || '',
            relation: s.edge.label,
            sourceId: s.edge.source,
            targetId: s.edge.target,
            reversed: s.reversed,
          })),
        };
      }
      visited.add(hop.next);
      queue.push({ nodeId: hop.next, steps: nextSteps });
    }
  }

  return null;
}

/**
 * Convert a `findShortestPath` result to the strict `GraphPath` schema expected by
 * `POST /api/graph/explain` and `POST /api/graph/path-report`:
 * `{ steps: [{ triple_id, chunk_id, reverse }], file_id?: string | null }`.
 * Returns null if any step lacks `tripleId` or `chunkId`.
 */
export function toGraphPathRequest(pathResult, fileId = null) {
  if (!pathResult || !Array.isArray(pathResult.steps) || pathResult.steps.length === 0) {
    return null;
  }
  const steps = [];
  for (const s of pathResult.steps) {
    if (!s.tripleId || !s.chunkId) {
      return null;
    }
    steps.push({
      triple_id: s.tripleId,
      chunk_id: s.chunkId,
      reverse: Boolean(s.reversed),
    });
  }
  return {
    steps,
    file_id: fileId || null,
  };
}

/**
 * Deterministic 2D layout: degree-weighted radial initialization + lightweight force relaxation.
 */
export function computeLayout2D(nodes, edges, width = 920, height = 560) {
  const count = nodes.length;
  if (count === 0) return new Map();

  const degree = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) || 0) + 1);
    degree.set(e.target, (degree.get(e.target) || 0) + 1);
  }

  const ordered = [...nodes].sort((a, b) => (degree.get(b.id) || 0) - (degree.get(a.id) || 0) || a.id.localeCompare(b.id));
  const cx = width / 2;
  const cy = height / 2;
  const maxR = Math.min(width, height) * 0.41;

  const pos = new Map();
  ordered.forEach((node, idx) => {
    if (count === 1) {
      pos.set(node.id, { x: cx, y: cy, vx: 0, vy: 0 });
      return;
    }
    const ring = idx === 0 && count > 5 ? 0 : Math.sqrt((idx + 0.5) / count);
    const angle = idx * 2.399963229728653; // golden angle
    pos.set(node.id, {
      x: cx + Math.cos(angle) * maxR * ring,
      y: cy + Math.sin(angle) * maxR * ring,
      vx: 0,
      vy: 0,
    });
  });

  const iterations = Math.min(70, Math.max(25, Math.floor(2400 / Math.max(10, count))));
  const repulsion = Math.max(1800, Math.min(9000, (width * height) / Math.max(12, count * 1.4)));
  const springLen = Math.max(75, Math.min(155, Math.sqrt((width * height) / Math.max(4, count)) * 0.72));

  for (let step = 0; step < iterations; step += 1) {
    for (let i = 0; i < ordered.length; i += 1) {
      const a = pos.get(ordered[i].id);
      for (let j = i + 1; j < ordered.length; j += 1) {
        const b = pos.get(ordered[j].id);
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        const d2 = dx * dx + dy * dy + 0.01;
        const dist = Math.sqrt(d2);
        const f = repulsion / d2;
        dx /= dist;
        dy /= dist;
        a.vx += dx * f;
        a.vy += dy * f;
        b.vx -= dx * f;
        b.vy -= dy * f;
      }
    }
    for (const e of edges) {
      const a = pos.get(e.source);
      const b = pos.get(e.target);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const pull = (dist - springLen) * 0.04;
      const fx = (dx / dist) * pull;
      const fy = (dy / dist) * pull;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }
    for (const node of ordered) {
      const p = pos.get(node.id);
      p.vx += (cx - p.x) * 0.012;
      p.vy += (cy - p.y) * 0.012;
      p.vx *= 0.72;
      p.vy *= 0.72;
      p.x = Math.max(54, Math.min(width - 54, p.x + Math.max(-18, Math.min(18, p.vx))));
      p.y = Math.max(44, Math.min(height - 44, p.y + Math.max(-18, Math.min(18, p.vy))));
    }
  }

  return new Map(Array.from(pos.entries()).map(([id, p]) => [id, { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }]));
}

/**
 * Deterministic 3D Fibonacci-sphere layout with degree-based radial layering.
 */
export function computeLayout3D(nodes, edges, radius = 210) {
  const count = nodes.length;
  const out = new Map();
  if (count === 0) return out;

  const degree = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) || 0) + 1);
    degree.set(e.target, (degree.get(e.target) || 0) + 1);
  }
  const maxDeg = Math.max(1, ...degree.values());
  const ordered = [...nodes].sort((a, b) => a.id.localeCompare(b.id));
  const golden = Math.PI * (3 - Math.sqrt(5));

  ordered.forEach((node, i) => {
    const y = count === 1 ? 0 : 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    const degRatio = (degree.get(node.id) || 0) / maxDeg;
    // Higher-degree hub nodes sit closer to center
    const shell = radius * (1.0 - degRatio * 0.38);
    out.set(node.id, {
      x: Math.cos(theta) * r * shell,
      y: y * shell,
      z: Math.sin(theta) * r * shell,
    });
  });

  return out;
}

/**
 * Rotate & project a 3D point `(x, y, z)` onto 2D viewport coordinates.
 */
export function project3D(point, yaw, pitch, width, height, zoom = 1) {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const x1 = point.x * cosY - point.z * sinY;
  const z1 = point.x * sinY + point.z * cosY;
  const y2 = point.y * cosP - z1 * sinP;
  const z2 = point.y * sinP + z1 * cosP;

  const fov = 560 * zoom;
  const depth = Math.max(120, 620 + z2);
  const scale = fov / depth;

  return {
    x: width / 2 + x1 * scale,
    y: height / 2 + y2 * scale,
    z: z2,
    scale,
  };
}

/**
 * Compare a current graph against a historical baseline frame.
 */
export function diffGraphFrames(currentGraph, baselineGraph) {
  const baseNodeIds = new Set((baselineGraph?.nodes || []).map((n) => n.id));
  const currNodeIds = new Set((currentGraph?.nodes || []).map((n) => n.id));
  const edgeKey = (e) => `${e.source}::${e.label}::${e.target}`;
  const baseEdgeKeys = new Set((baselineGraph?.edges || []).map(edgeKey));
  const currEdgeKeys = new Set((currentGraph?.edges || []).map(edgeKey));

  const addedNodes = (currentGraph?.nodes || []).filter((n) => !baseNodeIds.has(n.id));
  const removedNodes = (baselineGraph?.nodes || []).filter((n) => !currNodeIds.has(n.id));
  const addedEdges = (currentGraph?.edges || []).filter((e) => !baseEdgeKeys.has(edgeKey(e)));
  const removedEdges = (baselineGraph?.edges || []).filter((e) => !currEdgeKeys.has(edgeKey(e)));

  return {
    addedNodeIds: new Set(addedNodes.map((n) => n.id)),
    removedNodeIds: new Set(removedNodes.map((n) => n.id)),
    addedEdgeKeys: new Set(addedEdges.map(edgeKey)),
    removedEdgeKeys: new Set(removedEdges.map(edgeKey)),
    addedNodes,
    removedNodes,
    addedEdges,
    removedEdges,
  };
}
