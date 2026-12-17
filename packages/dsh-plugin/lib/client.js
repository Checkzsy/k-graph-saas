// Built from packages/dsh-plugin/src/client/index.jsx — DeepSeek Harness (dsh) client bundle.
window.__ModuleLoader__.load({
  id: "@k-graph-saas/dsh-plugin",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.jsx
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var import_react8 = __toESM(require("react"), 1);

// src/client/components/KGraphWorkbench.jsx
var import_react7 = __toESM(require("react"), 1);

// src/shared/graph-math.js
var MAX_PATH_HOPS = 8;
function normalizeGraphPayload(payload) {
  const root = payload?.data && (Array.isArray(payload.data.nodes) || Array.isArray(payload.data.edges)) ? payload.data : payload?.graph && (Array.isArray(payload.graph.nodes) || Array.isArray(payload.graph.edges)) ? payload.graph : payload || {};
  const rawNodes = Array.isArray(root.nodes) ? root.nodes : [];
  const rawEdges = Array.isArray(root.edges) ? root.edges : Array.isArray(root.relationships) ? root.relationships : [];
  const nodeMap = /* @__PURE__ */ new Map();
  for (const item of rawNodes) {
    if (!item || typeof item !== "object") continue;
    const id = String(item.id ?? item.node_id ?? item.name ?? "").trim();
    if (!id) continue;
    const name = String(item.name ?? item.label ?? item.title ?? id);
    const labels = Array.isArray(item.labels) ? item.labels.map(String) : item.entity_type ? [String(item.entity_type)] : item.type ? [String(item.type)] : [];
    const props = item.properties && typeof item.properties === "object" ? item.properties : {};
    const primaryLabel = String(item.type || props.label || labels[0] || item.group || "Entity");
    const entityId = String(props.entity_id ?? item.entity_id ?? "").trim();
    const chunkId = String(props.chunk_id ?? props.source_chunk_id ?? item.chunk_id ?? "").trim();
    const fileIds = Array.isArray(item.file_ids) ? item.file_ids.map(String) : props.file_id ? [String(props.file_id)] : [];
    nodeMap.set(id, {
      id,
      name,
      labels,
      type: primaryLabel,
      entityId: entityId || id,
      chunkId,
      recordKind: primaryLabel === "Chunk" ? "chunk" : "entity",
      recordId: primaryLabel === "Chunk" ? chunkId || id : entityId || id,
      description: String(item.description ?? props.description ?? props.content_preview ?? item.summary ?? ""),
      file_ids: fileIds,
      properties: props,
      raw: item
    });
  }
  const edges = [];
  const seenEdge = /* @__PURE__ */ new Set();
  for (let i = 0; i < rawEdges.length; i += 1) {
    const item = rawEdges[i];
    if (!item || typeof item !== "object") continue;
    const props = item.properties && typeof item.properties === "object" ? item.properties : {};
    const source = String(item.source ?? item.source_id ?? item.from ?? item.start ?? "").trim();
    const target = String(item.target ?? item.target_id ?? item.to ?? item.end ?? "").trim();
    if (!source || !target) continue;
    if (!nodeMap.has(source)) {
      nodeMap.set(source, { id: source, name: source, labels: ["Entity"], type: "Entity", entityId: source, chunkId: "", recordKind: "entity", recordId: source, description: "", file_ids: [], properties: {}, raw: { id: source } });
    }
    if (!nodeMap.has(target)) {
      nodeMap.set(target, { id: target, name: target, labels: ["Entity"], type: "Entity", entityId: target, chunkId: "", recordKind: "entity", recordId: target, description: "", file_ids: [], properties: {}, raw: { id: target } });
    }
    const label = String(props.type ?? item.type ?? item.label ?? item.relation ?? item.r ?? "RELATED_TO");
    const tripleId = String(props.triple_id ?? item.triple_id ?? "").trim();
    const chunkId = String(props.chunk_id ?? item.chunk_id ?? "").trim();
    const id = String(item.id ?? item.edge_id ?? tripleId ?? `${source}::${label}::${target}::${i}`);
    if (seenEdge.has(id)) continue;
    seenEdge.add(id);
    const fileIds = Array.isArray(item.file_ids) ? item.file_ids.map(String) : props.file_id ? [String(props.file_id)] : [];
    edges.push({
      id,
      source,
      target,
      label,
      tripleId,
      chunkId,
      recordKind: "triple",
      recordId: tripleId || id,
      description: String(item.description ?? props.description ?? item.summary ?? ""),
      file_ids: fileIds,
      properties: props,
      raw: item
    });
  }
  return {
    nodes: Array.from(nodeMap.values()),
    edges
  };
}
function findShortestPath(graph, startId, targetId, options = {}) {
  const maxHops = Math.max(1, Math.min(MAX_PATH_HOPS, Number(options.maxHops) || MAX_PATH_HOPS));
  const allowReverse = options.allowReverse !== false;
  const fileId = options.fileId ? String(options.fileId) : null;
  const start = String(startId || "").trim();
  const target = String(targetId || "").trim();
  if (!start || !target || start === target) {
    return null;
  }
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  if (!nodeById.has(start) || !nodeById.has(target)) {
    return null;
  }
  const adjacency = /* @__PURE__ */ new Map();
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
  const visited = /* @__PURE__ */ new Set([start]);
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
          reversed: hop.reversed
        }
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
            tripleId: s.edge.tripleId || "",
            chunkId: s.edge.chunkId || "",
            relation: s.edge.label,
            sourceId: s.edge.source,
            targetId: s.edge.target,
            reversed: s.reversed
          }))
        };
      }
      visited.add(hop.next);
      queue.push({ nodeId: hop.next, steps: nextSteps });
    }
  }
  return null;
}
function toGraphPathRequest(pathResult, fileId = null) {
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
      reverse: Boolean(s.reversed)
    });
  }
  return {
    steps,
    file_id: fileId || null
  };
}
function computeLayout2D(nodes, edges, width = 920, height = 560) {
  const count = nodes.length;
  if (count === 0) return /* @__PURE__ */ new Map();
  const degree = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) || 0) + 1);
    degree.set(e.target, (degree.get(e.target) || 0) + 1);
  }
  const ordered = [...nodes].sort((a, b) => (degree.get(b.id) || 0) - (degree.get(a.id) || 0) || a.id.localeCompare(b.id));
  const cx = width / 2;
  const cy = height / 2;
  const maxR = Math.min(width, height) * 0.41;
  const pos = /* @__PURE__ */ new Map();
  ordered.forEach((node, idx) => {
    if (count === 1) {
      pos.set(node.id, { x: cx, y: cy, vx: 0, vy: 0 });
      return;
    }
    const ring = idx === 0 && count > 5 ? 0 : Math.sqrt((idx + 0.5) / count);
    const angle = idx * 2.399963229728653;
    pos.set(node.id, {
      x: cx + Math.cos(angle) * maxR * ring,
      y: cy + Math.sin(angle) * maxR * ring,
      vx: 0,
      vy: 0
    });
  });
  const iterations = Math.min(70, Math.max(25, Math.floor(2400 / Math.max(10, count))));
  const repulsion = Math.max(1800, Math.min(9e3, width * height / Math.max(12, count * 1.4)));
  const springLen = Math.max(75, Math.min(155, Math.sqrt(width * height / Math.max(4, count)) * 0.72));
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
      const fx = dx / dist * pull;
      const fy = dy / dist * pull;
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
function computeLayout3D(nodes, edges, radius = 210) {
  const count = nodes.length;
  const out = /* @__PURE__ */ new Map();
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
    const y = count === 1 ? 0 : 1 - i / (count - 1) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    const degRatio = (degree.get(node.id) || 0) / maxDeg;
    const shell = radius * (1 - degRatio * 0.38);
    out.set(node.id, {
      x: Math.cos(theta) * r * shell,
      y: y * shell,
      z: Math.sin(theta) * r * shell
    });
  });
  return out;
}
function project3D(point, yaw, pitch, width, height, zoom = 1) {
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
    scale
  };
}
function diffGraphFrames(currentGraph, baselineGraph) {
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
    removedEdges
  };
}

// src/client/api.js
var PREFIX = "/api/kgraph";
async function requestJson(path, options = {}) {
  const url = `${PREFIX}${path}`;
  const headers = {
    accept: options.accept || "application/json",
    ...options.headers || {}
  };
  let body;
  if (options.body !== void 0) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  const response = await fetch(url, {
    method: options.method || "GET",
    credentials: "same-origin",
    headers,
    body
  });
  const text = await response.text();
  let data = text;
  const ct = response.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const message = typeof data === "object" && data !== null ? data.message || data.detail?.detail || data.detail || `HTTP ${response.status}` : text || `HTTP ${response.status}`;
    const err = new Error(String(message));
    err.status = response.status;
    err.payload = data;
    throw err;
  }
  return data;
}
var kgraphApi = {
  getConfig: () => requestJson("/_config"),
  updateConfig: (payload) => requestJson("/_config", { method: "POST", body: payload }),
  login: (payload) => requestJson("/_login", { method: "POST", body: payload }),
  checkHealth: () => requestJson("/_health"),
  listGraphs: () => requestJson("/graph/list"),
  listKbs: () => requestJson("/v1/knowledge/tools/list_kbs"),
  getSubgraph: ({ kb_id, node_label = "*", max_depth = 2, max_nodes = 120, exclude_chunk = true, file_id }) => {
    const params = new URLSearchParams({
      kb_id,
      node_label,
      max_depth: String(max_depth),
      max_nodes: String(max_nodes),
      exclude_chunk: String(exclude_chunk)
    });
    if (file_id) params.set("file_id", file_id);
    return requestJson(`/graph/subgraph?${params.toString()}`);
  },
  getGraphStats: (kb_id) => requestJson(`/graph/stats?kb_id=${encodeURIComponent(kb_id)}`),
  getGraphInsights: (kb_id) => requestJson(`/graph/insights?kb_id=${encodeURIComponent(kb_id)}`),
  dualRetrieve: (kb_id, payload) => requestJson(`/graph/dual-retrieve?kb_id=${encodeURIComponent(kb_id)}`, { method: "POST", body: payload }),
  getResearchEvolution: (kb_id, baseline_frame_id) => {
    const qs = baseline_frame_id ? `?baseline_frame_id=${encodeURIComponent(baseline_frame_id)}` : "";
    return requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/evolution${qs}`);
  },
  getEvidence: ({ kb_id, kind, record_id, limit = 8 }) => {
    const params = new URLSearchParams({ kb_id, kind, record_id, limit: String(limit) });
    return requestJson(`/graph/evidence?${params.toString()}`);
  },
  explainPath: (kb_id, payload) => requestJson(`/graph/explain?kb_id=${encodeURIComponent(kb_id)}`, { method: "POST", body: payload }),
  exportPathReport: (kb_id, payload) => requestJson(`/graph/path-report?kb_id=${encodeURIComponent(kb_id)}`, {
    method: "POST",
    body: payload,
    accept: "text/markdown"
  }),
  getResearchAlerts: () => requestJson("/knowledge/research/alerts"),
  getResearchWorkspace: (kb_id) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}`),
  createResearchTopic: (payload) => requestJson("/knowledge/research/topics", { method: "POST", body: payload }),
  submitResearchSearch: (kb_id, payload) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/search`, { method: "POST", body: payload }),
  subscribeSource: (kb_id, payload) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/sources`, { method: "POST", body: payload }),
  scheduleSource: (kb_id, source_id, interval_hours) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/sources/${encodeURIComponent(source_id)}`, {
    method: "PUT",
    body: { interval_hours }
  }),
  checkSourceNow: (kb_id, source_id) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/sources/${encodeURIComponent(source_id)}/check`, {
    method: "POST",
    body: {}
  }),
  removeSource: (kb_id, source_id) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/sources/${encodeURIComponent(source_id)}`, {
    method: "DELETE"
  }),
  getHistory: (kb_id, source_id) => {
    const qs = source_id ? `?source_id=${encodeURIComponent(source_id)}` : "";
    return requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/history${qs}`);
  },
  getRevision: (kb_id, revision_id) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/history/${encodeURIComponent(revision_id)}`),
  markRead: (kb_id, through) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/read?through=${encodeURIComponent(through)}`, {
    method: "POST"
  }),
  addMemory: (kb_id, text) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/memory`, { method: "POST", body: { text } }),
  deleteMemory: (kb_id, note_id, version) => requestJson(
    `/knowledge/research/${encodeURIComponent(kb_id)}/memory/${encodeURIComponent(note_id)}?version=${encodeURIComponent(version)}`,
    { method: "DELETE" }
  ),
  runResearchTeam: (kb_id, payload) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/team`, { method: "POST", body: payload }),
  getReport: (kb_id, run_id, fmt) => {
    const qs = fmt ? `?fmt=${encodeURIComponent(fmt)}` : "";
    return requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/reports/${encodeURIComponent(run_id)}${qs}`, {
      accept: fmt === "html" ? "text/html" : fmt === "md" ? "text/markdown" : "application/json"
    });
  },
  getCurrentFrame: (kb_id) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/frames`),
  captureFrame: (kb_id, title) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/frames`, { method: "POST", body: { title } }),
  getFrame: (kb_id, frame_id) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/frames/${encodeURIComponent(frame_id)}`)
};

// src/client/components/GraphCanvas2D.jsx
var import_react = __toESM(require("react"), 1);
var import_jsx_runtime = require("react/jsx-runtime");
var TYPE_PALETTE = ["#6366f1", "#06b6d4", "#8b5cf6", "#10b981", "#f59e0b", "#ec4899"];
function colorForType(type) {
  const text = String(type || "Entity");
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = hash * 31 + text.charCodeAt(i) >>> 0;
  }
  return TYPE_PALETTE[hash % TYPE_PALETTE.length];
}
function GraphCanvas2D({
  graph,
  selectedId,
  highlightedNodeIds = /* @__PURE__ */ new Set(),
  highlightedEdgeIds = /* @__PURE__ */ new Set(),
  activeStepEdgeId = null,
  onSelectNode,
  onSelectEdge
}) {
  const width = 920;
  const height = 560;
  const [zoom, setZoom] = (0, import_react.useState)(1);
  const [pan, setPan] = (0, import_react.useState)({ x: 0, y: 0 });
  const [dragging, setDragging] = (0, import_react.useState)(null);
  const positions = (0, import_react.useMemo)(
    () => computeLayout2D(graph.nodes, graph.edges, width, height),
    [graph.nodes, graph.edges]
  );
  const hasPathHighlight = highlightedNodeIds.size > 0;
  const handleMouseDown = (event) => {
    if (event.target.closest('[data-kg-interactive="true"]')) return;
    setDragging({ x: event.clientX - pan.x, y: event.clientY - pan.y });
  };
  const handleMouseMove = (event) => {
    if (!dragging) return;
    setPan({ x: event.clientX - dragging.x, y: event.clientY - dragging.y });
  };
  const handleMouseUp = () => setDragging(null);
  const handleWheel = (event) => {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 1.1 : 0.9;
    setZoom((z) => Math.max(0.35, Math.min(3.2, Number((z * delta).toFixed(2)))));
  };
  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      className: "kg-canvas-wrap",
      onMouseDown: handleMouseDown,
      onMouseMove: handleMouseMove,
      onMouseUp: handleMouseUp,
      onMouseLeave: handleMouseUp,
      onWheel: handleWheel,
      style: { cursor: dragging ? "grabbing" : "grab" },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "kg-canvas-stats", children: [
          "2D \u5B9E\u4F53\u56FE\u8C31 \xB7 ",
          graph.nodes.length,
          " \u8282\u70B9 \xB7 ",
          graph.edges.length,
          " \u5173\u7CFB \xB7 \u7F29\u653E ",
          Math.round(zoom * 100),
          "%"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { width: "100%", height: "100%", viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "xMidYMid meet", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("defs", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("marker", { id: "kg-arrow", viewBox: "0 0 10 10", refX: "21", refY: "5", markerWidth: "6", markerHeight: "6", orient: "auto-start-reverse", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M 0 1.5 L 8.5 5 L 0 8.5 z", fill: "rgba(148, 163, 184, 0.7)" }) }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("marker", { id: "kg-arrow-hi", viewBox: "0 0 10 10", refX: "21", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M 0 1.5 L 8.5 5 L 0 8.5 z", fill: "#22d3ee" }) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("g", { transform: `translate(${pan.x + width / 2 * (1 - zoom)}, ${pan.y + height / 2 * (1 - zoom)}) scale(${zoom})`, children: [
            graph.edges.map((edge) => {
              const a = positions.get(edge.source);
              const b = positions.get(edge.target);
              if (!a || !b) return null;
              const isHighlighted = highlightedEdgeIds.has(edge.id);
              const isActiveStep = activeStepEdgeId === edge.id;
              const isSelected = selectedId === edge.id;
              const opacity = hasPathHighlight ? isHighlighted ? 0.98 : 0.16 : 0.62;
              const stroke = isActiveStep ? "#f59e0b" : isHighlighted || isSelected ? "#22d3ee" : "rgba(148, 163, 184, 0.55)";
              const mx = (a.x + b.x) / 2;
              const my = (a.y + b.y) / 2;
              return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
                "g",
                {
                  "data-kg-interactive": "true",
                  onClick: () => onSelectEdge?.(edge),
                  style: { cursor: "pointer", opacity },
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                      "line",
                      {
                        x1: a.x,
                        y1: a.y,
                        x2: b.x,
                        y2: b.y,
                        stroke,
                        strokeWidth: isActiveStep ? 3.5 : isHighlighted || isSelected ? 2.4 : 1.25,
                        markerEnd: isHighlighted || isSelected ? "url(#kg-arrow-hi)" : "url(#kg-arrow)"
                      }
                    ),
                    (isHighlighted || isSelected || graph.edges.length <= 45) && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                      "text",
                      {
                        x: mx,
                        y: my - 4,
                        textAnchor: "middle",
                        fontSize: "10",
                        fill: isActiveStep ? "#fbbf24" : isHighlighted ? "#67e8f9" : "#94a3b8",
                        children: edge.label.length > 18 ? `${edge.label.slice(0, 18)}\u2026` : edge.label
                      }
                    )
                  ]
                },
                edge.id
              );
            }),
            graph.nodes.map((node) => {
              const p = positions.get(node.id);
              if (!p) return null;
              const isSelected = selectedId === node.id;
              const isHighlighted = highlightedNodeIds.has(node.id);
              const opacity = hasPathHighlight ? isHighlighted ? 1 : 0.25 : 1;
              const fill = colorForType(node.type);
              const r = isSelected || isHighlighted ? 13 : 10;
              return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
                "g",
                {
                  "data-kg-interactive": "true",
                  transform: `translate(${p.x}, ${p.y})`,
                  onClick: () => onSelectNode?.(node),
                  style: { cursor: "pointer", opacity },
                  children: [
                    (isSelected || isHighlighted) && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { r: r + 6, fill: "none", stroke: "#22d3ee", strokeWidth: "2", strokeDasharray: "3 2" }),
                    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { r, fill, stroke: "#ffffff", strokeWidth: isSelected ? 2.4 : 1.2 }),
                    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                      "text",
                      {
                        y: r + 14,
                        textAnchor: "middle",
                        fontSize: "11",
                        fontWeight: isSelected || isHighlighted ? "600" : "400",
                        fill: "#e2e8f0",
                        children: node.name.length > 16 ? `${node.name.slice(0, 16)}\u2026` : node.name
                      }
                    )
                  ]
                },
                node.id
              );
            })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "kg-canvas-toolbar", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "kg-btn", onClick: () => setZoom((z) => Math.min(3.2, Number((z * 1.2).toFixed(2)))), children: "+" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "kg-btn", onClick: () => setZoom((z) => Math.max(0.35, Number((z / 1.2).toFixed(2)))), children: "-" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "kg-btn", onClick: resetView, children: "\u9002\u914D\u5168\u56FE" })
        ] })
      ]
    }
  );
}

// src/client/components/GraphCanvas3D.jsx
var import_react2 = __toESM(require("react"), 1);
var import_jsx_runtime2 = require("react/jsx-runtime");
function GraphCanvas3D({
  graph,
  diff = null,
  selectedId = null,
  onSelectNode
}) {
  const canvasRef = (0, import_react2.useRef)(null);
  const projectedRef = (0, import_react2.useRef)([]);
  const [yaw, setYaw] = (0, import_react2.useState)(0.55);
  const [pitch, setPitch] = (0, import_react2.useState)(0.28);
  const [zoom, setZoom] = (0, import_react2.useState)(1.05);
  const [autoSpin, setAutoSpin] = (0, import_react2.useState)(true);
  const dragRef = (0, import_react2.useRef)(null);
  const layout3D = (0, import_react2.useMemo)(
    () => computeLayout3D(graph.nodes, graph.edges, 210),
    [graph.nodes, graph.edges]
  );
  (0, import_react2.useEffect)(() => {
    if (!autoSpin) return void 0;
    let rafId;
    const tick = () => {
      if (!dragRef.current) {
        setYaw((y) => y + 45e-4);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [autoSpin]);
  (0, import_react2.useEffect)(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect.width));
    const height = Math.max(320, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const projected = /* @__PURE__ */ new Map();
    for (const node of graph.nodes) {
      const pt = layout3D.get(node.id);
      if (!pt) continue;
      projected.set(node.id, { node, ...project3D(pt, yaw, pitch, width, height, zoom) });
    }
    for (const edge of graph.edges) {
      const a = projected.get(edge.source);
      const b = projected.get(edge.target);
      if (!a || !b) continue;
      const key = `${edge.source}::${edge.label}::${edge.target}`;
      const isAdded = diff?.addedEdgeKeys?.has(key);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = isAdded ? "rgba(52, 211, 153, 0.85)" : "rgba(148, 163, 184, 0.34)";
      ctx.lineWidth = isAdded ? 2.1 : 1.1;
      ctx.stroke();
    }
    const sorted = Array.from(projected.values()).sort((a, b) => b.z - a.z);
    projectedRef.current = sorted;
    for (const item of sorted) {
      const { node, x, y, scale } = item;
      const isAdded = diff?.addedNodeIds?.has(node.id);
      const isSelected = selectedId === node.id;
      const r = Math.max(4.5, Math.min(18, (isSelected ? 12 : 8.5) * scale));
      const fill = isAdded ? "#10b981" : isSelected ? "#22d3ee" : "#6366f1";
      ctx.beginPath();
      ctx.arc(x, y, r * 1.9, 0, Math.PI * 2);
      ctx.fillStyle = isAdded ? "rgba(16, 185, 129, 0.22)" : "rgba(99, 102, 241, 0.16)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      if (scale > 0.72 || isSelected || isAdded) {
        ctx.font = `${isSelected ? "600 " : ""}11px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.fillStyle = "#e2e8f0";
        ctx.textAlign = "center";
        const label = node.name.length > 14 ? `${node.name.slice(0, 14)}\u2026` : node.name;
        ctx.fillText(label, x, y + r + 13);
      }
    }
  }, [graph.nodes, graph.edges, layout3D, yaw, pitch, zoom, diff, selectedId]);
  const onMouseDown = (event) => {
    dragRef.current = { x: event.clientX, y: event.clientY, moved: false };
  };
  const onMouseMove = (event) => {
    if (!dragRef.current) return;
    const dx = event.clientX - dragRef.current.x;
    const dy = event.clientY - dragRef.current.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) dragRef.current.moved = true;
    dragRef.current.x = event.clientX;
    dragRef.current.y = event.clientY;
    setYaw((v) => v + dx * 8e-3);
    setPitch((v) => Math.max(-1.4, Math.min(1.4, v + dy * 8e-3)));
  };
  const onMouseUp = (event) => {
    const wasClick = dragRef.current && !dragRef.current.moved;
    dragRef.current = null;
    if (!wasClick || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const cx = event.clientX - rect.left;
    const cy = event.clientY - rect.top;
    const hit = [...projectedRef.current].reverse().find((item) => {
      const dist = Math.hypot(item.x - cx, item.y - cy);
      return dist <= Math.max(12, 11 * item.scale);
    });
    if (hit) onSelectNode?.(hit.node);
  };
  const onWheel = (event) => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.08 : 0.92;
    setZoom((z) => Math.max(0.45, Math.min(2.6, Number((z * factor).toFixed(2)))));
  };
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "kg-canvas-wrap", style: { cursor: "grab" }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "kg-canvas-stats", children: [
      "3D \u7403\u9762\u56FE\u8C31 \xB7 ",
      graph.nodes.length,
      " \u5B9E\u4F53 \xB7 ",
      graph.edges.length,
      " \u5173\u7CFB \xB7 \u62D6\u62FD\u65CB\u8F6C / \u6EDA\u8F6E\u7F29\u653E"
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "canvas",
      {
        ref: canvasRef,
        style: { width: "100%", height: "100%", display: "block" },
        onMouseDown,
        onMouseMove,
        onMouseUp,
        onMouseLeave: () => {
          dragRef.current = null;
        },
        onWheel
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "kg-canvas-toolbar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "kg-btn", onClick: () => setAutoSpin((s) => !s), children: autoSpin ? "\u6682\u505C\u81EA\u8F6C" : "\u5F00\u542F\u81EA\u8F6C" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "kg-btn", onClick: () => {
        setYaw(0.55);
        setPitch(0.28);
        setZoom(1.05);
      }, children: "\u91CD\u7F6E\u89C6\u89D2" })
    ] })
  ] });
}

// src/client/components/PathAnalyzerView.jsx
var import_react3 = __toESM(require("react"), 1);
var import_jsx_runtime3 = require("react/jsx-runtime");
function downloadTextFile(filename, content, mime = "text/markdown;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1e3);
}
function PathAnalyzerView({ kbId, graph, onSendToChat }) {
  const [startId, setStartId] = (0, import_react3.useState)("");
  const [targetId, setTargetId] = (0, import_react3.useState)("");
  const [allowReverse, setAllowReverse] = (0, import_react3.useState)(true);
  const [maxHops, setMaxHops] = (0, import_react3.useState)(8);
  const [activeStepIdx, setActiveStepIdx] = (0, import_react3.useState)(0);
  const [playing, setPlaying] = (0, import_react3.useState)(false);
  const [evidence, setEvidence] = (0, import_react3.useState)([]);
  const [narration, setNarration] = (0, import_react3.useState)(null);
  const [busyAction, setBusyAction] = (0, import_react3.useState)("");
  const [error, setError] = (0, import_react3.useState)("");
  (0, import_react3.useEffect)(() => {
    if (graph.nodes.length >= 2 && (!startId || !graph.nodes.some((n) => n.id === startId))) {
      setStartId(graph.nodes[0].id);
      setTargetId(graph.nodes[Math.min(graph.nodes.length - 1, 2)].id);
    }
  }, [graph.nodes, startId]);
  const pathResult = (0, import_react3.useMemo)(
    () => findShortestPath(graph, startId, targetId, { allowReverse, maxHops }),
    [graph, startId, targetId, allowReverse, maxHops]
  );
  (0, import_react3.useEffect)(() => {
    setActiveStepIdx(0);
    setPlaying(false);
    setNarration(null);
    setEvidence([]);
  }, [startId, targetId, allowReverse, maxHops]);
  (0, import_react3.useEffect)(() => {
    if (!playing || !pathResult || pathResult.steps.length === 0) return void 0;
    const timer = setInterval(() => {
      setActiveStepIdx((prev) => {
        if (prev + 1 >= pathResult.steps.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1100);
    return () => clearInterval(timer);
  }, [playing, pathResult]);
  const activeStep = pathResult?.steps?.[activeStepIdx] || null;
  (0, import_react3.useEffect)(() => {
    if (!kbId || !activeStep?.tripleId) {
      setEvidence([]);
      return;
    }
    let cancelled = false;
    kgraphApi.getEvidence({ kb_id: kbId, kind: "triple", record_id: activeStep.tripleId, limit: 5 }).then((res) => {
      if (!cancelled) setEvidence(res?.items || []);
    }).catch(() => {
      if (!cancelled) setEvidence([]);
    });
    return () => {
      cancelled = true;
    };
  }, [kbId, activeStep?.tripleId]);
  const highlightedNodes = (0, import_react3.useMemo)(() => new Set(pathResult?.nodeIds || []), [pathResult]);
  const highlightedEdges = (0, import_react3.useMemo)(() => new Set(pathResult?.edgeIds || []), [pathResult]);
  const handleExport = async () => {
    const req = toGraphPathRequest(pathResult);
    if (!req) {
      setError("\u5F53\u524D\u8DEF\u5F84\u7F3A\u5C11\u6301\u4E45\u4E09\u5143\u7EC4 ID\uFF08triple_id / chunk_id\uFF09\uFF0C\u65E0\u6CD5\u4ECE\u670D\u52A1\u7AEF\u5BFC\u51FA\u539F\u6587\u8BC1\u636E\u3002");
      return;
    }
    setBusyAction("export");
    setError("");
    try {
      const md = await kgraphApi.exportPathReport(kbId, req);
      downloadTextFile(`graph-path-${kbId}.md`, String(md));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAction("");
    }
  };
  const handleExplain = async () => {
    const req = toGraphPathRequest(pathResult);
    if (!req) {
      setError("\u5F53\u524D\u8DEF\u5F84\u7F3A\u5C11\u6301\u4E45\u4E09\u5143\u7EC4 ID\uFF08triple_id / chunk_id\uFF09\uFF0C\u65E0\u6CD5\u89E6\u53D1 AI \u8DEF\u5F84\u8BB2\u89E3\u3002");
      return;
    }
    setBusyAction("explain");
    setError("");
    try {
      const res = await kgraphApi.explainPath(kbId, req);
      setNarration(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAction("");
    }
  };
  const handleSendToHarnessChat = () => {
    if (!pathResult) return;
    const lines = [
      `\u8BF7\u57FA\u4E8E\u77E5\u8BC6\u5E93 \`${kbId}\` \u4E2D\u7684\u5173\u7CFB\u8DEF\u5F84\u505A\u8FDB\u4E00\u6B65\u6838\u67E5\u4E0E\u5206\u6790\uFF1A`,
      `\u8D77\u70B9\uFF1A${pathResult.start.name} \u2192 \u7EC8\u70B9\uFF1A${pathResult.target.name}\uFF08\u5171 ${pathResult.hops} \u8DF3\uFF09`,
      ...pathResult.steps.map(
        (s) => `${s.index}. ${s.fromName} ${s.reversed ? `\u2190[${s.relation}]\u2014` : `\u2014[${s.relation}]\u2192`} ${s.toName}`
      ),
      "\u8BF7\u8C03\u7528 kgraph_evidence \u6216 kgraph_query_kb \u6838\u5B9E\u6BCF\u4E00\u8DF3\u7684\u539F\u6587\u51FA\u5904\u5E76\u7ED9\u51FA\u98CE\u9669\u6216\u7ED3\u8BBA\u603B\u7ED3\u3002"
    ];
    onSendToChat?.(lines.join("\n"));
  };
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-split", children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 10, minHeight: 0 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-card", children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("select", { className: "kg-select", value: startId, onChange: (e) => setStartId(e.target.value), children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("option", { value: "", children: "\u9009\u62E9\u8D77\u70B9\u5B9E\u4F53" }),
            graph.nodes.map((n) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("option", { value: n.id, children: [
              n.name,
              " (",
              n.type,
              ")"
            ] }, n.id))
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "kg-muted", children: "\u2192" }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("select", { className: "kg-select", value: targetId, onChange: (e) => setTargetId(e.target.value), children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("option", { value: "", children: "\u9009\u62E9\u7EC8\u70B9\u5B9E\u4F53" }),
            graph.nodes.map((n) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("option", { value: n.id, children: [
              n.name,
              " (",
              n.type,
              ")"
            ] }, n.id))
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("label", { className: "kg-row", style: { gap: 4, fontSize: 12 }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("input", { type: "checkbox", checked: allowReverse, onChange: (e) => setAllowReverse(e.target.checked) }),
            "\u5141\u8BB8\u9006\u5411\u904D\u5386"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("select", { className: "kg-select", value: maxHops, onChange: (e) => setMaxHops(Number(e.target.value)), children: [2, 3, 4, 6, 8].map((h) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("option", { value: h, children: [
            "\u6700\u591A ",
            h,
            " \u8DF3"
          ] }, h)) })
        ] }),
        error && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "kg-banner error", children: error })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
        GraphCanvas2D,
        {
          graph,
          highlightedNodeIds: highlightedNodes,
          highlightedEdgeIds: highlightedEdges,
          activeStepEdgeId: activeStep?.edgeId || null,
          onSelectNode: (node) => {
            if (!startId) setStartId(node.id);
            else if (node.id !== startId) setTargetId(node.id);
          }
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-card-title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { children: [
          "\u8DEF\u5F84\u8BC1\u636E\u94FE ",
          pathResult ? `(${pathResult.hops} \u8DF3)` : ""
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-row", style: { gap: 4 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
            "button",
            {
              type: "button",
              className: "kg-btn",
              disabled: !pathResult,
              onClick: () => setPlaying((p) => !p),
              children: playing ? "\u6682\u505C" : "\u9010\u6B65\u64AD\u653E"
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
            "button",
            {
              type: "button",
              className: "kg-btn",
              disabled: !pathResult || busyAction !== "",
              onClick: handleExport,
              children: busyAction === "export" ? "\u5BFC\u51FA\u4E2D\u2026" : "\u5BFC\u51FA MD"
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-row", style: { gap: 6 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
          "button",
          {
            type: "button",
            className: "kg-btn primary",
            disabled: !pathResult || busyAction !== "",
            onClick: handleExplain,
            children: busyAction === "explain" ? "AI \u8BB2\u89E3\u4E2D\u2026" : "AI \u8BB2\u89E3\u8DEF\u5F84"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
          "button",
          {
            type: "button",
            className: "kg-btn",
            disabled: !pathResult,
            onClick: handleSendToHarnessChat,
            children: "\u53D1\u9001\u5230 dsh \u5BF9\u8BDD"
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-scroll kg-list", children: [
        !pathResult && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "kg-muted", children: "\u9009\u62E9\u4E24\u4E2A\u5B9E\u4F53\u4EE5\u67E5\u627E\u5F53\u524D\u5B50\u56FE\u5185\u7684\u6700\u77ED\u8DEF\u5F84\uFF081\u20138 \u8DF3\uFF09\u3002" }),
        pathResult?.steps.map((step, idx) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
          "div",
          {
            className: `kg-item ${idx === activeStepIdx ? "active" : ""}`,
            style: { cursor: "pointer" },
            onClick: () => setActiveStepIdx(idx),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: { fontWeight: 600 }, children: [
                "#",
                step.index,
                " ",
                step.fromName,
                " ",
                step.reversed ? "\u2190" : "\u2192",
                " ",
                step.toName
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-row", children: [
                /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "kg-badge", children: step.relation }),
                step.reversed && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "kg-badge alert", children: "\u9006\u5411\u904D\u5386\uFF08\u539F\u7BAD\u5934\u4FDD\u6301\uFF09" })
              ] })
            ]
          },
          `${step.edgeId}-${idx}`
        )),
        narration && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { style: { fontWeight: 600 }, children: "AI \u8DEF\u5F84\u8BB2\u89E3" }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { children: narration.summary }),
          Array.isArray(narration.steps) && narration.steps.map((s) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-muted", children: [
            "\u2022 \u7B2C ",
            s.index,
            " \u6B65\uFF1A",
            s.text
          ] }, s.index))
        ] }),
        evidence.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: { fontWeight: 600 }, children: [
            "\u5F53\u524D\u6B65\u539F\u6587\u8BC1\u636E (",
            evidence.length,
            ")"
          ] }),
          evidence.map((item, i) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "kg-code", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { children: [
              item.filename || item.file_id,
              " \xB7 chunk #",
              item.chunk_index ?? 0
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { style: { marginTop: 4 }, children: String(item.content || item.excerpt || "").slice(0, 320) })
          ] }, item.chunk_id || i))
        ] })
      ] })
    ] })
  ] });
}

// src/client/components/ResearchHubView.jsx
var import_react4 = __toESM(require("react"), 1);
var import_jsx_runtime4 = require("react/jsx-runtime");
var CADENCE_OPTIONS = [
  { value: 0, label: "\u4EC5\u624B\u52A8" },
  { value: 1, label: "\u6BCF 1 \u5C0F\u65F6" },
  { value: 6, label: "\u6BCF 6 \u5C0F\u65F6" },
  { value: 24, label: "\u6BCF 24 \u5C0F\u65F6" },
  { value: 168, label: "\u6BCF\u5468" }
];
function buildLineDiff(prevText, nextText) {
  const oldLines = String(prevText || "").split("\n");
  const newLines = String(nextText || "").split("\n");
  const oldSet = new Set(oldLines);
  const newSet = new Set(newLines);
  const out = [];
  for (const line of oldLines) {
    if (line && !newSet.has(line)) out.push(`- ${line}`);
  }
  for (const line of newLines) {
    if (!line) continue;
    out.push(oldSet.has(line) ? `  ${line}` : `+ ${line}`);
  }
  return out.join("\n") || String(nextText || "(\u65E0\u5185\u5BB9)");
}
function ResearchHubView({ kbId, onTopicCreated }) {
  const [workspace, setWorkspace] = (0, import_react4.useState)(null);
  const [history, setHistory] = (0, import_react4.useState)([]);
  const [selectedRev, setSelectedRev] = (0, import_react4.useState)(null);
  const [loading, setLoading] = (0, import_react4.useState)(false);
  const [error, setError] = (0, import_react4.useState)("");
  const [notice, setNotice] = (0, import_react4.useState)("");
  const [searchQuery, setSearchQuery] = (0, import_react4.useState)("");
  const [topicName, setTopicName] = (0, import_react4.useState)("");
  const [embedSpec, setEmbedSpec] = (0, import_react4.useState)("");
  const [subscribeUrl, setSubscribeUrl] = (0, import_react4.useState)("");
  const [intervalHours, setIntervalHours] = (0, import_react4.useState)(24);
  const loadWorkspace = (0, import_react4.useCallback)(async () => {
    if (!kbId) return;
    setLoading(true);
    setError("");
    try {
      const [ws, hist] = await Promise.all([
        kgraphApi.getResearchWorkspace(kbId),
        kgraphApi.getHistory(kbId).catch(() => ({ items: [] }))
      ]);
      setWorkspace(ws);
      setHistory(Array.isArray(hist?.items) ? hist.items : Array.isArray(hist) ? hist : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [kbId]);
  (0, import_react4.useEffect)(() => {
    loadWorkspace();
  }, [loadWorkspace]);
  const handleSupplementSearch = async () => {
    if (!kbId || !searchQuery.trim()) return;
    setError("");
    setNotice("");
    try {
      const res = await kgraphApi.submitResearchSearch(kbId, { query: searchQuery.trim(), count: 6 });
      setNotice(`\u5DF2\u63D0\u4EA4\u5168\u7F51\u8865\u5145\u68C0\u7D22\u4EFB\u52A1\uFF1A${res?.job_id || "\u5DF2\u5165\u961F"}`);
      setSearchQuery("");
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };
  const handleCreateTopic = async () => {
    if (!topicName.trim() || !searchQuery.trim() || !embedSpec.trim()) {
      setError("\u65B0\u5EFA\u4E13\u9898\u9700\u8981\u586B\u5199\u4E13\u9898\u540D\u3001\u7814\u7A76\u95EE\u9898\u548C Milvus \u5D4C\u5165\u6A21\u578B\u6807\u8BC6\uFF08embedding_model_spec\uFF09\u3002");
      return;
    }
    setError("");
    setNotice("");
    try {
      const res = await kgraphApi.createResearchTopic({
        name: topicName.trim(),
        query: searchQuery.trim(),
        embedding_model_spec: embedSpec.trim(),
        count: 6
      });
      setNotice(`\u4E13\u9898\u77E5\u8BC6\u5E93\u5DF2\u521B\u5EFA\uFF1A${res?.kb_id || res?.id || ""}`);
      setTopicName("");
      setSearchQuery("");
      onTopicCreated?.(res?.kb_id || res?.id);
    } catch (err) {
      setError(err.message);
    }
  };
  const handleSubscribe = async () => {
    if (!kbId || !subscribeUrl.trim()) return;
    setError("");
    setNotice("");
    try {
      await kgraphApi.subscribeSource(kbId, { url: subscribeUrl.trim(), interval_hours: intervalHours });
      setSubscribeUrl("");
      setNotice("\u5DF2\u6DFB\u52A0\u516C\u5F00\u7F51\u9875\u5E76\u89E6\u53D1\u9996\u6B21\u6293\u53D6\u68C0\u67E5\u3002");
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };
  const handleCheckNow = async (sourceId) => {
    setError("");
    try {
      await kgraphApi.checkSourceNow(kbId, sourceId);
      setNotice("\u5DF2\u89E6\u53D1\u624B\u52A8\u6B63\u6587\u53D8\u5316\u68C0\u67E5\u3002");
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };
  const handleRemoveSource = async (sourceId) => {
    setError("");
    try {
      await kgraphApi.removeSource(kbId, sourceId);
      setNotice("\u5DF2\u79FB\u9664\u65E0\u5386\u53F2\u7248\u672C\u7684\u5931\u8D25/\u5F85\u91C7\u96C6\u6765\u6E90\u5E76\u91CA\u653E\u914D\u989D\u3002");
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };
  const handleOpenRevision = async (revId) => {
    setError("");
    try {
      const detail = await kgraphApi.getRevision(kbId, revId);
      let diffText = detail?.diff;
      if (!diffText && detail?.content) {
        const sameSource = history.filter((item) => item.source_id && item.source_id === detail.source_id);
        const idx = sameSource.findIndex((item) => item.id === detail.id);
        const prevItem = idx >= 0 ? sameSource[idx + 1] : null;
        if (prevItem) {
          const prevDetail = await kgraphApi.getRevision(kbId, prevItem.id).catch(() => null);
          diffText = prevDetail?.content ? buildLineDiff(prevDetail.content, detail.content) : detail.content;
        } else {
          diffText = detail.content;
        }
      }
      setSelectedRev({ ...detail, computedDiff: diffText });
    } catch (err) {
      setError(err.message);
    }
  };
  const handleMarkRead = async () => {
    const latestId = history[0]?.id;
    if (!latestId) return;
    try {
      await kgraphApi.markRead(kbId, latestId);
      setNotice("\u5DF2\u786E\u8BA4\u5F53\u524D\u53D8\u5316\u63D0\u9192\u3002");
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };
  const sources = workspace?.sources || [];
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-split", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-scroll", style: { display: "flex", flexDirection: "column", gap: 12 }, children: [
      error && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "kg-banner error", children: error }),
      notice && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "kg-banner", children: notice }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-card", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-card-title", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { children: "\u5168\u7F51\u7814\u7A76\u4E0E\u7F51\u9875\u8BA2\u9605" }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "kg-btn", onClick: loadWorkspace, disabled: loading, children: loading ? "\u5237\u65B0\u4E2D\u2026" : "\u5237\u65B0" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
            "input",
            {
              className: "kg-input",
              style: { flex: 1, minWidth: 180 },
              placeholder: "\u8F93\u5165\u5168\u7F51\u7814\u7A76\u95EE\u9898\uFF08\u7528\u4E8E\u8865\u5145\u5F53\u524D\u5E93\u6216\u65B0\u5EFA\u4E13\u9898\uFF09",
              value: searchQuery,
              onChange: (e) => setSearchQuery(e.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "kg-btn primary", disabled: !kbId || !searchQuery.trim(), onClick: handleSupplementSearch, children: "\u5F53\u524D\u5E93\u5168\u7F51\u8865\u5145" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
            "input",
            {
              className: "kg-input",
              placeholder: "\u65B0\u4E13\u9898\u540D\u79F0",
              value: topicName,
              onChange: (e) => setTopicName(e.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
            "input",
            {
              className: "kg-input",
              style: { flex: 1, minWidth: 180 },
              placeholder: "\u5D4C\u5165\u6A21\u578B\u6807\u8BC6\uFF08\u5982 siliconflow/BAAI/bge-m3\uFF09",
              value: embedSpec,
              onChange: (e) => setEmbedSpec(e.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "kg-btn", onClick: handleCreateTopic, children: "\u65B0\u5EFA\u4E13\u9898\u5E93" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
            "input",
            {
              className: "kg-input",
              style: { flex: 1, minWidth: 200 },
              placeholder: "\u8BA2\u9605\u516C\u5F00\u7F51\u9875 URL\uFF08https://...\uFF09",
              value: subscribeUrl,
              onChange: (e) => setSubscribeUrl(e.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("select", { className: "kg-select", value: intervalHours, onChange: (e) => setIntervalHours(Number(e.target.value)), children: CADENCE_OPTIONS.map((opt) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("option", { value: opt.value, children: opt.label }, opt.value)) }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "kg-btn", disabled: !kbId || !subscribeUrl.trim(), onClick: handleSubscribe, children: "\u6DFB\u52A0\u8BA2\u9605" })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-card", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-card-title", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { children: [
            "\u76D1\u6D4B\u6765\u6E90 (",
            sources.length,
            ")"
          ] }),
          (workspace?.unread ?? workspace?.unread_changes ?? 0) > 0 && /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("button", { type: "button", className: "kg-btn", onClick: handleMarkRead, children: [
            "\u6807\u8BB0\u5DF2\u8BFB (",
            workspace.unread ?? workspace.unread_changes,
            " \u6761\u53D8\u5316)"
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-list", children: [
          sources.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "kg-muted", children: "\u5F53\u524D\u4E13\u9898\u6682\u65E0\u7F51\u9875\u6765\u6E90\uFF0C\u53EF\u4E0A\u65B9\u53D1\u8D77\u5168\u7F51\u7814\u7A76\u6216\u8BA2\u9605\u516C\u5F00 URL\u3002" }),
          sources.map((src) => {
            const revCount = src.revision ?? src.version ?? 0;
            const badgeText = src.last_error ? "failed" : src.file_status || src.status || (revCount > 0 ? "indexed" : "pending");
            return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-item", children: [
              /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-card-title", children: [
                /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { style: { overflow: "hidden", textOverflow: "ellipsis" }, children: src.title || src.url }),
                /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: `kg-badge ${src.last_error || badgeText === "failed" ? "removed" : ""}`, children: badgeText })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "kg-muted", style: { wordBreak: "break-all" }, children: src.url }),
              src.last_error && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "kg-muted", style: { color: "#fca5a5" }, children: src.last_error }),
              /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-row", children: [
                /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
                  "select",
                  {
                    className: "kg-select",
                    value: src.interval_hours ?? 0,
                    onChange: (e) => kgraphApi.scheduleSource(kbId, src.id, Number(e.target.value)).then(loadWorkspace).catch((err) => setError(err.message)),
                    children: CADENCE_OPTIONS.map((opt) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("option", { value: opt.value, children: opt.label }, opt.value))
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "kg-btn", onClick: () => handleCheckNow(src.id), children: "\u7ACB\u5373\u68C0\u67E5" }),
                revCount === 0 && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "kg-btn danger", onClick: () => handleRemoveSource(src.id), children: "\u79FB\u9664\u6765\u6E90" })
              ] })
            ] }, src.id);
          })
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "kg-card-title", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { children: [
        "\u7248\u672C\u65F6\u95F4\u8F74\u4E0E\u9010\u884C Diff (",
        history.length,
        ")"
      ] }) }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-scroll kg-list", children: [
        history.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "kg-muted", children: "\u6682\u65E0\u5386\u53F2\u7248\u672C\u5FEB\u7167\u3002" }),
        history.map((rev) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
          "div",
          {
            className: `kg-item ${selectedRev?.id === rev.id ? "active" : ""}`,
            style: { cursor: "pointer" },
            onClick: () => handleOpenRevision(rev.id),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { style: { fontWeight: 600 }, children: [
                "v",
                rev.version ?? rev.id,
                " \xB7 ",
                rev.title || rev.source_title || "\u7F51\u9875\u5FEB\u7167"
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "kg-muted", children: rev.captured_at || rev.created_at || "" })
            ]
          },
          rev.id
        )),
        selectedRev && /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "kg-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { style: { fontWeight: 600 }, children: [
            "\u5FEB\u7167 #",
            selectedRev.id,
            " \u9010\u884C\u5DEE\u5F02"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "kg-code", children: String(selectedRev.computedDiff || selectedRev.diff || selectedRev.content || "(\u65E0\u5DEE\u5F02\u5185\u5BB9)").split("\n").slice(0, 120).map((line, i) => {
            const cls = line.startsWith("+") ? "kg-diff-add" : line.startsWith("-") ? "kg-diff-del" : "kg-diff-ctx";
            return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: cls, children: line || " " }, i);
          }) })
        ] })
      ] })
    ] })
  ] });
}

// src/client/components/IntelligenceView.jsx
var import_react5 = __toESM(require("react"), 1);
var import_jsx_runtime5 = require("react/jsx-runtime");
function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1e3);
}
function IntelligenceView({ kbId, fallbackGraph }) {
  const [workspace, setWorkspace] = (0, import_react5.useState)(null);
  const [liveFrame, setLiveFrame] = (0, import_react5.useState)(null);
  const [baselineFrame, setBaselineFrame] = (0, import_react5.useState)(null);
  const [selectedFrameId, setSelectedFrameId] = (0, import_react5.useState)("");
  const [snapshotTitle, setSnapshotTitle] = (0, import_react5.useState)("");
  const [memoryInput, setMemoryInput] = (0, import_react5.useState)("");
  const [teamQuestion, setTeamQuestion] = (0, import_react5.useState)("");
  const [reportPreview, setReportPreview] = (0, import_react5.useState)(null);
  const [selectedNode, setSelectedNode] = (0, import_react5.useState)(null);
  const [error, setError] = (0, import_react5.useState)("");
  const [notice, setNotice] = (0, import_react5.useState)("");
  const loadAll = (0, import_react5.useCallback)(async () => {
    if (!kbId) return;
    setError("");
    try {
      const [ws, current] = await Promise.all([
        kgraphApi.getResearchWorkspace(kbId).catch(() => null),
        kgraphApi.getCurrentFrame(kbId).catch(() => null)
      ]);
      setWorkspace(ws);
      setLiveFrame(current);
    } catch (err) {
      setError(err.message);
    }
  }, [kbId]);
  (0, import_react5.useEffect)(() => {
    loadAll();
  }, [loadAll]);
  const activeGraph = (0, import_react5.useMemo)(() => {
    if (liveFrame?.graph) {
      const normalized = normalizeGraphPayload(liveFrame.graph);
      if (normalized.nodes.length > 0) return normalized;
    }
    return fallbackGraph;
  }, [liveFrame, fallbackGraph]);
  const baselineGraph = (0, import_react5.useMemo)(() => {
    if (!baselineFrame?.graph) return null;
    return normalizeGraphPayload(baselineFrame.graph);
  }, [baselineFrame]);
  const frameDiff = (0, import_react5.useMemo)(() => {
    if (!baselineGraph) return null;
    return diffGraphFrames(activeGraph, baselineGraph);
  }, [activeGraph, baselineGraph]);
  const handleSelectBaseline = async (frameId) => {
    setSelectedFrameId(frameId);
    if (!frameId) {
      setBaselineFrame(null);
      return;
    }
    try {
      const frame = await kgraphApi.getFrame(kbId, frameId);
      setBaselineFrame(frame);
    } catch (err) {
      setError(err.message);
    }
  };
  const handleCaptureSnapshot = async () => {
    if (!kbId || !snapshotTitle.trim()) return;
    setError("");
    try {
      await kgraphApi.captureFrame(kbId, snapshotTitle.trim());
      setSnapshotTitle("");
      setNotice("\u5DF2\u4FDD\u5B58 3D \u5B9E\u4F53\u56FE\u8C31\u5386\u53F2\u5E27\u5FEB\u7167\u3002");
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };
  const handleAddMemory = async () => {
    if (!kbId || !memoryInput.trim()) return;
    setError("");
    try {
      await kgraphApi.addMemory(kbId, memoryInput.trim());
      setMemoryInput("");
      setNotice("\u5DF2\u4FDD\u5B58\u56E2\u961F\u5171\u4EAB\u7814\u7A76\u8BB0\u5FC6\u3002");
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };
  const handleRunTeam = async () => {
    if (!kbId || !teamQuestion.trim()) return;
    const readySources = (workspace?.sources || []).filter((s) => (s.revision ?? s.version ?? 0) >= 1).slice(0, 8).map((s) => ({ id: s.id, version: s.revision ?? s.version }));
    if (readySources.length === 0) {
      setError("\u81F3\u5C11\u9700\u8981 1 \u6761\u5DF2\u5F62\u6210\u5FEB\u7167\u7248\u672C\u7684\u6765\u6E90\uFF0C\u624D\u53EF\u6D3E\u53D1\u4E09\u7814\u7A76\u5458 + \u4E3B\u7F16\u62A5\u544A\u4EFB\u52A1\u3002");
      return;
    }
    const notes2 = (workspace?.memory || workspace?.notes || []).slice(0, 6).map((n) => ({ id: n.id, version: n.version || 1 }));
    setError("");
    try {
      const res = await kgraphApi.runResearchTeam(kbId, {
        question: teamQuestion.trim(),
        sources: readySources,
        notes: notes2
      });
      setTeamQuestion("");
      setNotice(`\u5DF2\u542F\u52A8\u7814\u7A76\u56E2\u961F\u62A5\u544A\u4EFB\u52A1\uFF1A${res?.run_id || res?.job_id || "\u5DF2\u5165\u961F"}`);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };
  const handleExportReport = async (runId, fmt) => {
    setError("");
    try {
      const text = await kgraphApi.getReport(kbId, runId, fmt);
      downloadText(
        `research-report-${runId}.${fmt}`,
        String(text),
        fmt === "html" ? "text/html;charset=utf-8" : "text/markdown;charset=utf-8"
      );
    } catch (err) {
      setError(err.message);
    }
  };
  const frames = workspace?.frames || [];
  const notes = workspace?.memory || workspace?.notes || [];
  const reports = workspace?.reports || workspace?.runs || [];
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-split", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 10, minHeight: 0 }, children: [
      error && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "kg-banner error", children: error }),
      notice && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "kg-banner", children: notice }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-card", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "input",
            {
              className: "kg-input",
              style: { flex: 1, minWidth: 160 },
              placeholder: "\u4FDD\u5B58\u5F53\u524D 3D \u56FE\u8C31\u5E27\u6807\u9898\uFF08\u5982\uFF1A2026-12 \u57FA\u7EBF\uFF09",
              value: snapshotTitle,
              onChange: (e) => setSnapshotTitle(e.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "kg-btn primary", disabled: !snapshotTitle.trim(), onClick: handleCaptureSnapshot, children: "\u4FDD\u5B58\u56FE\u8C31\u5FEB\u7167" }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
            "select",
            {
              className: "kg-select",
              value: selectedFrameId,
              onChange: (e) => handleSelectBaseline(e.target.value),
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("option", { value: "", children: "\u5BF9\u6BD4\u5386\u53F2\u5E27\uFF1A\u5173\u95ED" }),
                frames.map((f) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("option", { value: f.id, children: [
                  "#",
                  f.id,
                  " ",
                  f.title
                ] }, f.id))
              ]
            }
          )
        ] }),
        frameDiff && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "kg-badge added", children: [
            "+",
            frameDiff.addedNodes.length,
            " \u65B0\u589E\u5B9E\u4F53"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "kg-badge removed", children: [
            "-",
            frameDiff.removedNodes.length,
            " \u79FB\u9664\u5B9E\u4F53"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "kg-badge added", children: [
            "+",
            frameDiff.addedEdges.length,
            " \u65B0\u589E\u5173\u7CFB"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "kg-badge removed", children: [
            "-",
            frameDiff.removedEdges.length,
            " \u79FB\u9664\u5173\u7CFB"
          ] })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        GraphCanvas3D,
        {
          graph: activeGraph,
          diff: frameDiff,
          selectedId: selectedNode?.id || null,
          onSelectNode: setSelectedNode
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-card-title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: "\u56E2\u961F\u8BB0\u5FC6 & \u5F15\u7528\u62A5\u544A" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "kg-btn", onClick: loadAll, children: "\u5237\u65B0" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-scroll kg-list", children: [
        selectedNode && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-item active", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { style: { fontWeight: 600 }, children: [
            "3D \u9009\u4E2D\u5B9E\u4F53\uFF1A",
            selectedNode.name
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-muted", children: [
            "\u7C7B\u578B\uFF1A",
            selectedNode.type,
            " \xB7 ID\uFF1A",
            selectedNode.entityId
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { style: { fontWeight: 600 }, children: [
            "\u5171\u4EAB\u7814\u7A76\u8BB0\u5FC6 (",
            notes.length,
            ")"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "textarea",
            {
              className: "kg-textarea",
              placeholder: "\u8BB0\u5F55\u957F\u671F\u7814\u7A76\u5047\u8BBE\u3001\u53E3\u5F84\u6216\u5F85\u9A8C\u8BC1\u7ED3\u8BBA\u2026",
              value: memoryInput,
              onChange: (e) => setMemoryInput(e.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "kg-btn", disabled: !memoryInput.trim(), onClick: handleAddMemory, children: "\u4FDD\u5B58\u8BB0\u5FC6" }),
          notes.map((n) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-code", style: { display: "flex", justifyContent: "space-between", gap: 6 }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: n.text }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              "button",
              {
                type: "button",
                className: "kg-btn danger",
                onClick: () => kgraphApi.deleteMemory(kbId, n.id, n.version || 1).then(loadAll).catch((err) => setError(err.message)),
                children: "\u5220"
              }
            )
          ] }, n.id))
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: { fontWeight: 600 }, children: "\u7814\u7A76\u56E2\u961F\u62A5\u544A\uFF08\u4E09\u7814\u7A76\u5458 + \u4E3B\u7F16\uFF09" }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "input",
            {
              className: "kg-input",
              placeholder: "\u8F93\u5165\u62A5\u544A\u8BAE\u9898\uFF0C\u81EA\u52A8\u5F15\u7528\u5DF2\u52FE\u9009\u7248\u672C\u4E0E\u8BB0\u5FC6",
              value: teamQuestion,
              onChange: (e) => setTeamQuestion(e.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "kg-btn primary", disabled: !teamQuestion.trim(), onClick: handleRunTeam, children: "\u751F\u6210\u5E26\u7248\u672C\u5F15\u7528\u62A5\u544A" }),
          reports.map((rep) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-code", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: { fontWeight: 600 }, children: rep.prompt || rep.question || rep.title || rep.id }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-row", style: { marginTop: 6 }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "kg-badge", children: rep.status || "done" }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                "button",
                {
                  type: "button",
                  className: "kg-btn",
                  onClick: () => kgraphApi.getReport(kbId, rep.id || rep.run_id).then(setReportPreview).catch((err) => setError(err.message)),
                  children: "\u9884\u89C8"
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "kg-btn", onClick: () => handleExportReport(rep.id || rep.run_id, "md"), children: "MD" }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "kg-btn", onClick: () => handleExportReport(rep.id || rep.run_id, "html"), children: "HTML" })
            ] })
          ] }, rep.id || rep.run_id))
        ] }),
        reportPreview && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "kg-card-title", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: "\u62A5\u544A\u9884\u89C8" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "kg-btn", onClick: () => setReportPreview(null), children: "\u5173\u95ED" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "kg-code", children: typeof reportPreview === "string" ? reportPreview : JSON.stringify(reportPreview, null, 2) })
        ] })
      ] })
    ] })
  ] });
}

// src/client/components/GraphInsightsView.jsx
var import_react6 = __toESM(require("react"), 1);
var import_jsx_runtime6 = require("react/jsx-runtime");
function GraphInsightsView({ kbId, onFocusEntity, onSendToChat }) {
  const [insights, setInsights] = (0, import_react6.useState)(null);
  const [evolution, setEvolution] = (0, import_react6.useState)(null);
  const [dualQuery, setDualQuery] = (0, import_react6.useState)("");
  const [dualMode, setDualMode] = (0, import_react6.useState)("hybrid");
  const [dualResult, setDualResult] = (0, import_react6.useState)(null);
  const [loading, setLoading] = (0, import_react6.useState)(false);
  const [dualBusy, setDualBusy] = (0, import_react6.useState)(false);
  const [error, setError] = (0, import_react6.useState)("");
  const loadInsightsAndEvolution = (0, import_react6.useCallback)(async () => {
    if (!kbId) return;
    setLoading(true);
    setError("");
    try {
      const [ins, evo] = await Promise.all([
        kgraphApi.getGraphInsights(kbId),
        kgraphApi.getResearchEvolution(kbId).catch(() => null)
      ]);
      setInsights(ins);
      setEvolution(evo);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [kbId]);
  (0, import_react6.useEffect)(() => {
    loadInsightsAndEvolution();
  }, [loadInsightsAndEvolution]);
  const handleDualRetrieve = async () => {
    if (!kbId || !dualQuery.trim()) return;
    setDualBusy(true);
    setError("");
    try {
      const res = await kgraphApi.dualRetrieve(kbId, { query: dualQuery.trim(), mode: dualMode });
      setDualResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setDualBusy(false);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-split", children: [
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-scroll", style: { display: "flex", flexDirection: "column", gap: 12 }, children: [
      error && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-banner error", children: error }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-card", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-card-title", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { children: "GraphRAG \u793E\u533A\u805A\u7C7B \xB7 Cognee \u56FE\u8C31\u5065\u5EB7\u4F53\u68C0" }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "kg-btn", disabled: loading, onClick: loadInsightsAndEvolution, children: loading ? "\u5206\u6790\u4E2D\u2026" : "\u5237\u65B0\u6D1E\u5BDF" })
        ] }),
        insights && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(import_jsx_runtime6.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-row", style: { justifyContent: "space-between" }, children: /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "kg-badge added", children: [
              "\u5065\u5EB7\u5EA6 ",
              insights.health.score,
              "/100"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "kg-badge", children: [
              insights.summary.community_count,
              " \u4E2A\u793E\u533A"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "kg-badge", children: [
              insights.summary.node_count,
              " \u5B9E\u4F53 \xB7 ",
              insights.summary.edge_count,
              " \u5173\u7CFB"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "kg-badge alert", children: [
              "\u5B64\u7ACB\u5B9E\u4F53 ",
              insights.health.orphan_count
            ] })
          ] }) }),
          insights.health.recommendations?.map((rec, i) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-muted", children: [
            "\u2022 ",
            rec
          ] }, i))
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-card", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-card-title", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { children: "LightRAG \u53CC\u5C42\u878D\u5408\u68C0\u7D22\uFF08Local \u5B9E\u4F53\u90BB\u57DF + Global \u793E\u533A\u4E3B\u9898 \xB7 RRF\uFF09" }) }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "input",
            {
              className: "kg-input",
              style: { flex: 1, minWidth: 180 },
              placeholder: "\u8F93\u5165\u5B9E\u4F53\u6216\u5B8F\u89C2\u8BAE\u9898\uFF08\u5982\uFF1A\u51B7\u94FE\u7B7E\u6536\u98CE\u9669\u3001\u6838\u5FC3\u4F9B\u5E94\u5546\u7F51\u7EDC\uFF09",
              value: dualQuery,
              onChange: (e) => setDualQuery(e.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("select", { className: "kg-select", value: dualMode, onChange: (e) => setDualMode(e.target.value), children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("option", { value: "hybrid", children: "Hybrid RRF \u878D\u5408" }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("option", { value: "local", children: "Local \u672C\u5730\u90BB\u57DF" }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("option", { value: "global", children: "Global \u5168\u5C40\u793E\u533A" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "kg-btn primary", disabled: dualBusy || !dualQuery.trim(), onClick: handleDualRetrieve, children: dualBusy ? "\u68C0\u7D22\u4E2D\u2026" : "\u6267\u884C\u53CC\u5C42\u68C0\u7D22" })
        ] }),
        dualResult && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-list", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-row", children: [
            dualResult.fused_entities?.map((ent) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
              "button",
              {
                type: "button",
                className: "kg-btn",
                onClick: () => onFocusEntity?.(ent.name),
                children: [
                  ent.name,
                  " ",
                  /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "kg-badge", children: ent.channels.join("+") })
                ]
              },
              ent.id
            )),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
              "button",
              {
                type: "button",
                className: "kg-btn primary",
                onClick: () => onSendToChat?.(
                  `\u4EE5\u4E0B\u662F\u6211\u4ECE k-graph-saas (${kbId}) \u901A\u8FC7 LightRAG \u53CC\u5C42\u68C0\u7D22\u5F97\u5230\u7684\u4E0A\u4E0B\u6587\uFF0C\u8BF7\u7ED3\u5408 kgraph_evidence \u6838\u5B9E\u5173\u952E\u4E8B\u5B9E\u5E76\u56DE\u7B54\uFF1A

${dualResult.fused_context_markdown}`
                ),
                children: "\u53D1\u9001\u4E0A\u4E0B\u6587\u5230 dsh \u5BF9\u8BDD"
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-code", children: dualResult.fused_context_markdown })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-card", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-card-title", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { children: [
          "\u8BED\u4E49\u793E\u533A\u96C6\u7FA4 (",
          insights?.communities?.length || 0,
          ")"
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-list", children: (insights?.communities || []).map((comm) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-card-title", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { children: [
              "#",
              comm.id,
              " ",
              comm.label
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "kg-muted", children: [
              comm.size,
              " \u5B9E\u4F53 \xB7 \u5185\u90E8\u8FB9 ",
              comm.internal_edges,
              " \xB7 \u5185\u805A ",
              comm.cohesion
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-muted", children: comm.summary }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-row", children: comm.top_entities.map((ent) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("button", { type: "button", className: "kg-btn", onClick: () => onFocusEntity?.(ent.name), children: [
            ent.name,
            " (",
            ent.type,
            ")"
          ] }, ent.id)) })
        ] }, comm.id)) })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-card-title", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { children: "\u67A2\u7EBD\u6865\u6881 & Graphiti \u65F6\u5E8F\u51B2\u7A81\u96F7\u8FBE" }) }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-scroll kg-list", children: [
        insights?.top_hubs?.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { style: { fontWeight: 600 }, children: "PageRank \u6838\u5FC3\u67A2\u7EBD" }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-row", children: insights.top_hubs.slice(0, 6).map((hub) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("button", { type: "button", className: "kg-btn", onClick: () => onFocusEntity?.(hub.name), children: [
            hub.name,
            " \xB7 d=",
            hub.degree
          ] }, hub.id)) })
        ] }),
        insights?.bridge_entities?.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { style: { fontWeight: 600 }, children: "\u8DE8\u793E\u533A\u6865\u6881\u5B9E\u4F53" }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-row", children: insights.bridge_entities.slice(0, 6).map((b) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("button", { type: "button", className: "kg-btn", onClick: () => onFocusEntity?.(b.name), children: [
            b.name,
            "\uFF08\u8FDE ",
            b.bridge_span,
            " \u793E\u533A\uFF09"
          ] }, b.id)) })
        ] }),
        evolution && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-item active", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { style: { fontWeight: 600 }, children: "\u65F6\u5E8F\u6F14\u5316\u4E0E\u4E8B\u5B9E\u51B2\u7A81\u96F7\u8FBE" }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "kg-badge added", children: [
              "+",
              evolution.emerged_entities?.length || 0,
              " \u65B0\u589E\u5B9E\u4F53"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "kg-badge removed", children: [
              "-",
              evolution.retired_entities?.length || 0,
              " \u9000\u573A\u5B9E\u4F53"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "kg-badge alert", children: [
              evolution.fact_conflicts?.length || 0,
              " \u51B2\u7A81/\u6F02\u79FB"
            ] })
          ] }),
          !evolution.fact_conflicts || evolution.fact_conflicts.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "kg-muted", children: "\u5F53\u524D\u57FA\u7EBF\u4E0E\u5B9E\u65F6\u56FE\u8C31\u95F4\u672A\u68C0\u6D4B\u5230\u5173\u7CFB\u53D8\u66F4\u6216\u76EE\u6807\u6F02\u79FB\u3002" }) : evolution.fact_conflicts.map((c, idx) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "kg-code", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: `kg-badge ${c.severity === "high" ? "removed" : "alert"}`, children: c.kind }),
            " ",
            c.description
          ] }, idx))
        ] })
      ] })
    ] })
  ] });
}

// src/client/components/KGraphWorkbench.jsx
var import_jsx_runtime7 = require("react/jsx-runtime");
var TABS = [
  { id: "graph2d", label: "2D \u56FE\u8C31\u4E0E\u8BC1\u636E" },
  { id: "insights", label: "\u56FE\u8C31\u6D1E\u5BDF \xB7 GraphRAG" },
  { id: "graph3d", label: "3D \u5B9E\u4F53\u56FE\u8C31" },
  { id: "path", label: "\u8DEF\u5F84\u5206\u6790" },
  { id: "research", label: "\u5168\u7F51\u7814\u7A76\u4E0E\u65F6\u95F4\u8F74" },
  { id: "intelligence", label: "\u56E2\u961F\u8BB0\u5FC6\u4E0E\u60C5\u62A5\u5927\u5C4F" }
];
function KGraphWorkbench({ compact = false, onSendToChat }) {
  const [activeTab, setActiveTab] = (0, import_react7.useState)("graph2d");
  const [health, setHealth] = (0, import_react7.useState)(null);
  const [config, setConfig] = (0, import_react7.useState)({ baseUrl: "http://127.0.0.1:5050", hasCredentials: false, authMode: "none" });
  const [showSettings, setShowSettings] = (0, import_react7.useState)(false);
  const [baseUrlInput, setBaseUrlInput] = (0, import_react7.useState)("http://127.0.0.1:5050");
  const [apiKeyInput, setApiKeyInput] = (0, import_react7.useState)("");
  const [usernameInput, setUsernameInput] = (0, import_react7.useState)("");
  const [passwordInput, setPasswordInput] = (0, import_react7.useState)("");
  const [savingSettings, setSavingSettings] = (0, import_react7.useState)(false);
  const [kbs, setKbs] = (0, import_react7.useState)([]);
  const [alerts, setAlerts] = (0, import_react7.useState)({});
  const [selectedKbId, setSelectedKbId] = (0, import_react7.useState)("");
  const [nodeFilter, setNodeFilter] = (0, import_react7.useState)("*");
  const [graph, setGraph] = (0, import_react7.useState)({ nodes: [], edges: [] });
  const [selectedItem, setSelectedItem] = (0, import_react7.useState)(null);
  const [itemEvidence, setItemEvidence] = (0, import_react7.useState)([]);
  const [loading, setLoading] = (0, import_react7.useState)(false);
  const [error, setError] = (0, import_react7.useState)("");
  const loadBootstrap = (0, import_react7.useCallback)(async () => {
    setError("");
    try {
      const h = await kgraphApi.checkHealth();
      setHealth(h);
      if (h?.config) {
        setConfig(h.config);
        setBaseUrlInput(h.config.baseUrl || "http://127.0.0.1:5050");
        setUsernameInput(h.config.username || "");
      }
      if (!h?.reachable || !h?.config?.hasCredentials) {
        setShowSettings(true);
        return;
      }
      const [graphListRes, alertRes] = await Promise.all([
        kgraphApi.listGraphs().catch(() => null),
        kgraphApi.getResearchAlerts().catch(() => null)
      ]);
      let items = Array.isArray(graphListRes?.data) ? graphListRes.data : [];
      if (items.length === 0) {
        const kbFallback = await kgraphApi.listKbs().catch(() => null);
        const list = Array.isArray(kbFallback) ? kbFallback : kbFallback?.knowledge_bases || [];
        items = list.map((kb) => ({ id: kb.kb_id || kb.id, name: kb.name, description: kb.description }));
      }
      setKbs(items);
      if (alertRes && typeof alertRes === "object") {
        const map = {};
        if (Array.isArray(alertRes.items) || Array.isArray(alertRes)) {
          const arr = Array.isArray(alertRes.items) ? alertRes.items : alertRes;
          for (const a of arr) {
            if (a?.kb_id) map[a.kb_id] = Number(a.unread || a.count || 0);
          }
        } else {
          for (const [kbKey, count] of Object.entries(alertRes)) {
            if (typeof count === "number") map[kbKey] = count;
          }
        }
        setAlerts(map);
      }
      if (items.length > 0 && !selectedKbId) {
        setSelectedKbId(items[0].id);
      }
    } catch (err) {
      setError(err.message);
    }
  }, [selectedKbId]);
  (0, import_react7.useEffect)(() => {
    loadBootstrap();
  }, [loadBootstrap]);
  const loadSubgraph = (0, import_react7.useCallback)(async () => {
    if (!selectedKbId) return;
    setLoading(true);
    setError("");
    try {
      const res = await kgraphApi.getSubgraph({
        kb_id: selectedKbId,
        node_label: nodeFilter.trim() || "*",
        max_depth: 2,
        max_nodes: 120,
        exclude_chunk: true
      });
      setGraph(normalizeGraphPayload(res));
      setSelectedItem(null);
      setItemEvidence([]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [selectedKbId, nodeFilter]);
  (0, import_react7.useEffect)(() => {
    if (selectedKbId) {
      loadSubgraph();
    }
  }, [selectedKbId, loadSubgraph]);
  const inspectRecord = async (kind, item) => {
    setSelectedItem({ kind, item });
    setItemEvidence([]);
    if (!selectedKbId || !item?.recordId) return;
    try {
      const res = await kgraphApi.getEvidence({
        kb_id: selectedKbId,
        kind: item.recordKind || kind,
        record_id: item.recordId,
        limit: 6
      });
      setItemEvidence(res?.items || []);
    } catch {
      setItemEvidence([]);
    }
  };
  const handleSaveApiKey = async () => {
    setSavingSettings(true);
    setError("");
    try {
      const updated = await kgraphApi.updateConfig({
        baseUrl: baseUrlInput.trim(),
        ...apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}
      });
      setConfig(updated);
      setApiKeyInput("");
      setShowSettings(false);
      await loadBootstrap();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingSettings(false);
    }
  };
  const handlePasswordLogin = async () => {
    setSavingSettings(true);
    setError("");
    try {
      const updated = await kgraphApi.login({
        baseUrl: baseUrlInput.trim(),
        username: usernameInput.trim(),
        password: passwordInput
      });
      setConfig(updated);
      setPasswordInput("");
      setShowSettings(false);
      await loadBootstrap();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingSettings(false);
    }
  };
  const totalAlerts = Object.values(alerts).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const dotClass = health?.reachable ? config.hasCredentials ? "ok" : "warn" : "err";
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: `kg-root ${compact ? "compact" : ""}`, children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-header", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-brand", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "kg-brand-badge", children: "K" }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { children: "k-graph-saas \xB7 \u77E5\u8BC6\u56FE\u8C31\u5DE5\u4F5C\u7AD9" }),
        totalAlerts > 0 && /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "kg-badge alert", children: [
          totalAlerts,
          " \u6761\u53D8\u5316"
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-controls", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "select",
          {
            className: "kg-select",
            value: selectedKbId,
            onChange: (e) => setSelectedKbId(e.target.value),
            disabled: kbs.length === 0,
            children: kbs.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("option", { value: "", children: "\u6682\u65E0\u53EF\u7528\u56FE\u8C31\u77E5\u8BC6\u5E93" }) : kbs.map((kb) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("option", { value: kb.id, children: [
              kb.name,
              alerts[kb.id] ? ` (${alerts[kb.id]} \u6761\u53D8\u5316)` : ""
            ] }, kb.id))
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("button", { type: "button", className: "kg-status-pill", onClick: () => setShowSettings((s) => !s), children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: `kg-dot ${dotClass}` }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { children: health?.reachable ? config.hasCredentials ? `\u5DF2\u8FDE\u63A5 (${config.authMode === "api_key" ? "API Key" : "JWT"})` : "\u672A\u9274\u6743" : "\u672A\u8FDE\u63A5\u540E\u7AEF" })
        ] })
      ] })
    ] }),
    showSettings && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: { padding: "10px 14px", borderBottom: "1px solid var(--kg-border)", background: "var(--kg-surface)" }, children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-drawer", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("label", { children: "k-graph-saas \u540E\u7AEF\u5730\u5740\uFF08\u7531 Host \u4EE3\u7406\u8F6C\u53D1\uFF09" }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "input",
          {
            className: "kg-input",
            value: baseUrlInput,
            onChange: (e) => setBaseUrlInput(e.target.value),
            placeholder: "http://127.0.0.1:5050"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "kg-muted", children: [
          "\u5F53\u524D\u51ED\u636E\uFF1A",
          config.hasCredentials ? config.maskedCredential : "\u672A\u914D\u7F6E"
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("label", { children: "\u65B9\u5F0F 1\uFF1AFull API Key\uFF08\u63A8\u8350 \xB7 \u4EC5\u4FDD\u5B58\u5728 dsh Host \u672C\u5730\uFF09" }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "input",
          {
            className: "kg-input",
            type: "password",
            value: apiKeyInput,
            onChange: (e) => setApiKeyInput(e.target.value),
            placeholder: "yxkey_..."
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "kg-btn primary", disabled: savingSettings, onClick: handleSaveApiKey, children: "\u4FDD\u5B58\u5730\u5740\u4E0E API Key" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("label", { children: "\u65B9\u5F0F 2\uFF1A\u7BA1\u7406\u5458\u8D26\u53F7\u767B\u5F55\u6362\u53D6 JWT" }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
            "input",
            {
              className: "kg-input",
              style: { flex: 1 },
              value: usernameInput,
              onChange: (e) => setUsernameInput(e.target.value),
              placeholder: "\u7528\u6237\u540D"
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
            "input",
            {
              className: "kg-input",
              type: "password",
              style: { flex: 1 },
              value: passwordInput,
              onChange: (e) => setPasswordInput(e.target.value),
              placeholder: "\u5BC6\u7801"
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "button",
          {
            type: "button",
            className: "kg-btn",
            disabled: savingSettings || !usernameInput.trim() || !passwordInput,
            onClick: handlePasswordLogin,
            children: "\u767B\u5F55\u5E76\u8FDE\u63A5"
          }
        )
      ] })
    ] }) }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "kg-tabs", children: TABS.map((tab) => /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
      "button",
      {
        type: "button",
        className: `kg-tab ${activeTab === tab.id ? "active" : ""}`,
        onClick: () => setActiveTab(tab.id),
        children: tab.label
      },
      tab.id
    )) }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-body", children: [
      error && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "kg-banner error", children: error }),
      activeTab === "graph2d" && /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-split", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 10, minHeight: 0 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
              "input",
              {
                className: "kg-input",
                style: { flex: 1 },
                value: nodeFilter,
                onChange: (e) => setNodeFilter(e.target.value),
                placeholder: "\u6309\u5B9E\u4F53\u5173\u952E\u8BCD\u8FC7\u6EE4\uFF08* \u8868\u793A\u5168\u666F\uFF09"
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "kg-btn primary", disabled: !selectedKbId || loading, onClick: loadSubgraph, children: loading ? "\u52A0\u8F7D\u4E2D\u2026" : "\u67E5\u8BE2\u5B50\u56FE" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
            GraphCanvas2D,
            {
              graph,
              selectedId: selectedItem?.item?.id || null,
              onSelectNode: (node) => inspectRecord("entity", node),
              onSelectEdge: (edge) => inspectRecord("triple", edge)
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "kg-card-title", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { children: "\u5B9E\u4F53 / \u5173\u7CFB\u8BE6\u60C5\u4E0E\u539F\u6587\u8BC1\u636E" }) }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-scroll kg-list", children: [
            !selectedItem && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "kg-muted", children: "\u70B9\u51FB\u5DE6\u4FA7 2D \u56FE\u8C31\u4E2D\u7684\u4EFB\u610F\u5B9E\u4F53\u6216\u5173\u7CFB\uFF0C\u67E5\u770B\u5C5E\u6027\u4E0E\u53EF\u6EAF\u6E90\u6587\u6863\u5206\u5757\u3002" }),
            selectedItem && /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-item active", children: [
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: { fontWeight: 600 }, children: selectedItem.kind === "entity" ? selectedItem.item.name : selectedItem.item.label }),
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "kg-muted", children: selectedItem.kind === "entity" ? `\u7C7B\u578B\uFF1A${selectedItem.item.type} \xB7 ID\uFF1A${selectedItem.item.entityId}` : `\u5173\u7CFB ID\uFF1A${selectedItem.item.recordId}` }),
              selectedItem.item.description && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { children: selectedItem.item.description }),
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
                "button",
                {
                  type: "button",
                  className: "kg-btn",
                  onClick: () => onSendToChat?.(
                    `\u8BF7\u7528 kgraph_evidence \u548C kgraph_query_kb \u6DF1\u5165\u6838\u67E5\u77E5\u8BC6\u5E93 \`${selectedKbId}\` \u4E2D\u5B9E\u4F53/\u5173\u7CFB\u300C${selectedItem.item.name || selectedItem.item.label}\u300D(id=${selectedItem.item.recordId}) \u7684\u5168\u90E8\u6765\u6E90\u6587\u6863\u4E0E\u4E0A\u4E0B\u6587\u3002`
                  ),
                  children: "\u5728 dsh \u5BF9\u8BDD\u4E2D\u8FFD\u95EE"
                }
              )
            ] }),
            itemEvidence.map((ev, idx) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "kg-code", children: [
              /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { fontWeight: 600 }, children: [
                ev.filename || ev.file_id,
                " \xB7 chunk #",
                ev.chunk_index ?? 0
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: { marginTop: 4 }, children: String(ev.content || ev.excerpt || "").slice(0, 360) })
            ] }, ev.chunk_id || idx))
          ] })
        ] })
      ] }),
      activeTab === "insights" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
        GraphInsightsView,
        {
          kbId: selectedKbId,
          onFocusEntity: (name) => {
            setNodeFilter(name);
            setActiveTab("graph2d");
          },
          onSendToChat
        }
      ),
      activeTab === "graph3d" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
        GraphCanvas3D,
        {
          graph,
          selectedId: selectedItem?.item?.id || null,
          onSelectNode: (node) => inspectRecord("entity", node)
        }
      ),
      activeTab === "path" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(PathAnalyzerView, { kbId: selectedKbId, graph, onSendToChat }),
      activeTab === "research" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
        ResearchHubView,
        {
          kbId: selectedKbId,
          onTopicCreated: (newKbId) => {
            loadBootstrap();
            if (newKbId) setSelectedKbId(newKbId);
          }
        }
      ),
      activeTab === "intelligence" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(IntelligenceView, { kbId: selectedKbId, fallbackGraph: graph })
    ] })
  ] });
}

// src/client/index.jsx
var import_jsx_runtime8 = require("react/jsx-runtime");
var PANEL_ID = "kgraph-studio";
var RIGHT_TAB_ID = "@k-graph-saas/dsh-plugin";
var RIGHT_TAB_KIND = "kgraph";
function KGraphMark({ size = 16, className }) {
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      className,
      "aria-hidden": "true",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("circle", { cx: "6.5", cy: "5.5", r: "2.3", stroke: "currentColor", strokeWidth: "1.8" }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("circle", { cx: "6.5", cy: "18.5", r: "2.3", stroke: "currentColor", strokeWidth: "1.8" }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("circle", { cx: "17.5", cy: "6.5", r: "2.3", stroke: "currentColor", strokeWidth: "1.8" }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("circle", { cx: "17.5", cy: "17.5", r: "2.3", stroke: "currentColor", strokeWidth: "1.8" }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("path", { d: "M6.5 7.8V16.2M8.4 12L15.6 7.8M8.4 12L15.6 16.2", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round" })
      ]
    }
  );
}
function SidebarPanelIcon({ size = 16 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(KGraphMark, { size });
}
function KGraphMainPage({ startChat }) {
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(KGraphWorkbench, { compact: false, onSendToChat: startChat });
}
function KGraphSidebarTab({ startChat }) {
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(KGraphWorkbench, { compact: true, onSendToChat: startChat });
}
function KGraphSidebarTabTitle() {
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(KGraphMark, { size: 14, className: "kg-tab-icon" }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { children: "\u77E5\u8BC6\u56FE\u8C31" })
  ] });
}
var inject = ["slots"];
function apply(ctx) {
  const startChat = (prompt) => {
    const workspace = ctx.get?.("uiWorkspace");
    if (workspace && typeof workspace.startSession === "function") {
      workspace.startSession(void 0, { prompt, whenDraftExists: "append" });
    }
  };
  ctx.effect(
    () => ctx.slots.inject(
      "main",
      () => ctx.slots.register(
        {
          name: "main",
          key: PANEL_ID,
          inject: () => ({ startChat })
        },
        KGraphMainPage
      )
    ),
    "k-graph-saas: main panel"
  );
  ctx.effect(
    () => ctx.slots.inject(
      "sidebar.panellist",
      () => ctx.slots.register(
        {
          name: "sidebar.panellist",
          id: PANEL_ID,
          order: 25,
          label: () => "\u77E5\u8BC6\u56FE\u8C31"
        },
        SidebarPanelIcon
      )
    ),
    "k-graph-saas: sidebar nav entry"
  );
  ctx.inject(["sidebarRightTabs"], (scope) => {
    scope.effect(
      () => scope.sidebarRightTabs.register({
        id: RIGHT_TAB_ID,
        kind: RIGHT_TAB_KIND,
        multiple: false,
        priority: "builtin",
        title: () => "\u77E5\u8BC6\u56FE\u8C31",
        guide: [
          {
            id: "open-kgraph",
            order: 45,
            title: () => "\u77E5\u8BC6\u56FE\u8C31\u4E0E\u60C5\u62A5\u9762\u677F",
            description: () => "\u5728\u5BF9\u8BDD\u53F3\u4FA7\u505C\u9760\u67E5\u770B k-graph-saas 2D/3D \u5B9E\u4F53\u56FE\u8C31\u3001\u8DEF\u5F84\u8BC1\u636E\u94FE\u4E0E\u4E13\u9898\u7814\u7A76\u3002",
            icon: KGraphMark
          }
        ]
      }),
      "k-graph-saas: right sidebar tab definition"
    );
    scope.effect(
      () => scope.slots.inject(
        "sidebar.right.pane.tab",
        () => scope.slots.register(
          {
            name: "sidebar.right.pane.tab",
            key: RIGHT_TAB_ID,
            inject: () => ({ startChat })
          },
          KGraphSidebarTab
        )
      ),
      "k-graph-saas: right sidebar tab body"
    );
    scope.effect(
      () => scope.slots.inject(
        "sidebar.right.pane.tab.title",
        () => scope.slots.register(
          {
            name: "sidebar.right.pane.tab.title",
            key: RIGHT_TAB_ID
          },
          KGraphSidebarTabTitle
        )
      ),
      "k-graph-saas: right sidebar tab title"
    );
  });
}

    return module.exports;
  },
  meta: () => ({
    stylesheets: {
      "src/client/styles.css": {
        text: () => ".kg-root {\n  --kg-bg: var(--dsw-alias-bg-base, #0f1117);\n  --kg-surface: var(--dsw-alias-bg-layer-1, #171a23);\n  --kg-surface-2: var(--dsw-alias-bg-layer-2, #1f2432);\n  --kg-border: var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.22));\n  --kg-text: var(--dsw-alias-label-primary, #f1f5f9);\n  --kg-muted: var(--dsw-alias-label-secondary, #94a3b8);\n  --kg-accent: #5b6cff;\n  --kg-cyan: #06b6d4;\n  --kg-violet: #8b5cf6;\n  --kg-green: #10b981;\n  --kg-amber: #f59e0b;\n  --kg-red: #ef4444;\n  display: flex;\n  flex-direction: column;\n  height: 100%;\n  min-height: 0;\n  width: 100%;\n  background: var(--kg-bg);\n  color: var(--kg-text);\n  font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, \"PingFang SC\", \"Hiragino Sans GB\", sans-serif;\n  font-size: 13px;\n  line-height: 1.5;\n  overflow: hidden;\n}\n\n.kg-root * {\n  box-sizing: border-box;\n}\n\n.kg-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 10px 14px;\n  border-bottom: 1px solid var(--kg-border);\n  background: var(--kg-surface);\n  flex-wrap: wrap;\n}\n\n.kg-brand {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  font-weight: 600;\n  font-size: 14px;\n  letter-spacing: -0.01em;\n}\n\n.kg-brand-badge {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 24px;\n  height: 24px;\n  border-radius: 7px;\n  background: linear-gradient(135deg, #4f46e5, #06b6d4);\n  color: #fff;\n  font-weight: 700;\n  font-size: 12px;\n}\n\n.kg-controls {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n.kg-status-pill {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  padding: 4px 10px;\n  border-radius: 999px;\n  border: 1px solid var(--kg-border);\n  background: var(--kg-surface-2);\n  color: var(--kg-text);\n  font-size: 12px;\n  cursor: pointer;\n}\n\n.kg-dot {\n  width: 8px;\n  height: 8px;\n  border-radius: 50%;\n  background: var(--kg-muted);\n}\n.kg-dot.ok { background: var(--kg-green); box-shadow: 0 0 8px rgba(16, 185, 129, 0.6); }\n.kg-dot.warn { background: var(--kg-amber); }\n.kg-dot.err { background: var(--kg-red); }\n\n.kg-tabs {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n  padding: 6px 14px;\n  border-bottom: 1px solid var(--kg-border);\n  background: var(--kg-surface);\n  overflow-x: auto;\n}\n\n.kg-tab {\n  border: 1px solid transparent;\n  background: transparent;\n  color: var(--kg-muted);\n  padding: 5px 11px;\n  border-radius: 8px;\n  cursor: pointer;\n  font-size: 12px;\n  font-weight: 500;\n  white-space: nowrap;\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  transition: background 0.15s, color 0.15s, border-color 0.15s;\n}\n\n.kg-tab:hover {\n  color: var(--kg-text);\n  background: var(--kg-surface-2);\n}\n\n.kg-tab.active {\n  color: var(--kg-text);\n  background: rgba(91, 108, 255, 0.16);\n  border-color: rgba(91, 108, 255, 0.45);\n}\n\n.kg-badge {\n  display: inline-flex;\n  align-items: center;\n  padding: 1px 6px;\n  border-radius: 999px;\n  font-size: 11px;\n  font-weight: 600;\n  background: rgba(91, 108, 255, 0.2);\n  color: #a5b4fc;\n}\n\n.kg-badge.alert { background: rgba(245, 158, 11, 0.2); color: #fbbf24; }\n.kg-badge.added { background: rgba(16, 185, 129, 0.18); color: #34d399; }\n.kg-badge.removed { background: rgba(239, 68, 68, 0.18); color: #f87171; }\n\n.kg-body {\n  flex: 1;\n  min-height: 0;\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n  padding: 12px 14px;\n  gap: 12px;\n}\n\n.kg-split {\n  flex: 1;\n  min-height: 0;\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) 320px;\n  gap: 12px;\n}\n\n.kg-root.compact .kg-split {\n  grid-template-columns: minmax(0, 1fr);\n  overflow-y: auto;\n}\n\n.kg-card {\n  background: var(--kg-surface);\n  border: 1px solid var(--kg-border);\n  border-radius: 10px;\n  padding: 12px;\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  min-height: 0;\n}\n\n.kg-card-title {\n  font-weight: 600;\n  font-size: 13px;\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n}\n\n.kg-scroll {\n  overflow-y: auto;\n  min-height: 0;\n  flex: 1;\n}\n\n.kg-row {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n.kg-input,\n.kg-select,\n.kg-textarea {\n  background: var(--kg-surface-2);\n  border: 1px solid var(--kg-border);\n  color: var(--kg-text);\n  border-radius: 7px;\n  padding: 5px 9px;\n  font-size: 12px;\n  outline: none;\n}\n\n.kg-input:focus,\n.kg-select:focus,\n.kg-textarea:focus {\n  border-color: var(--kg-accent);\n}\n\n.kg-textarea {\n  width: 100%;\n  resize: vertical;\n  min-height: 60px;\n  font-family: inherit;\n}\n\n.kg-btn {\n  border: 1px solid var(--kg-border);\n  background: var(--kg-surface-2);\n  color: var(--kg-text);\n  border-radius: 7px;\n  padding: 5px 10px;\n  font-size: 12px;\n  font-weight: 500;\n  cursor: pointer;\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  transition: opacity 0.15s, border-color 0.15s, background 0.15s;\n}\n\n.kg-btn:hover:not(:disabled) {\n  border-color: var(--kg-accent);\n}\n\n.kg-btn:disabled {\n  opacity: 0.45;\n  cursor: not-allowed;\n}\n\n.kg-btn.primary {\n  background: linear-gradient(135deg, #4f46e5, #0891b2);\n  border-color: transparent;\n  color: #ffffff;\n}\n\n.kg-btn.danger {\n  border-color: rgba(239, 68, 68, 0.45);\n  color: #fca5a5;\n}\n\n.kg-canvas-wrap {\n  position: relative;\n  flex: 1;\n  min-height: 340px;\n  border-radius: 10px;\n  border: 1px solid var(--kg-border);\n  background: radial-gradient(circle at 25% 20%, rgba(79, 70, 229, 0.14), transparent 55%),\n              radial-gradient(circle at 80% 78%, rgba(6, 182, 212, 0.11), transparent 50%),\n              var(--kg-bg);\n  overflow: hidden;\n}\n\n.kg-canvas-toolbar {\n  position: absolute;\n  left: 10px;\n  bottom: 10px;\n  display: flex;\n  gap: 6px;\n  z-index: 4;\n}\n\n.kg-canvas-stats {\n  position: absolute;\n  top: 10px;\n  left: 10px;\n  padding: 4px 9px;\n  border-radius: 8px;\n  background: rgba(15, 17, 23, 0.72);\n  border: 1px solid var(--kg-border);\n  font-size: 11px;\n  color: var(--kg-muted);\n  backdrop-filter: blur(6px);\n  z-index: 4;\n}\n\n.kg-list {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n\n.kg-item {\n  border: 1px solid var(--kg-border);\n  background: var(--kg-surface-2);\n  border-radius: 8px;\n  padding: 9px 10px;\n  display: flex;\n  flex-direction: column;\n  gap: 5px;\n}\n\n.kg-item.active {\n  border-color: var(--kg-accent);\n  box-shadow: 0 0 0 1px rgba(91, 108, 255, 0.35);\n}\n\n.kg-muted {\n  color: var(--kg-muted);\n  font-size: 12px;\n}\n\n.kg-code {\n  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;\n  font-size: 11.5px;\n  background: rgba(0, 0, 0, 0.25);\n  border: 1px solid var(--kg-border);\n  border-radius: 7px;\n  padding: 8px;\n  white-space: pre-wrap;\n  word-break: break-word;\n  overflow-x: auto;\n}\n\n.kg-diff-add { color: #34d399; background: rgba(16, 185, 129, 0.12); display: block; padding: 0 4px; }\n.kg-diff-del { color: #f87171; background: rgba(239, 68, 68, 0.12); display: block; padding: 0 4px; }\n.kg-diff-ctx { color: var(--kg-muted); display: block; padding: 0 4px; }\n\n.kg-banner {\n  padding: 8px 12px;\n  border-radius: 8px;\n  font-size: 12px;\n  border: 1px solid var(--kg-border);\n  background: rgba(91, 108, 255, 0.1);\n}\n\n.kg-banner.error {\n  border-color: rgba(239, 68, 68, 0.5);\n  background: rgba(239, 68, 68, 0.12);\n  color: #fecaca;\n}\n\n.kg-drawer {\n  border: 1px solid var(--kg-border);\n  background: var(--kg-surface-2);\n  border-radius: 10px;\n  padding: 12px;\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));\n  gap: 10px;\n}\n\n.kg-field {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n}\n\n.kg-field label {\n  font-size: 11px;\n  color: var(--kg-muted);\n}\n\n.kg-tab-icon {\n  width: 14px;\n  height: 14px;\n  margin-right: 5px;\n  vertical-align: -2px;\n}\n"
      }
    }
  })
});
