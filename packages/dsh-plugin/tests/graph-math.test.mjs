import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLayout2D,
  computeLayout3D,
  diffGraphFrames,
  findShortestPath,
  normalizeGraphPayload,
  project3D,
  toGraphPathRequest,
} from '../src/shared/graph-math.js';

const SAMPLE_NEO4J_PAYLOAD = {
  success: true,
  data: {
    nodes: [
      { id: 'n1', name: '青禾牧场', type: 'Supplier', properties: { entity_id: 'ent_farm', label: 'Supplier' } },
      { id: 'n2', name: '冷链车队A', type: 'Logistics', properties: { entity_id: 'ent_truck', label: 'Logistics' } },
      { id: 'n3', name: '中心仓', type: 'Warehouse', properties: { entity_id: 'ent_hub', label: 'Warehouse' } },
      { id: 'n4', name: '滨江店', type: 'Store', properties: { entity_id: 'ent_store', label: 'Store' } },
    ],
    edges: [
      { id: 'e1', source_id: 'n1', target_id: 'n2', type: 'SUPPLIES', properties: { triple_id: 'tri_1', chunk_id: 'chk_1', file_id: 'f1' } },
      { id: 'e2', source_id: 'n3', target_id: 'n2', type: 'DISPATCHED', properties: { triple_id: 'tri_2', chunk_id: 'chk_2', file_id: 'f1' } },
      { id: 'e3', source_id: 'n3', target_id: 'n4', type: 'DELIVERED_TO', properties: { triple_id: 'tri_3', chunk_id: 'chk_3', file_id: 'f2' } },
    ],
  },
};

test('normalizeGraphPayload preserves Neo4j entity_id, triple_id, and chunk_id metadata', () => {
  const graph = normalizeGraphPayload(SAMPLE_NEO4J_PAYLOAD);
  assert.equal(graph.nodes.length, 4);
  assert.equal(graph.edges.length, 3);
  assert.equal(graph.nodes[0].entityId, 'ent_farm');
  assert.equal(graph.nodes[0].recordKind, 'entity');
  assert.equal(graph.edges[0].tripleId, 'tri_1');
  assert.equal(graph.edges[0].chunkId, 'chk_1');
});

test('findShortestPath supports reverse traversal without flipping original edge direction', () => {
  const graph = normalizeGraphPayload(SAMPLE_NEO4J_PAYLOAD);

  // Directed only cannot cross n2 <- n3
  const directed = findShortestPath(graph, 'n1', 'n4', { allowReverse: false });
  assert.equal(directed, null);

  // Reverse-enabled finds 3-hop path n1 -> n2 <- n3 -> n4
  const path = findShortestPath(graph, 'n1', 'n4', { allowReverse: true, maxHops: 8 });
  assert.ok(path);
  assert.equal(path.hops, 3);
  assert.deepEqual(path.nodeIds, ['n1', 'n2', 'n3', 'n4']);
  assert.equal(path.steps[0].reversed, false);
  assert.equal(path.steps[1].reversed, true);
  assert.equal(path.steps[1].sourceId, 'n3');
  assert.equal(path.steps[1].targetId, 'n2');
  assert.equal(path.steps[2].reversed, false);

  const apiReq = toGraphPathRequest(path, 'f1');
  assert.deepEqual(apiReq, {
    file_id: 'f1',
    steps: [
      { triple_id: 'tri_1', chunk_id: 'chk_1', reverse: false },
      { triple_id: 'tri_2', chunk_id: 'chk_2', reverse: true },
      { triple_id: 'tri_3', chunk_id: 'chk_3', reverse: false },
    ],
  });
});

test('findShortestPath respects maxHops ceiling', () => {
  const graph = normalizeGraphPayload(SAMPLE_NEO4J_PAYLOAD);
  assert.equal(findShortestPath(graph, 'n1', 'n4', { allowReverse: true, maxHops: 2 }), null);
});

test('computeLayout2D, computeLayout3D, and project3D produce finite coordinates', () => {
  const graph = normalizeGraphPayload(SAMPLE_NEO4J_PAYLOAD);
  const pos2d = computeLayout2D(graph.nodes, graph.edges, 800, 500);
  assert.equal(pos2d.size, 4);
  for (const p of pos2d.values()) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  }

  const pos3d = computeLayout3D(graph.nodes, graph.edges, 200);
  assert.equal(pos3d.size, 4);
  const proj = project3D(pos3d.get('n1'), 0.4, 0.2, 800, 500, 1);
  assert.ok(Number.isFinite(proj.x) && Number.isFinite(proj.y) && proj.scale > 0);
});

test('diffGraphFrames identifies added and removed entities and edges', () => {
  const base = normalizeGraphPayload(SAMPLE_NEO4J_PAYLOAD);
  const next = normalizeGraphPayload({
    nodes: [
      ...SAMPLE_NEO4J_PAYLOAD.data.nodes.slice(0, 3),
      { id: 'n5', name: '新门店', type: 'Store', properties: { entity_id: 'ent_new' } },
    ],
    edges: [
      SAMPLE_NEO4J_PAYLOAD.data.edges[0],
      { id: 'e4', source_id: 'n3', target_id: 'n5', type: 'DELIVERED_TO', properties: { triple_id: 'tri_4', chunk_id: 'chk_4' } },
    ],
  });

  const diff = diffGraphFrames(next, base);
  assert.deepEqual(diff.addedNodes.map((n) => n.id), ['n5']);
  assert.deepEqual(diff.removedNodes.map((n) => n.id), ['n4']);
  assert.equal(diff.addedEdges.length, 1);
  assert.equal(diff.removedEdges.length, 2);
});
