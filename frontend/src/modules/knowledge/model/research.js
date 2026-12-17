/** 界面传给 API 的域名列表仅限简单域名，实际检查仍由后端负责。 */
export function researchQuery(form) {
  const sites = [...new Set(form.sites.trim().toLowerCase().split(/[,，;\s]+/).filter(Boolean))]
  if (sites.length > 8 || sites.some(site => !/^[a-z0-9.-]+\.[a-z0-9-]+$/i.test(site))) {
    throw new Error('请输入最多 8 个域名，用逗号分隔，不要包含协议与路径。')
  }
  return { query: form.query.trim(), count: Number(form.count), time_range: form.timeRange || null, sites }
}

export function localTime(date) {
  if (!date) return '—'
  return new Date(date).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

export const intervals = [
  { value: 0, label: '仅手动' }, { value: 1, label: '每小时' }, { value: 6, label: '每 6 小时' },
  { value: 24, label: '每天' }, { value: 168, label: '每周' }
]

export function statusText(value) {
  return ({
    success: '已完成', pending: '等待中', running: '处理中', failed: '未完成', cancelled: '已取消',
    parsed: '已保存 · 待入库', indexing: '入库中', indexed: '已入库', error_indexing: '入库失败',
    uploaded: '已上传', expired: '记录已清理', done: '已入库'
  })[value] || value || '暂无文件'
}

export function activeRuns(state) {
  return Boolean(state?.runs?.some(r => ['pending', 'running'].includes(r.status)) ||
    state?.sources?.some(s => s.file_status === 'indexing'))
}

/** 提取来源文件与索引状态的稳定签名，供文件管理页在发布或终态变化后回读。 */
export function sourceFilesSignature(state) {
  if (!Array.isArray(state?.sources)) return ''
  return state.sources
    .map(s => `${s.id}:${s.revision}:${s.file_id || ''}:${s.file_status || ''}`)
    .sort()
    .join('|')
}

/** 比较行序列。限制 LCS 矩阵尺寸，长文只标出中间变化段，不推断最小编辑。 */
export function textDiff(before, after) {
  const left = before.split('\n')
  const right = after.split('\n')
  let first = 0
  let a = left.length
  let b = right.length
  while (first < a && first < b && left[first] === right[first]) first++
  while (a > first && b > first && left[a - 1] === right[b - 1]) { a--; b-- }
  const compact = (a - first + 1) * (b - first + 1) > 300000 || a - first + b - first > 5000
  const rows = []
  const push = (kind, text) => rows.push({ kind, text })
  if (first > 0) push('same', left.slice(0, first).join('\n'))
  if (compact) {
    if (a > first) push('remove', left.slice(first, a).join('\n'))
    if (b > first) push('add', right.slice(first, b).join('\n'))
  } else {
    const dp = Array.from({ length: a - first + 1 }, () => new Uint16Array(b - first + 1))
    const x = left.slice(first, a)
    const y = right.slice(first, b)
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) {
        dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { push('same', x[i++]); j++ }
      else if (i < x.length && (j === y.length || dp[i + 1][j] >= dp[i][j + 1])) push('remove', x[i++])
      else push('add', y[j++])
    }
  }
  if (a < left.length) push('same', left.slice(a).join('\n'))
  return { rows, compact }
}

/** 图谱按稳定业务 ID 而不是坐标或名字比较。 */
export function frameDiff(previous, current) {
  const compare = key => {
    const before = new Map(previous[key].map(item => [item.id, item]))
    const after = new Map(current[key].map(item => [item.id, item]))
    return {
      added: current[key].filter(item => !before.has(item.id)),
      removed: previous[key].filter(item => !after.has(item.id))
    }
  }
  return { nodes: compare('nodes'), edges: compare('edges') }
}
