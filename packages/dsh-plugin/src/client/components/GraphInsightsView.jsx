import React, { useCallback, useEffect, useState } from 'react';
import { kgraphApi } from '../api.js';

export function GraphInsightsView({ kbId, onFocusEntity, onSendToChat }) {
  const [insights, setInsights] = useState(null);
  const [evolution, setEvolution] = useState(null);
  const [dualQuery, setDualQuery] = useState('');
  const [dualMode, setDualMode] = useState('hybrid');
  const [dualResult, setDualResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [dualBusy, setDualBusy] = useState(false);
  const [error, setError] = useState('');

  const loadInsightsAndEvolution = useCallback(async () => {
    if (!kbId) return;
    setLoading(true);
    setError('');
    try {
      const [ins, evo] = await Promise.all([
        kgraphApi.getGraphInsights(kbId),
        kgraphApi.getResearchEvolution(kbId).catch(() => null),
      ]);
      setInsights(ins);
      setEvolution(evo);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [kbId]);

  useEffect(() => {
    loadInsightsAndEvolution();
  }, [loadInsightsAndEvolution]);

  const handleDualRetrieve = async () => {
    if (!kbId || !dualQuery.trim()) return;
    setDualBusy(true);
    setError('');
    try {
      const res = await kgraphApi.dualRetrieve(kbId, { query: dualQuery.trim(), mode: dualMode });
      setDualResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setDualBusy(false);
    }
  };

  return (
    <div className="kg-split">
      <div className="kg-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {error && <div className="kg-banner error">{error}</div>}

        <div className="kg-card">
          <div className="kg-card-title">
            <span>GraphRAG 社区聚类 · Cognee 图谱健康体检</span>
            <button type="button" className="kg-btn" disabled={loading} onClick={loadInsightsAndEvolution}>
              {loading ? '分析中…' : '刷新洞察'}
            </button>
          </div>

          {insights && (
            <>
              <div className="kg-row" style={{ justifyContent: 'space-between' }}>
                <div className="kg-row">
                  <span className="kg-badge added">健康度 {insights.health.score}/100</span>
                  <span className="kg-badge">{insights.summary.community_count} 个社区</span>
                  <span className="kg-badge">{insights.summary.node_count} 实体 · {insights.summary.edge_count} 关系</span>
                  <span className="kg-badge alert">孤立实体 {insights.health.orphan_count}</span>
                </div>
              </div>
              {insights.health.recommendations?.map((rec, i) => (
                <div key={i} className="kg-muted">• {rec}</div>
              ))}
            </>
          )}
        </div>

        <div className="kg-card">
          <div className="kg-card-title">
            <span>LightRAG 双层融合检索（Local 实体邻域 + Global 社区主题 · RRF）</span>
          </div>
          <div className="kg-row">
            <input
              className="kg-input"
              style={{ flex: 1, minWidth: 180 }}
              placeholder="输入实体或宏观议题（如：冷链签收风险、核心供应商网络）"
              value={dualQuery}
              onChange={(e) => setDualQuery(e.target.value)}
            />
            <select className="kg-select" value={dualMode} onChange={(e) => setDualMode(e.target.value)}>
              <option value="hybrid">Hybrid RRF 融合</option>
              <option value="local">Local 本地邻域</option>
              <option value="global">Global 全局社区</option>
            </select>
            <button type="button" className="kg-btn primary" disabled={dualBusy || !dualQuery.trim()} onClick={handleDualRetrieve}>
              {dualBusy ? '检索中…' : '执行双层检索'}
            </button>
          </div>

          {dualResult && (
            <div className="kg-list">
              <div className="kg-row">
                {dualResult.fused_entities?.map((ent) => (
                  <button
                    key={ent.id}
                    type="button"
                    className="kg-btn"
                    onClick={() => onFocusEntity?.(ent.name)}
                  >
                    {ent.name} <span className="kg-badge">{ent.channels.join('+')}</span>
                  </button>
                ))}
                <button
                  type="button"
                  className="kg-btn primary"
                  onClick={() => onSendToChat?.(
                    `以下是我从 k-graph-saas (${kbId}) 通过 LightRAG 双层检索得到的上下文，请结合 kgraph_evidence 核实关键事实并回答：\n\n${dualResult.fused_context_markdown}`,
                  )}
                >
                  发送上下文到 dsh 对话
                </button>
              </div>
              <div className="kg-code">{dualResult.fused_context_markdown}</div>
            </div>
          )}
        </div>

        <div className="kg-card">
          <div className="kg-card-title">
            <span>语义社区集群 ({insights?.communities?.length || 0})</span>
          </div>
          <div className="kg-list">
            {(insights?.communities || []).map((comm) => (
              <div key={comm.id} className="kg-item">
                <div className="kg-card-title">
                  <span>#{comm.id} {comm.label}</span>
                  <span className="kg-muted">{comm.size} 实体 · 内部边 {comm.internal_edges} · 内聚 {comm.cohesion}</span>
                </div>
                <div className="kg-muted">{comm.summary}</div>
                <div className="kg-row">
                  {comm.top_entities.map((ent) => (
                    <button key={ent.id} type="button" className="kg-btn" onClick={() => onFocusEntity?.(ent.name)}>
                      {ent.name} ({ent.type})
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="kg-card">
        <div className="kg-card-title">
          <span>枢纽桥梁 & Graphiti 时序冲突雷达</span>
        </div>
        <div className="kg-scroll kg-list">
          {insights?.top_hubs?.length > 0 && (
            <div className="kg-item">
              <div style={{ fontWeight: 600 }}>PageRank 核心枢纽</div>
              <div className="kg-row">
                {insights.top_hubs.slice(0, 6).map((hub) => (
                  <button key={hub.id} type="button" className="kg-btn" onClick={() => onFocusEntity?.(hub.name)}>
                    {hub.name} · d={hub.degree}
                  </button>
                ))}
              </div>
            </div>
          )}

          {insights?.bridge_entities?.length > 0 && (
            <div className="kg-item">
              <div style={{ fontWeight: 600 }}>跨社区桥梁实体</div>
              <div className="kg-row">
                {insights.bridge_entities.slice(0, 6).map((b) => (
                  <button key={b.id} type="button" className="kg-btn" onClick={() => onFocusEntity?.(b.name)}>
                    {b.name}（连 {b.bridge_span} 社区）
                  </button>
                ))}
              </div>
            </div>
          )}

          {evolution && (
            <div className="kg-item active">
              <div style={{ fontWeight: 600 }}>时序演化与事实冲突雷达</div>
              <div className="kg-row">
                <span className="kg-badge added">+{evolution.emerged_entities?.length || 0} 新增实体</span>
                <span className="kg-badge removed">-{evolution.retired_entities?.length || 0} 退场实体</span>
                <span className="kg-badge alert">{evolution.fact_conflicts?.length || 0} 冲突/漂移</span>
              </div>
              {(!evolution.fact_conflicts || evolution.fact_conflicts.length === 0) ? (
                <div className="kg-muted">当前基线与实时图谱间未检测到关系变更或目标漂移。</div>
              ) : (
                evolution.fact_conflicts.map((c, idx) => (
                  <div key={idx} className="kg-code">
                    <span className={`kg-badge ${c.severity === 'high' ? 'removed' : 'alert'}`}>{c.kind}</span>{' '}
                    {c.description}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
