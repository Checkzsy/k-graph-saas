import { apiGet, apiPost, apiPut, apiDelete, buildQuery } from './base'

const base = '/api/knowledge/research'
const segment = encodeURIComponent
const url = kb => base + '/' + segment(kb)
const options = signal => ({ signal, cache: 'no-store' })

/** 研究结果不在客户端跨知识库缓存。写操作只在页面明确触发。 */
export const researchApi = {
  alerts: signal => apiGet(base + '/alerts', options(signal)),
  hubOverview: signal => apiGet(base + '/hub/overview', options(signal)),
  hubGraph: (ids, signal) => {
    const query = new URLSearchParams()
    ids.forEach(id => query.append('kb_ids', id))
    return apiGet(base + '/hub/graph?' + query, options(signal))
  },
  compareFrames: (kb, baseline, target, signal) => apiGet(url(kb) + '/evolution?' + buildQuery({
    baseline_frame_id: baseline, target_frame_id: target, include_graph: true
  }), options(signal)),
  hubMemories: (params, signal) => {
    const query = buildQuery(params || {})
    return apiGet(base + '/hub/memories' + (query ? '?' + query : ''), options(signal))
  },
  impact: (kb, revisionId, signal) => apiGet(url(kb) + '/impact/' + segment(revisionId), options(signal)),
  create: (data, signal) => apiPost(base + '/topics', data, options(signal)),
  state: (kb, signal) => apiGet(url(kb), options(signal)),
  search: (kb, data, signal) => apiPost(url(kb) + '/search', data, options(signal)),
  subscribe: (kb, data, signal) => apiPost(url(kb) + '/sources', data, options(signal)),
  schedule: (kb, id, hours, signal) => apiPut(url(kb) + '/sources/' + segment(id), { interval_hours: hours }, options(signal)),
  refresh: (kb, id, signal) => apiPost(url(kb) + '/sources/' + segment(id) + '/check', {}, options(signal)),
  removeSource: (kb, id, signal) => apiDelete(url(kb) + '/sources/' + segment(id), options(signal)),
  read: (kb, through, signal) => apiPost(url(kb) + '/read?' + buildQuery({ through }), {}, options(signal)),
  history: (kb, source, before, signal) => apiGet(url(kb) + '/history?' + buildQuery({ source_id: source, before }), options(signal)),
  revision: (kb, id, signal) => apiGet(url(kb) + '/history/' + segment(id), options(signal)),
  team: (kb, data, signal) => apiPost(url(kb) + '/team', data, options(signal)),
  memory: (kb, data, signal) => data.id
    ? apiPut(url(kb) + '/memory/' + segment(data.id), { version: data.version, text: data.text }, options(signal))
    : apiPost(url(kb) + '/memory', { text: data.text }, options(signal)),
  removeMemory: (kb, note, signal) => apiDelete(url(kb) + '/memory/' + segment(note.id) + '?' + buildQuery({ version: note.version }), options(signal)),
  report: (kb, id, signal) => apiGet(url(kb) + '/reports/' + segment(id), options(signal)),
  async download(kb, id, fmt, signal) {
    const response = await apiGet(url(kb) + '/reports/' + segment(id) + '?' + buildQuery({ fmt }), options(signal), true, 'blob')
    return response.blob()
  },
  capture: (kb, title, signal) => apiPost(url(kb) + '/frames', { title }, options(signal)),
  earlierFrames: (kb, before, signal) => apiGet(url(kb) + '/frames/earlier?' + buildQuery({ before }), options(signal)),
  frame: (kb, id, signal) => apiGet(url(kb) + '/frames' + (id ? '/' + segment(id) : ''), options(signal)),
  evolution: (kb, baselineFrameId, signal) =>
    apiGet(
      url(kb) + '/evolution' + (baselineFrameId ? '?' + buildQuery({ baseline_frame_id: baselineFrameId }) : ''),
      options(signal)
    )
}
