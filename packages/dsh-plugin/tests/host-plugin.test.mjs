import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { KGraphConfigStore } from '../src/host/config-store.js';
import { KGraphClient } from '../src/host/client.js';
import { createKGraphTools } from '../src/host/tools.js';
import { createKGraphWebHandler, resolveAllowedUpstreamPath } from '../src/host/web-routes.js';

function startMockBackend() {
  const seenAuth = [];
  const server = http.createServer(async (req, res) => {
    seenAuth.push({ path: req.url, auth: req.headers.authorization || '' });
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const bodyText = Buffer.concat(chunks).toString('utf8');

    const json = (status, data) => {
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(data));
    };

    if (req.url === '/api/system/ready') return json(200, { status: 'ready' });
    if (req.url === '/api/auth/token' && req.method === 'POST') {
      return json(200, { access_token: 'jwt_secret_token_999', token_type: 'bearer' });
    }
    if (req.url === '/api/graph/list') {
      return json(200, { success: true, data: [{ id: 'kb_food', name: '食品溯源库', type: 'milvus' }] });
    }
    if (req.url?.startsWith('/api/graph/subgraph')) {
      return json(200, {
        success: true,
        data: {
          nodes: [
            { id: 'n1', name: '青禾牧场', type: 'Supplier', properties: { entity_id: 'e_farm' } },
            { id: 'n2', name: '滨江店', type: 'Store', properties: { entity_id: 'e_store' } },
          ],
          edges: [
            { id: 'r1', source_id: 'n1', target_id: 'n2', type: 'SUPPLIES', properties: { triple_id: 't_1', chunk_id: 'c_1' } },
          ],
        },
      });
    }
    if (req.url?.startsWith('/api/graph/path-report')) {
      const parsed = JSON.parse(bodyText);
      assert.equal(parsed.steps[0].triple_id, 't_1');
      res.statusCode = 200;
      res.setHeader('content-type', 'text/markdown');
      res.end('# Graph Evidence\n- 青禾牧场 -> 滨江店\n');
      return;
    }
    if (req.url?.startsWith('/api/graph/evidence')) {
      return json(200, { items: [{ file_id: 'f1', filename: 'trace.md', chunk_index: 0, content: '青禾牧场直送滨江店' }] });
    }
    if (req.url === '/api/knowledge/research/alerts') {
      return json(200, { kb_food: 2 });
    }
    if (req.url === '/api/knowledge/research/kb_food') {
      return json(200, { unread: 2, sources: [{ id: 'a'.repeat(32), title: '冷链公告', url: 'https://example.com', revision: 1 }], frames: [], notes: [], reports: [] });
    }
    if (req.url === '/api/knowledge/research/kb_food/frames') {
      return json(200, { id: null, title: '当前图谱', graph: { nodes: [{ id: 'n1', name: '青禾牧场' }], edges: [] } });
    }
    if (req.url?.startsWith('/api/graph/insights')) {
      return json(200, { summary: { node_count: 2, edge_count: 1, community_count: 1 }, health: { score: 88, orphan_count: 0 }, communities: [], top_hubs: [], bridge_entities: [] });
    }
    if (req.url?.startsWith('/api/graph/dual-retrieve') && req.method === 'POST') {
      const parsed = JSON.parse(bodyText);
      assert.equal(parsed.mode, 'hybrid');
      return json(200, { query: parsed.query, mode: parsed.mode, fused_entities: [{ id: 'n1', name: '青禾牧场', channels: ['local', 'global'] }], fused_context_markdown: '## 双层图谱检索上下文' });
    }
    if (req.url?.startsWith('/api/knowledge/research/kb_food/evolution')) {
      return json(200, { emerged_entities: [{ id: 'n2', name: '滨江店' }], retired_entities: [], fact_conflicts: [{ kind: 'target_drift', severity: 'medium', description: '目标变更' }], timeline: [] });
    }
    if (req.url === '/api/v1/knowledge/tools/list_kbs') {
      if (req.method !== 'GET') {
        return json(405, { detail: 'Method Not Allowed' });
      }
      return json(200, [{ kb_id: 'kb_food', name: '食品溯源库', description: '全链路追溯' }]);
    }
    if (req.url === '/api/v1/knowledge/tools/query_kb') {
      const parsed = JSON.parse(bodyText);
      assert.equal(typeof parsed.query_text, 'string');
      assert.equal(parsed.query, undefined);
      return json(200, { results: [{ content: '批次 2026-A 质检合格', file_id: 'f1' }] });
    }
    return json(404, { detail: 'not found' });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}`, seenAuth });
    });
  });
}

function invokeHandler(handler, { method = 'GET', url = '/api/kgraph/_config', body, peer }) {
  return new Promise((resolve, reject) => {
    const req = Readable.from(body ? [Buffer.from(body)] : []);
    req.method = method;
    req.url = url;
    req.headers = body ? { 'content-type': 'application/json' } : {};
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      end(chunk = '') { resolve({ status: this.statusCode, headers, body: String(chunk) }); },
    };
    Promise.resolve(handler(req, res, peer)).catch(reject);
  });
}

test('resolveAllowedUpstreamPath blocks traversal, double-encoding, and non-allowlisted paths', () => {
  assert.equal(resolveAllowedUpstreamPath('/graph/subgraph'), '/api/graph/subgraph');
  assert.equal(resolveAllowedUpstreamPath('/knowledge/research/kb_1/frames'), '/api/knowledge/research/kb_1/frames');
  assert.equal(resolveAllowedUpstreamPath('/knowledge/research_foo'), null);
  assert.equal(resolveAllowedUpstreamPath('/../admin/users'), null);
  assert.equal(resolveAllowedUpstreamPath('/graph/%2e%2e/auth/users'), null);
  assert.equal(resolveAllowedUpstreamPath('/graph/%252e%252e/auth/users'), null);
  assert.equal(resolveAllowedUpstreamPath('/auth/users'), null);
  assert.equal(resolveAllowedUpstreamPath('/system/config'), null);
});

test('config store persists with 0600 and redacts credentials in public snapshot', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kgraph-dsh-'));
  try {
    const cfgFile = join(dir, 'k-graph-saas.json');
    const store = new KGraphConfigStore({}, { configFile: cfgFile, env: {} });
    const snap = store.update({ baseUrl: 'http://127.0.0.1:5050/', apiKey: 'yxkey_super_secret_12345' });
    assert.equal(snap.baseUrl, 'http://127.0.0.1:5050');
    assert.equal(snap.hasCredentials, true);
    assert.equal(snap.authMode, 'api_key');
    assert.ok(!snap.maskedCredential.includes('super_secret'));
    assert.equal(statSync(cfgFile).mode & 0o777, 0o600);
    assert.throws(() => store.update({ baseUrl: 'http://user:pass@127.0.0.1:5050' }), /credentials/);
    assert.throws(() => store.update({ baseUrl: 'file:///etc/passwd' }), /http/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Host web handler enforces auth, owner-only config mutation, and proxies with Host credential', async () => {
  const mock = await startMockBackend();
  const dir = mkdtempSync(join(tmpdir(), 'kgraph-dsh-'));
  try {
    const store = new KGraphConfigStore(
      { baseUrl: mock.baseUrl, apiKey: 'yxkey_host_only_98765' },
      { configFile: join(dir, 'cfg.json'), env: {} },
    );
    const client = new KGraphClient(store);
    const handler = createKGraphWebHandler(store, client);

    // Unauthenticated rejected
    const r401 = await invokeHandler(handler, { url: '/api/kgraph/_config', peer: undefined });
    assert.equal(r401.status, 401);

    // Non-owner cannot mutate config
    const r403 = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/kgraph/_config',
      body: JSON.stringify({ baseUrl: 'http://127.0.0.1:9999' }),
      peer: { principal: { kind: 'guest' } },
    });
    assert.equal(r403.status, 403);

    // Owner GET _config never leaks raw secret
    const ownerPeer = { principal: { kind: 'owner' } };
    const cfgRes = await invokeHandler(handler, { url: '/api/kgraph/_config', peer: ownerPeer });
    assert.equal(cfgRes.status, 200);
    assert.ok(!cfgRes.body.includes('yxkey_host_only_98765'));

    // Proxied allowlisted call injects Bearer header server-side
    const graphRes = await invokeHandler(handler, { url: '/api/kgraph/graph/list', peer: ownerPeer });
    assert.equal(graphRes.status, 200);
    assert.equal(JSON.parse(graphRes.body).data[0].id, 'kb_food');
    assert.equal(mock.seenAuth.at(-1).auth, 'Bearer yxkey_host_only_98765');

    // Disallowed upstream route blocked with 403
    const blocked = await invokeHandler(handler, { url: '/api/kgraph/auth/users', peer: ownerPeer });
    assert.equal(blocked.status, 403);

    // Non-owner blocked from mutating proxy endpoints
    const guestMutate = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/kgraph/knowledge/research/topics',
      body: JSON.stringify({ name: 't', query: 'q', embedding_model_spec: 'm' }),
      peer: { principal: { kind: 'guest' } },
    });
    assert.equal(guestMutate.status, 403);

    // GET /api/v1/knowledge/tools/list_kbs succeeds and returns array
    const listKbRes = await invokeHandler(handler, { url: '/api/kgraph/v1/knowledge/tools/list_kbs', peer: ownerPeer });
    assert.equal(listKbRes.status, 200);
    assert.equal(JSON.parse(listKbRes.body)[0].kb_id, 'kb_food');

    // Password login stores JWT and returns redacted snapshot
    const loginRes = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/kgraph/_login',
      body: JSON.stringify({ username: 'kris', password: 'demo-password' }),
      peer: ownerPeer,
    });
    assert.equal(loginRes.status, 200);
    assert.equal(JSON.parse(loginRes.body).authMode, 'jwt');
    assert.ok(!loginRes.body.includes('jwt_secret_token_999'));
  } finally {
    mock.server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dsh Agent tools execute against k-graph-saas endpoints end-to-end', async () => {
  const mock = await startMockBackend();
  const dir = mkdtempSync(join(tmpdir(), 'kgraph-dsh-'));
  try {
    const store = new KGraphConfigStore(
      { baseUrl: mock.baseUrl, apiKey: 'yxkey_tool_test_12345' },
      { configFile: join(dir, 'cfg.json'), env: {} },
    );
    const client = new KGraphClient(store);
    const tools = new Map(createKGraphTools(client).map((t) => [t.name, t]));
    assert.equal(tools.size, 13);

    const listRes = JSON.parse(await tools.get('kgraph_list_kbs').execute({}));
    assert.equal(listRes.knowledge_bases[0].id, 'kb_food');
    assert.equal(listRes.research_alerts.kb_food, 2);

    const queryRes = JSON.parse(await tools.get('kgraph_query_kb').execute({ kb_id: 'kb_food', query: '质检' }));
    assert.equal(queryRes.results[0].file_id, 'f1');

    const pathRes = JSON.parse(await tools.get('kgraph_shortest_path').execute({
      kb_id: 'kb_food',
      start_entity: '青禾牧场',
      target_entity: '滨江店',
    }));
    assert.equal(pathRes.found, true);
    assert.equal(pathRes.hops, 1);
    assert.match(pathRes.evidence_markdown, /Graph Evidence/);

    const evRes = JSON.parse(await tools.get('kgraph_evidence').execute({
      kb_id: 'kb_food',
      kind: 'triple',
      record_id: 't_1',
    }));
    assert.equal(evRes.items[0].filename, 'trace.md');

    const frameRes = JSON.parse(await tools.get('kgraph_frames').execute({ kb_id: 'kb_food' }));
    assert.equal(frameRes.graph.nodes[0].name, '青禾牧场');

    const insRes = JSON.parse(await tools.get('kgraph_insights').execute({ kb_id: 'kb_food' }));
    assert.equal(insRes.health.score, 88);

    const dualRes = JSON.parse(await tools.get('kgraph_dual_retrieve').execute({ kb_id: 'kb_food', query: '青禾牧场' }));
    assert.equal(dualRes.fused_entities[0].name, '青禾牧场');

    const evoRes = JSON.parse(await tools.get('kgraph_evolution').execute({ kb_id: 'kb_food' }));
    assert.equal(evoRes.fact_conflicts[0].kind, 'target_drift');
  } finally {
    mock.server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
