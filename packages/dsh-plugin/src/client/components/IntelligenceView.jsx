import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { diffGraphFrames, normalizeGraphPayload } from '../../shared/graph-math.js';
import { kgraphApi } from '../api.js';
import { GraphCanvas3D } from './GraphCanvas3D.jsx';

function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function IntelligenceView({ kbId, fallbackGraph }) {
  const [workspace, setWorkspace] = useState(null);
  const [liveFrame, setLiveFrame] = useState(null);
  const [baselineFrame, setBaselineFrame] = useState(null);
  const [selectedFrameId, setSelectedFrameId] = useState('');
  const [snapshotTitle, setSnapshotTitle] = useState('');
  const [memoryInput, setMemoryInput] = useState('');
  const [teamQuestion, setTeamQuestion] = useState('');
  const [reportPreview, setReportPreview] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAll = useCallback(async () => {
    if (!kbId) return;
    setError('');
    try {
      const [ws, current] = await Promise.all([
        kgraphApi.getResearchWorkspace(kbId).catch(() => null),
        kgraphApi.getCurrentFrame(kbId).catch(() => null),
      ]);
      setWorkspace(ws);
      setLiveFrame(current);
    } catch (err) {
      setError(err.message);
    }
  }, [kbId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activeGraph = useMemo(() => {
    if (liveFrame?.graph) {
      const normalized = normalizeGraphPayload(liveFrame.graph);
      if (normalized.nodes.length > 0) return normalized;
    }
    return fallbackGraph;
  }, [liveFrame, fallbackGraph]);

  const baselineGraph = useMemo(() => {
    if (!baselineFrame?.graph) return null;
    return normalizeGraphPayload(baselineFrame.graph);
  }, [baselineFrame]);

  const frameDiff = useMemo(() => {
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
    setError('');
    try {
      await kgraphApi.captureFrame(kbId, snapshotTitle.trim());
      setSnapshotTitle('');
      setNotice('已保存 3D 实体图谱历史帧快照。');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddMemory = async () => {
    if (!kbId || !memoryInput.trim()) return;
    setError('');
    try {
      await kgraphApi.addMemory(kbId, memoryInput.trim());
      setMemoryInput('');
      setNotice('已保存团队共享研究记忆。');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRunTeam = async () => {
    if (!kbId || !teamQuestion.trim()) return;
    const readySources = (workspace?.sources || [])
      .filter((s) => (s.revision ?? s.version ?? 0) >= 1)
      .slice(0, 8)
      .map((s) => ({ id: s.id, version: s.revision ?? s.version }));
    if (readySources.length === 0) {
      setError('至少需要 1 条已形成快照版本的来源，才可派发三研究员 + 主编报告任务。');
      return;
    }
    const notes = (workspace?.memory || workspace?.notes || [])
      .slice(0, 6)
      .map((n) => ({ id: n.id, version: n.version || 1 }));
    setError('');
    try {
      const res = await kgraphApi.runResearchTeam(kbId, {
        question: teamQuestion.trim(),
        sources: readySources,
        notes,
      });
      setTeamQuestion('');
      setNotice(`已启动研究团队报告任务：${res?.run_id || res?.job_id || '已入队'}`);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleExportReport = async (runId, fmt) => {
    setError('');
    try {
      const text = await kgraphApi.getReport(kbId, runId, fmt);
      downloadText(
        `research-report-${runId}.${fmt}`,
        String(text),
        fmt === 'html' ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8',
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const frames = workspace?.frames || [];
  const notes = workspace?.memory || workspace?.notes || [];
  const reports = workspace?.reports || workspace?.runs || [];

  return (
    <div className="kg-split">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
        {error && <div className="kg-banner error">{error}</div>}
        {notice && <div className="kg-banner">{notice}</div>}

        <div className="kg-card">
          <div className="kg-row">
            <input
              className="kg-input"
              style={{ flex: 1, minWidth: 160 }}
              placeholder="保存当前 3D 图谱帧标题（如：2026-12 基线）"
              value={snapshotTitle}
              onChange={(e) => setSnapshotTitle(e.target.value)}
            />
            <button type="button" className="kg-btn primary" disabled={!snapshotTitle.trim()} onClick={handleCaptureSnapshot}>
              保存图谱快照
            </button>
            <select
              className="kg-select"
              value={selectedFrameId}
              onChange={(e) => handleSelectBaseline(e.target.value)}
            >
              <option value="">对比历史帧：关闭</option>
              {frames.map((f) => (
                <option key={f.id} value={f.id}>#{f.id} {f.title}</option>
              ))}
            </select>
          </div>
          {frameDiff && (
            <div className="kg-row">
              <span className="kg-badge added">+{frameDiff.addedNodes.length} 新增实体</span>
              <span className="kg-badge removed">-{frameDiff.removedNodes.length} 移除实体</span>
              <span className="kg-badge added">+{frameDiff.addedEdges.length} 新增关系</span>
              <span className="kg-badge removed">-{frameDiff.removedEdges.length} 移除关系</span>
            </div>
          )}
        </div>

        <GraphCanvas3D
          graph={activeGraph}
          diff={frameDiff}
          selectedId={selectedNode?.id || null}
          onSelectNode={setSelectedNode}
        />
      </div>

      <div className="kg-card">
        <div className="kg-card-title">
          <span>团队记忆 & 引用报告</span>
          <button type="button" className="kg-btn" onClick={loadAll}>刷新</button>
        </div>

        <div className="kg-scroll kg-list">
          {selectedNode && (
            <div className="kg-item active">
              <div style={{ fontWeight: 600 }}>3D 选中实体：{selectedNode.name}</div>
              <div className="kg-muted">类型：{selectedNode.type} · ID：{selectedNode.entityId}</div>
            </div>
          )}

          <div className="kg-item">
            <div style={{ fontWeight: 600 }}>共享研究记忆 ({notes.length})</div>
            <textarea
              className="kg-textarea"
              placeholder="记录长期研究假设、口径或待验证结论…"
              value={memoryInput}
              onChange={(e) => setMemoryInput(e.target.value)}
            />
            <button type="button" className="kg-btn" disabled={!memoryInput.trim()} onClick={handleAddMemory}>
              保存记忆
            </button>
            {notes.map((n) => (
              <div key={n.id} className="kg-code" style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <span>{n.text}</span>
                <button
                  type="button"
                  className="kg-btn danger"
                  onClick={() => kgraphApi.deleteMemory(kbId, n.id, n.version || 1).then(loadAll).catch((err) => setError(err.message))}
                >
                  删
                </button>
              </div>
            ))}
          </div>

          <div className="kg-item">
            <div style={{ fontWeight: 600 }}>研究团队报告（三研究员 + 主编）</div>
            <input
              className="kg-input"
              placeholder="输入报告议题，自动引用已勾选版本与记忆"
              value={teamQuestion}
              onChange={(e) => setTeamQuestion(e.target.value)}
            />
            <button type="button" className="kg-btn primary" disabled={!teamQuestion.trim()} onClick={handleRunTeam}>
              生成带版本引用报告
            </button>

            {reports.map((rep) => (
              <div key={rep.id || rep.run_id} className="kg-code">
                <div style={{ fontWeight: 600 }}>{rep.prompt || rep.question || rep.title || rep.id}</div>
                <div className="kg-row" style={{ marginTop: 6 }}>
                  <span className="kg-badge">{rep.status || 'done'}</span>
                  <button
                    type="button"
                    className="kg-btn"
                    onClick={() => kgraphApi.getReport(kbId, rep.id || rep.run_id).then(setReportPreview).catch((err) => setError(err.message))}
                  >
                    预览
                  </button>
                  <button type="button" className="kg-btn" onClick={() => handleExportReport(rep.id || rep.run_id, 'md')}>MD</button>
                  <button type="button" className="kg-btn" onClick={() => handleExportReport(rep.id || rep.run_id, 'html')}>HTML</button>
                </div>
              </div>
            ))}
          </div>

          {reportPreview && (
            <div className="kg-item">
              <div className="kg-card-title">
                <span>报告预览</span>
                <button type="button" className="kg-btn" onClick={() => setReportPreview(null)}>关闭</button>
              </div>
              <div className="kg-code">{typeof reportPreview === 'string' ? reportPreview : JSON.stringify(reportPreview, null, 2)}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
