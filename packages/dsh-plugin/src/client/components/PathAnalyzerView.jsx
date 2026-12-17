import React, { useEffect, useMemo, useState } from 'react';
import { findShortestPath, toGraphPathRequest } from '../../shared/graph-math.js';
import { kgraphApi } from '../api.js';
import { GraphCanvas2D } from './GraphCanvas2D.jsx';

function downloadTextFile(filename, content, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PathAnalyzerView({ kbId, graph, onSendToChat }) {
  const [startId, setStartId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [allowReverse, setAllowReverse] = useState(true);
  const [maxHops, setMaxHops] = useState(8);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [evidence, setEvidence] = useState([]);
  const [narration, setNarration] = useState(null);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (graph.nodes.length >= 2 && (!startId || !graph.nodes.some((n) => n.id === startId))) {
      setStartId(graph.nodes[0].id);
      setTargetId(graph.nodes[Math.min(graph.nodes.length - 1, 2)].id);
    }
  }, [graph.nodes, startId]);

  const pathResult = useMemo(
    () => findShortestPath(graph, startId, targetId, { allowReverse, maxHops }),
    [graph, startId, targetId, allowReverse, maxHops],
  );

  useEffect(() => {
    setActiveStepIdx(0);
    setPlaying(false);
    setNarration(null);
    setEvidence([]);
  }, [startId, targetId, allowReverse, maxHops]);

  useEffect(() => {
    if (!playing || !pathResult || pathResult.steps.length === 0) return undefined;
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

  useEffect(() => {
    if (!kbId || !activeStep?.tripleId) {
      setEvidence([]);
      return;
    }
    let cancelled = false;
    kgraphApi
      .getEvidence({ kb_id: kbId, kind: 'triple', record_id: activeStep.tripleId, limit: 5 })
      .then((res) => {
        if (!cancelled) setEvidence(res?.items || []);
      })
      .catch(() => {
        if (!cancelled) setEvidence([]);
      });
    return () => { cancelled = true; };
  }, [kbId, activeStep?.tripleId]);

  const highlightedNodes = useMemo(() => new Set(pathResult?.nodeIds || []), [pathResult]);
  const highlightedEdges = useMemo(() => new Set(pathResult?.edgeIds || []), [pathResult]);

  const handleExport = async () => {
    const req = toGraphPathRequest(pathResult);
    if (!req) {
      setError('当前路径缺少持久三元组 ID（triple_id / chunk_id），无法从服务端导出原文证据。');
      return;
    }
    setBusyAction('export');
    setError('');
    try {
      const md = await kgraphApi.exportPathReport(kbId, req);
      downloadTextFile(`graph-path-${kbId}.md`, String(md));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAction('');
    }
  };

  const handleExplain = async () => {
    const req = toGraphPathRequest(pathResult);
    if (!req) {
      setError('当前路径缺少持久三元组 ID（triple_id / chunk_id），无法触发 AI 路径讲解。');
      return;
    }
    setBusyAction('explain');
    setError('');
    try {
      const res = await kgraphApi.explainPath(kbId, req);
      setNarration(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAction('');
    }
  };

  const handleSendToHarnessChat = () => {
    if (!pathResult) return;
    const lines = [
      `请基于知识库 \`${kbId}\` 中的关系路径做进一步核查与分析：`,
      `起点：${pathResult.start.name} → 终点：${pathResult.target.name}（共 ${pathResult.hops} 跳）`,
      ...pathResult.steps.map(
        (s) => `${s.index}. ${s.fromName} ${s.reversed ? `←[${s.relation}]—` : `—[${s.relation}]→`} ${s.toName}`,
      ),
      '请调用 kgraph_evidence 或 kgraph_query_kb 核实每一跳的原文出处并给出风险或结论总结。',
    ];
    onSendToChat?.(lines.join('\n'));
  };

  return (
    <div className="kg-split">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
        <div className="kg-card">
          <div className="kg-row">
            <select className="kg-select" value={startId} onChange={(e) => setStartId(e.target.value)}>
              <option value="">选择起点实体</option>
              {graph.nodes.map((n) => (
                <option key={n.id} value={n.id}>{n.name} ({n.type})</option>
              ))}
            </select>
            <span className="kg-muted">→</span>
            <select className="kg-select" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              <option value="">选择终点实体</option>
              {graph.nodes.map((n) => (
                <option key={n.id} value={n.id}>{n.name} ({n.type})</option>
              ))}
            </select>
            <label className="kg-row" style={{ gap: 4, fontSize: 12 }}>
              <input type="checkbox" checked={allowReverse} onChange={(e) => setAllowReverse(e.target.checked)} />
              允许逆向遍历
            </label>
            <select className="kg-select" value={maxHops} onChange={(e) => setMaxHops(Number(e.target.value))}>
              {[2, 3, 4, 6, 8].map((h) => (
                <option key={h} value={h}>最多 {h} 跳</option>
              ))}
            </select>
          </div>
          {error && <div className="kg-banner error">{error}</div>}
        </div>

        <GraphCanvas2D
          graph={graph}
          highlightedNodeIds={highlightedNodes}
          highlightedEdgeIds={highlightedEdges}
          activeStepEdgeId={activeStep?.edgeId || null}
          onSelectNode={(node) => {
            if (!startId) setStartId(node.id);
            else if (node.id !== startId) setTargetId(node.id);
          }}
        />
      </div>

      <div className="kg-card">
        <div className="kg-card-title">
          <span>路径证据链 {pathResult ? `(${pathResult.hops} 跳)` : ''}</span>
          <div className="kg-row" style={{ gap: 4 }}>
            <button
              type="button"
              className="kg-btn"
              disabled={!pathResult}
              onClick={() => setPlaying((p) => !p)}
            >
              {playing ? '暂停' : '逐步播放'}
            </button>
            <button
              type="button"
              className="kg-btn"
              disabled={!pathResult || busyAction !== ''}
              onClick={handleExport}
            >
              {busyAction === 'export' ? '导出中…' : '导出 MD'}
            </button>
          </div>
        </div>

        <div className="kg-row" style={{ gap: 6 }}>
          <button
            type="button"
            className="kg-btn primary"
            disabled={!pathResult || busyAction !== ''}
            onClick={handleExplain}
          >
            {busyAction === 'explain' ? 'AI 讲解中…' : 'AI 讲解路径'}
          </button>
          <button
            type="button"
            className="kg-btn"
            disabled={!pathResult}
            onClick={handleSendToHarnessChat}
          >
            发送到 dsh 对话
          </button>
        </div>

        <div className="kg-scroll kg-list">
          {!pathResult && (
            <div className="kg-muted">选择两个实体以查找当前子图内的最短路径（1–8 跳）。</div>
          )}

          {pathResult?.steps.map((step, idx) => (
            <div
              key={`${step.edgeId}-${idx}`}
              className={`kg-item ${idx === activeStepIdx ? 'active' : ''}`}
              style={{ cursor: 'pointer' }}
              onClick={() => setActiveStepIdx(idx)}
            >
              <div style={{ fontWeight: 600 }}>
                #{step.index} {step.fromName} {step.reversed ? '←' : '→'} {step.toName}
              </div>
              <div className="kg-row">
                <span className="kg-badge">{step.relation}</span>
                {step.reversed && <span className="kg-badge alert">逆向遍历（原箭头保持）</span>}
              </div>
            </div>
          ))}

          {narration && (
            <div className="kg-item">
              <div style={{ fontWeight: 600 }}>AI 路径讲解</div>
              <div>{narration.summary}</div>
              {Array.isArray(narration.steps) && narration.steps.map((s) => (
                <div key={s.index} className="kg-muted">• 第 {s.index} 步：{s.text}</div>
              ))}
            </div>
          )}

          {evidence.length > 0 && (
            <div className="kg-item">
              <div style={{ fontWeight: 600 }}>当前步原文证据 ({evidence.length})</div>
              {evidence.map((item, i) => (
                <div key={item.chunk_id || i} className="kg-code">
                  <div>{item.filename || item.file_id} · chunk #{item.chunk_index ?? 0}</div>
                  <div style={{ marginTop: 4 }}>{String(item.content || item.excerpt || '').slice(0, 320)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
