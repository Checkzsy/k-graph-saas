import { apiGet, apiPost } from './base'

export const graphApi = {
  /** 只按已选图谱标识找来源；文件筛选必须一并传递。 */
  getEvidence(kbId, target, fileId, cursor, signal) {
    const query = new URLSearchParams({ ...target, kb_id: kbId, limit: '5' })
    if (cursor) query.set('cursor', cursor)
    if (fileId) query.set('file_id', fileId)
    return apiGet('/api/graph/evidence?' + query, { signal, cache: 'no-store' })
  },

  explainPath(kbId, steps, fileId, signal) {
    const query = new URLSearchParams({ kb_id: kbId })
    return apiPost('/api/graph/explain?' + query, { steps, file_id: fileId || null }, { signal })
  },

  /** 重新核验整条路径后导出原文，不触发模型。 */
  async downloadPath(kbId, steps, fileId, signal) {
    const query = new URLSearchParams({ kb_id: kbId })
    const response = await apiPost('/api/graph/path-report?' + query, { steps, file_id: fileId || null }, { signal }, true, 'blob')
    return response.blob()
  },

  /** 导出独立离线可交互的图谱路径故事 HTML 报告（含分步图解、证据卡片与打印 PDF 样式）。 */
  async downloadStory(kbId, steps, fileId, signal) {
    const query = new URLSearchParams({ kb_id: kbId })
    const response = await apiPost('/api/graph/story-report?' + query, { steps, file_id: fileId || null }, { signal }, true, 'blob')
    return response.blob()
  },

  getInsights(kbId, signal) {
    const query = new URLSearchParams({ kb_id: kbId })
    return apiGet('/api/graph/insights?' + query, { signal, cache: 'no-store' })
  },

  dualRetrieve(kbId, payload, signal) {
    const query = new URLSearchParams({ kb_id: kbId })
    return apiPost('/api/graph/dual-retrieve?' + query, payload, { signal, cache: 'no-store' })
  },

  getSubgraph: async (params) => {
    const {
      kb_id,
      file_id,
      node_label = '*',
      max_depth = 2,
      max_nodes = 100,
      exclude_chunk = false
    } = params

    if (!kb_id) {
      throw new Error('kb_id is required')
    }

    const queryParams = new URLSearchParams({
      kb_id,
      node_label,
      max_depth: max_depth.toString(),
      max_nodes: max_nodes.toString(),
      exclude_chunk: exclude_chunk.toString()
    })

    if (file_id) queryParams.set('file_id', file_id)

    return await apiGet(`/api/graph/subgraph?${queryParams.toString()}`, {}, true)
  }
}
