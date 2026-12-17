import React, { useCallback, useEffect, useState } from 'react';
import { normalizeGraphPayload } from '../../shared/graph-math.js';
import { kgraphApi } from '../api.js';
import { GraphCanvas2D } from './GraphCanvas2D.jsx';
import { GraphCanvas3D } from './GraphCanvas3D.jsx';
import { PathAnalyzerView } from './PathAnalyzerView.jsx';
import { ResearchHubView } from './ResearchHubView.jsx';
import { IntelligenceView } from './IntelligenceView.jsx';
import { GraphInsightsView } from './GraphInsightsView.jsx';

const TABS = [
  { id: 'graph2d', label: '2D 图谱与证据' },
  { id: 'insights', label: '图谱洞察 · GraphRAG' },
  { id: 'graph3d', label: '3D 实体图谱' },
  { id: 'path', label: '路径分析' },
  { id: 'research', label: '全网研究与时间轴' },
  { id: 'intelligence', label: '团队记忆与情报大屏' },
];

export function KGraphWorkbench({ compact = false, onSendToChat }) {
  const [activeTab, setActiveTab] = useState('graph2d');
  const [health, setHealth] = useState(null);
  const [config, setConfig] = useState({ baseUrl: 'http://127.0.0.1:5050', hasCredentials: false, authMode: 'none' });
  const [showSettings, setShowSettings] = useState(false);

  // Settings form state
  const [baseUrlInput, setBaseUrlInput] = useState('http://127.0.0.1:5050');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Knowledge base & graph state
  const [kbs, setKbs] = useState([]);
  const [alerts, setAlerts] = useState({});
  const [selectedKbId, setSelectedKbId] = useState('');
  const [nodeFilter, setNodeFilter] = useState('*');
  const [graph, setGraph] = useState({ nodes: [], edges: [] });
  const [selectedItem, setSelectedItem] = useState(null);
  const [itemEvidence, setItemEvidence] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadBootstrap = useCallback(async () => {
    setError('');
    try {
      const h = await kgraphApi.checkHealth();
      setHealth(h);
      if (h?.config) {
        setConfig(h.config);
        setBaseUrlInput(h.config.baseUrl || 'http://127.0.0.1:5050');
        setUsernameInput(h.config.username || '');
      }
      if (!h?.reachable || !h?.config?.hasCredentials) {
        setShowSettings(true);
        return;
      }
      const [graphListRes, alertRes] = await Promise.all([
        kgraphApi.listGraphs().catch(() => null),
        kgraphApi.getResearchAlerts().catch(() => null),
      ]);
      let items = Array.isArray(graphListRes?.data) ? graphListRes.data : [];
      if (items.length === 0) {
        const kbFallback = await kgraphApi.listKbs().catch(() => null);
        const list = Array.isArray(kbFallback) ? kbFallback : (kbFallback?.knowledge_bases || []);
        items = list.map((kb) => ({ id: kb.kb_id || kb.id, name: kb.name, description: kb.description }));
      }
      setKbs(items);
      if (alertRes && typeof alertRes === 'object') {
        const map = {};
        if (Array.isArray(alertRes.items) || Array.isArray(alertRes)) {
          const arr = Array.isArray(alertRes.items) ? alertRes.items : alertRes;
          for (const a of arr) {
            if (a?.kb_id) map[a.kb_id] = Number(a.unread || a.count || 0);
          }
        } else {
          // Real /api/knowledge/research/alerts returns dict[kb_id, unread_count]
          for (const [kbKey, count] of Object.entries(alertRes)) {
            if (typeof count === 'number') map[kbKey] = count;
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

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  const loadSubgraph = useCallback(async () => {
    if (!selectedKbId) return;
    setLoading(true);
    setError('');
    try {
      const res = await kgraphApi.getSubgraph({
        kb_id: selectedKbId,
        node_label: nodeFilter.trim() || '*',
        max_depth: 2,
        max_nodes: 120,
        exclude_chunk: true,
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

  useEffect(() => {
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
        limit: 6,
      });
      setItemEvidence(res?.items || []);
    } catch {
      setItemEvidence([]);
    }
  };

  const handleSaveApiKey = async () => {
    setSavingSettings(true);
    setError('');
    try {
      const updated = await kgraphApi.updateConfig({
        baseUrl: baseUrlInput.trim(),
        ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
      });
      setConfig(updated);
      setApiKeyInput('');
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
    setError('');
    try {
      const updated = await kgraphApi.login({
        baseUrl: baseUrlInput.trim(),
        username: usernameInput.trim(),
        password: passwordInput,
      });
      setConfig(updated);
      setPasswordInput('');
      setShowSettings(false);
      await loadBootstrap();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const totalAlerts = Object.values(alerts).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const dotClass = health?.reachable
    ? (config.hasCredentials ? 'ok' : 'warn')
    : 'err';

  return (
    <div className={`kg-root ${compact ? 'compact' : ''}`}>
      <div className="kg-header">
        <div className="kg-brand">
          <span className="kg-brand-badge">K</span>
          <span>k-graph-saas · 知识图谱工作站</span>
          {totalAlerts > 0 && <span className="kg-badge alert">{totalAlerts} 条变化</span>}
        </div>

        <div className="kg-controls">
          <select
            className="kg-select"
            value={selectedKbId}
            onChange={(e) => setSelectedKbId(e.target.value)}
            disabled={kbs.length === 0}
          >
            {kbs.length === 0 ? (
              <option value="">暂无可用图谱知识库</option>
            ) : (
              kbs.map((kb) => (
                <option key={kb.id} value={kb.id}>
                  {kb.name}{alerts[kb.id] ? ` (${alerts[kb.id]} 条变化)` : ''}
                </option>
              ))
            )}
          </select>

          <button type="button" className="kg-status-pill" onClick={() => setShowSettings((s) => !s)}>
            <span className={`kg-dot ${dotClass}`} />
            <span>
              {health?.reachable
                ? (config.hasCredentials ? `已连接 (${config.authMode === 'api_key' ? 'API Key' : 'JWT'})` : '未鉴权')
                : '未连接后端'}
            </span>
          </button>
        </div>
      </div>

      {showSettings && (
        <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--kg-border)', background: 'var(--kg-surface)' }}>
          <div className="kg-drawer">
            <div className="kg-field">
              <label>k-graph-saas 后端地址（由 Host 代理转发）</label>
              <input
                className="kg-input"
                value={baseUrlInput}
                onChange={(e) => setBaseUrlInput(e.target.value)}
                placeholder="http://127.0.0.1:5050"
              />
              <span className="kg-muted">当前凭据：{config.hasCredentials ? config.maskedCredential : '未配置'}</span>
            </div>

            <div className="kg-field">
              <label>方式 1：Full API Key（推荐 · 仅保存在 dsh Host 本地）</label>
              <input
                className="kg-input"
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="yxkey_..."
              />
              <button type="button" className="kg-btn primary" disabled={savingSettings} onClick={handleSaveApiKey}>
                保存地址与 API Key
              </button>
            </div>

            <div className="kg-field">
              <label>方式 2：管理员账号登录换取 JWT</label>
              <div className="kg-row">
                <input
                  className="kg-input"
                  style={{ flex: 1 }}
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="用户名"
                />
                <input
                  className="kg-input"
                  type="password"
                  style={{ flex: 1 }}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="密码"
                />
              </div>
              <button
                type="button"
                className="kg-btn"
                disabled={savingSettings || !usernameInput.trim() || !passwordInput}
                onClick={handlePasswordLogin}
              >
                登录并连接
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="kg-tabs">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`kg-tab ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="kg-body">
        {error && <div className="kg-banner error">{error}</div>}

        {activeTab === 'graph2d' && (
          <div className="kg-split">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
              <div className="kg-row">
                <input
                  className="kg-input"
                  style={{ flex: 1 }}
                  value={nodeFilter}
                  onChange={(e) => setNodeFilter(e.target.value)}
                  placeholder="按实体关键词过滤（* 表示全景）"
                />
                <button type="button" className="kg-btn primary" disabled={!selectedKbId || loading} onClick={loadSubgraph}>
                  {loading ? '加载中…' : '查询子图'}
                </button>
              </div>
              <GraphCanvas2D
                graph={graph}
                selectedId={selectedItem?.item?.id || null}
                onSelectNode={(node) => inspectRecord('entity', node)}
                onSelectEdge={(edge) => inspectRecord('triple', edge)}
              />
            </div>

            <div className="kg-card">
              <div className="kg-card-title">
                <span>实体 / 关系详情与原文证据</span>
              </div>
              <div className="kg-scroll kg-list">
                {!selectedItem && (
                  <div className="kg-muted">点击左侧 2D 图谱中的任意实体或关系，查看属性与可溯源文档分块。</div>
                )}
                {selectedItem && (
                  <div className="kg-item active">
                    <div style={{ fontWeight: 600 }}>
                      {selectedItem.kind === 'entity' ? selectedItem.item.name : selectedItem.item.label}
                    </div>
                    <div className="kg-muted">
                      {selectedItem.kind === 'entity'
                        ? `类型：${selectedItem.item.type} · ID：${selectedItem.item.entityId}`
                        : `关系 ID：${selectedItem.item.recordId}`}
                    </div>
                    {selectedItem.item.description && <div>{selectedItem.item.description}</div>}
                    <button
                      type="button"
                      className="kg-btn"
                      onClick={() => onSendToChat?.(
                        `请用 kgraph_evidence 和 kgraph_query_kb 深入核查知识库 \`${selectedKbId}\` 中实体/关系「${selectedItem.item.name || selectedItem.item.label}」(id=${selectedItem.item.recordId}) 的全部来源文档与上下文。`,
                      )}
                    >
                      在 dsh 对话中追问
                    </button>
                  </div>
                )}
                {itemEvidence.map((ev, idx) => (
                  <div key={ev.chunk_id || idx} className="kg-code">
                    <div style={{ fontWeight: 600 }}>{ev.filename || ev.file_id} · chunk #{ev.chunk_index ?? 0}</div>
                    <div style={{ marginTop: 4 }}>{String(ev.content || ev.excerpt || '').slice(0, 360)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'insights' && (
          <GraphInsightsView
            kbId={selectedKbId}
            onFocusEntity={(name) => {
              setNodeFilter(name);
              setActiveTab('graph2d');
            }}
            onSendToChat={onSendToChat}
          />
        )}

        {activeTab === 'graph3d' && (
          <GraphCanvas3D
            graph={graph}
            selectedId={selectedItem?.item?.id || null}
            onSelectNode={(node) => inspectRecord('entity', node)}
          />
        )}

        {activeTab === 'path' && (
          <PathAnalyzerView kbId={selectedKbId} graph={graph} onSendToChat={onSendToChat} />
        )}

        {activeTab === 'research' && (
          <ResearchHubView
            kbId={selectedKbId}
            onTopicCreated={(newKbId) => {
              loadBootstrap();
              if (newKbId) setSelectedKbId(newKbId);
            }}
          />
        )}

        {activeTab === 'intelligence' && (
          <IntelligenceView kbId={selectedKbId} fallbackGraph={graph} />
        )}
      </div>
    </div>
  );
}
