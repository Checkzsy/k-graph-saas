import React, { useCallback, useEffect, useState } from 'react';
import { kgraphApi } from '../api.js';

const CADENCE_OPTIONS = [
  { value: 0, label: '仅手动' },
  { value: 1, label: '每 1 小时' },
  { value: 6, label: '每 6 小时' },
  { value: 24, label: '每 24 小时' },
  { value: 168, label: '每周' },
];

function buildLineDiff(prevText, nextText) {
  const oldLines = String(prevText || '').split('\n');
  const newLines = String(nextText || '').split('\n');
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
  return out.join('\n') || String(nextText || '(无内容)');
}

export function ResearchHubView({ kbId, onTopicCreated }) {
  const [workspace, setWorkspace] = useState(null);
  const [history, setHistory] = useState([]);
  const [selectedRev, setSelectedRev] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Topic creation / search form
  const [searchQuery, setSearchQuery] = useState('');
  const [topicName, setTopicName] = useState('');
  const [embedSpec, setEmbedSpec] = useState('');
  const [subscribeUrl, setSubscribeUrl] = useState('');
  const [intervalHours, setIntervalHours] = useState(24);

  const loadWorkspace = useCallback(async () => {
    if (!kbId) return;
    setLoading(true);
    setError('');
    try {
      const [ws, hist] = await Promise.all([
        kgraphApi.getResearchWorkspace(kbId),
        kgraphApi.getHistory(kbId).catch(() => ({ items: [] })),
      ]);
      setWorkspace(ws);
      setHistory(Array.isArray(hist?.items) ? hist.items : (Array.isArray(hist) ? hist : []));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [kbId]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleSupplementSearch = async () => {
    if (!kbId || !searchQuery.trim()) return;
    setError('');
    setNotice('');
    try {
      const res = await kgraphApi.submitResearchSearch(kbId, { query: searchQuery.trim(), count: 6 });
      setNotice(`已提交全网补充检索任务：${res?.job_id || '已入队'}`);
      setSearchQuery('');
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateTopic = async () => {
    if (!topicName.trim() || !searchQuery.trim() || !embedSpec.trim()) {
      setError('新建专题需要填写专题名、研究问题和 Milvus 嵌入模型标识（embedding_model_spec）。');
      return;
    }
    setError('');
    setNotice('');
    try {
      const res = await kgraphApi.createResearchTopic({
        name: topicName.trim(),
        query: searchQuery.trim(),
        embedding_model_spec: embedSpec.trim(),
        count: 6,
      });
      setNotice(`专题知识库已创建：${res?.kb_id || res?.id || ''}`);
      setTopicName('');
      setSearchQuery('');
      onTopicCreated?.(res?.kb_id || res?.id);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSubscribe = async () => {
    if (!kbId || !subscribeUrl.trim()) return;
    setError('');
    setNotice('');
    try {
      await kgraphApi.subscribeSource(kbId, { url: subscribeUrl.trim(), interval_hours: intervalHours });
      setSubscribeUrl('');
      setNotice('已添加公开网页并触发首次抓取检查。');
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCheckNow = async (sourceId) => {
    setError('');
    try {
      await kgraphApi.checkSourceNow(kbId, sourceId);
      setNotice('已触发手动正文变化检查。');
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRemoveSource = async (sourceId) => {
    setError('');
    try {
      await kgraphApi.removeSource(kbId, sourceId);
      setNotice('已移除无历史版本的失败/待采集来源并释放配额。');
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleOpenRevision = async (revId) => {
    setError('');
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
      setNotice('已确认当前变化提醒。');
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  const sources = workspace?.sources || [];

  return (
    <div className="kg-split">
      <div className="kg-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {error && <div className="kg-banner error">{error}</div>}
        {notice && <div className="kg-banner">{notice}</div>}

        <div className="kg-card">
          <div className="kg-card-title">
            <span>全网研究与网页订阅</span>
            <button type="button" className="kg-btn" onClick={loadWorkspace} disabled={loading}>
              {loading ? '刷新中…' : '刷新'}
            </button>
          </div>

          <div className="kg-row">
            <input
              className="kg-input"
              style={{ flex: 1, minWidth: 180 }}
              placeholder="输入全网研究问题（用于补充当前库或新建专题）"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <button type="button" className="kg-btn primary" disabled={!kbId || !searchQuery.trim()} onClick={handleSupplementSearch}>
              当前库全网补充
            </button>
          </div>

          <div className="kg-row">
            <input
              className="kg-input"
              placeholder="新专题名称"
              value={topicName}
              onChange={(e) => setTopicName(e.target.value)}
            />
            <input
              className="kg-input"
              style={{ flex: 1, minWidth: 180 }}
              placeholder="嵌入模型标识（如 siliconflow/BAAI/bge-m3）"
              value={embedSpec}
              onChange={(e) => setEmbedSpec(e.target.value)}
            />
            <button type="button" className="kg-btn" onClick={handleCreateTopic}>
              新建专题库
            </button>
          </div>

          <div className="kg-row">
            <input
              className="kg-input"
              style={{ flex: 1, minWidth: 200 }}
              placeholder="订阅公开网页 URL（https://...）"
              value={subscribeUrl}
              onChange={(e) => setSubscribeUrl(e.target.value)}
            />
            <select className="kg-select" value={intervalHours} onChange={(e) => setIntervalHours(Number(e.target.value))}>
              {CADENCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            <button type="button" className="kg-btn" disabled={!kbId || !subscribeUrl.trim()} onClick={handleSubscribe}>
              添加订阅
            </button>
          </div>
        </div>

        <div className="kg-card">
          <div className="kg-card-title">
            <span>监测来源 ({sources.length})</span>
            {(workspace?.unread ?? workspace?.unread_changes ?? 0) > 0 && (
              <button type="button" className="kg-btn" onClick={handleMarkRead}>
                标记已读 ({workspace.unread ?? workspace.unread_changes} 条变化)
              </button>
            )}
          </div>
          <div className="kg-list">
            {sources.length === 0 && <div className="kg-muted">当前专题暂无网页来源，可上方发起全网研究或订阅公开 URL。</div>}
            {sources.map((src) => {
              const revCount = src.revision ?? src.version ?? 0;
              const badgeText = src.last_error ? 'failed' : (src.file_status || src.status || (revCount > 0 ? 'indexed' : 'pending'));
              return (
              <div key={src.id} className="kg-item">
                <div className="kg-card-title">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{src.title || src.url}</span>
                  <span className={`kg-badge ${src.last_error || badgeText === 'failed' ? 'removed' : ''}`}>{badgeText}</span>
                </div>
                <div className="kg-muted" style={{ wordBreak: 'break-all' }}>{src.url}</div>
                {src.last_error && <div className="kg-muted" style={{ color: '#fca5a5' }}>{src.last_error}</div>}
                <div className="kg-row">
                  <select
                    className="kg-select"
                    value={src.interval_hours ?? 0}
                    onChange={(e) => kgraphApi.scheduleSource(kbId, src.id, Number(e.target.value)).then(loadWorkspace).catch((err) => setError(err.message))}
                  >
                    {CADENCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                  <button type="button" className="kg-btn" onClick={() => handleCheckNow(src.id)}>立即检查</button>
                  {revCount === 0 && (
                    <button type="button" className="kg-btn danger" onClick={() => handleRemoveSource(src.id)}>移除来源</button>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="kg-card">
        <div className="kg-card-title">
          <span>版本时间轴与逐行 Diff ({history.length})</span>
        </div>
        <div className="kg-scroll kg-list">
          {history.length === 0 && <div className="kg-muted">暂无历史版本快照。</div>}
          {history.map((rev) => (
            <div
              key={rev.id}
              className={`kg-item ${selectedRev?.id === rev.id ? 'active' : ''}`}
              style={{ cursor: 'pointer' }}
              onClick={() => handleOpenRevision(rev.id)}
            >
              <div style={{ fontWeight: 600 }}>v{rev.version ?? rev.id} · {rev.title || rev.source_title || '网页快照'}</div>
              <div className="kg-muted">{rev.captured_at || rev.created_at || ''}</div>
            </div>
          ))}

          {selectedRev && (
            <div className="kg-item">
              <div style={{ fontWeight: 600 }}>快照 #{selectedRev.id} 逐行差异</div>
              <div className="kg-code">
                {String(selectedRev.computedDiff || selectedRev.diff || selectedRev.content || '(无差异内容)')
                  .split('\n')
                  .slice(0, 120)
                  .map((line, i) => {
                    const cls = line.startsWith('+') ? 'kg-diff-add' : line.startsWith('-') ? 'kg-diff-del' : 'kg-diff-ctx';
                    return <span key={i} className={cls}>{line || ' '}</span>;
                  })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
