/**
 * Browser-side API client talking strictly to the dsh Host BFF proxy (`/api/kgraph/*`).
 * Credentials remain exclusively on the Host side.
 */

const PREFIX = '/api/kgraph';

async function requestJson(path, options = {}) {
  const url = `${PREFIX}${path}`;
  const headers = {
    accept: options.accept || 'application/json',
    ...(options.headers || {}),
  };
  let body;
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const response = await fetch(url, {
    method: options.method || 'GET',
    credentials: 'same-origin',
    headers,
    body,
  });
  const text = await response.text();
  let data = text;
  const ct = response.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const message = typeof data === 'object' && data !== null
      ? (data.message || data.detail?.detail || data.detail || `HTTP ${response.status}`)
      : (text || `HTTP ${response.status}`);
    const err = new Error(String(message));
    err.status = response.status;
    err.payload = data;
    throw err;
  }
  return data;
}

export const kgraphApi = {
  getConfig: () => requestJson('/_config'),
  updateConfig: (payload) => requestJson('/_config', { method: 'POST', body: payload }),
  login: (payload) => requestJson('/_login', { method: 'POST', body: payload }),
  checkHealth: () => requestJson('/_health'),

  listGraphs: () => requestJson('/graph/list'),
  listKbs: () => requestJson('/v1/knowledge/tools/list_kbs'),
  getSubgraph: ({ kb_id, node_label = '*', max_depth = 2, max_nodes = 120, exclude_chunk = true, file_id }) => {
    const params = new URLSearchParams({
      kb_id,
      node_label,
      max_depth: String(max_depth),
      max_nodes: String(max_nodes),
      exclude_chunk: String(exclude_chunk),
    });
    if (file_id) params.set('file_id', file_id);
    return requestJson(`/graph/subgraph?${params.toString()}`);
  },
  getGraphStats: (kb_id) => requestJson(`/graph/stats?kb_id=${encodeURIComponent(kb_id)}`),
  getGraphInsights: (kb_id) => requestJson(`/graph/insights?kb_id=${encodeURIComponent(kb_id)}`),
  dualRetrieve: (kb_id, payload) =>
    requestJson(`/graph/dual-retrieve?kb_id=${encodeURIComponent(kb_id)}`, { method: 'POST', body: payload }),
  getResearchEvolution: (kb_id, baseline_frame_id) => {
    const qs = baseline_frame_id ? `?baseline_frame_id=${encodeURIComponent(baseline_frame_id)}` : '';
    return requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/evolution${qs}`);
  },
  getEvidence: ({ kb_id, kind, record_id, limit = 8 }) => {
    const params = new URLSearchParams({ kb_id, kind, record_id, limit: String(limit) });
    return requestJson(`/graph/evidence?${params.toString()}`);
  },
  explainPath: (kb_id, payload) =>
    requestJson(`/graph/explain?kb_id=${encodeURIComponent(kb_id)}`, { method: 'POST', body: payload }),
  exportPathReport: (kb_id, payload) =>
    requestJson(`/graph/path-report?kb_id=${encodeURIComponent(kb_id)}`, {
      method: 'POST',
      body: payload,
      accept: 'text/markdown',
    }),

  getResearchAlerts: () => requestJson('/knowledge/research/alerts'),
  getResearchWorkspace: (kb_id) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}`),
  createResearchTopic: (payload) => requestJson('/knowledge/research/topics', { method: 'POST', body: payload }),
  submitResearchSearch: (kb_id, payload) =>
    requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/search`, { method: 'POST', body: payload }),
  subscribeSource: (kb_id, payload) =>
    requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/sources`, { method: 'POST', body: payload }),
  scheduleSource: (kb_id, source_id, interval_hours) =>
    requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/sources/${encodeURIComponent(source_id)}`, {
      method: 'PUT',
      body: { interval_hours },
    }),
  checkSourceNow: (kb_id, source_id) =>
    requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/sources/${encodeURIComponent(source_id)}/check`, {
      method: 'POST',
      body: {},
    }),
  removeSource: (kb_id, source_id) =>
    requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/sources/${encodeURIComponent(source_id)}`, {
      method: 'DELETE',
    }),
  getHistory: (kb_id, source_id) => {
    const qs = source_id ? `?source_id=${encodeURIComponent(source_id)}` : '';
    return requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/history${qs}`);
  },
  getRevision: (kb_id, revision_id) =>
    requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/history/${encodeURIComponent(revision_id)}`),
  markRead: (kb_id, through) =>
    requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/read?through=${encodeURIComponent(through)}`, {
      method: 'POST',
    }),
  addMemory: (kb_id, text) =>
    requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/memory`, { method: 'POST', body: { text } }),
  deleteMemory: (kb_id, note_id, version) =>
    requestJson(
      `/knowledge/research/${encodeURIComponent(kb_id)}/memory/${encodeURIComponent(note_id)}?version=${encodeURIComponent(version)}`,
      { method: 'DELETE' },
    ),
  runResearchTeam: (kb_id, payload) =>
    requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/team`, { method: 'POST', body: payload }),
  getReport: (kb_id, run_id, fmt) => {
    const qs = fmt ? `?fmt=${encodeURIComponent(fmt)}` : '';
    return requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/reports/${encodeURIComponent(run_id)}${qs}`, {
      accept: fmt === 'html' ? 'text/html' : fmt === 'md' ? 'text/markdown' : 'application/json',
    });
  },
  getCurrentFrame: (kb_id) => requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/frames`),
  captureFrame: (kb_id, title) =>
    requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/frames`, { method: 'POST', body: { title } }),
  getFrame: (kb_id, frame_id) =>
    requestJson(`/knowledge/research/${encodeURIComponent(kb_id)}/frames/${encodeURIComponent(frame_id)}`),
};
