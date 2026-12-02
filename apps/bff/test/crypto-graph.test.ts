import assert from 'node:assert/strict';
import { test } from 'node:test';
import fastify from 'fastify';
import { registerCryptoGraph } from '../fixture/crypto-graph';

test('graph omits denied assets and their algorithms before returning a response', async t => {
  const app = fastify();
  t.after(() => app.close());
  registerCryptoGraph(app, async (cookie, id) => {
    if (!cookie) return 'unauthenticated';
    return id?.startsWith('9ccf') ? 'deny' : 'permit';
  }, true);
  assert.equal((await app.inject('/api/graph')).statusCode, 401);
  const response = await app.inject({ url: '/api/graph', headers: { cookie: 'fixture=1' } });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const graph = response.json();
  assert.equal(graph.demo, true);
  assert.equal(graph.assets.length, 2);
  assert.deepEqual(graph.algorithms, ['ECDSA']);
  assert.equal(graph.relationships.length, 1);
  assert.ok(graph.assets.some((asset: { id: string }) => asset.id === graph.relationships[0].assetId));
  assert.doesNotMatch(response.body, /Fixture TLS endpoint|canonical_key|evidence/);
});

test('graph denies an ungranted section and keeps unresolved graph data unavailable', async t => {
  for (const decision of ['deny', 'permit'] as const) {
    const app = fastify();
    t.after(() => app.close());
    registerCryptoGraph(app, async (_cookie, id) => {
      assert.equal(id, undefined);
      return decision;
    }, false);
    const response = await app.inject('/api/graph');
    assert.equal(response.statusCode, decision === 'deny' ? 403 : 503);
  }
});

test('live graph projects only directed asset uses algorithm edges and marks truncation', async t => {
  const app = fastify();
  t.after(() => app.close());
  registerCryptoGraph(app, async () => 'permit', false, [], async (_cookie, signal) => {
    assert.equal(signal.aborted, false);
    return {
      nodes: [
        { id: 'asset:1', kind: 'Endpoint', label: 'api.example', asset_id: 'AST-1' },
        { id: 'alg:1', kind: 'Algorithm', label: 'ECDHE-P256', algorithm: 'ECDHE-P256' },
      ],
      edges: [{ from: 'asset:1', to: 'alg:1', relation: 'uses' }],
      truncated: true,
    };
  });
  const response = await app.inject({ url: '/api/graph', headers: { cookie: 'session' } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    assets: [{ id: 'AST-1', name: 'api.example' }], algorithms: ['ECDHE-P256'],
    relationships: [{ assetId: 'AST-1', algorithm: 'ECDHE-P256' }], partial: true,
  });
});

test('live graph fails closed when an edge references a missing node', async t => {
  const app = fastify();
  t.after(() => app.close());
  registerCryptoGraph(app, async () => 'permit', false, [], async () => ({
    nodes: [], edges: [{ from: 'asset:missing', to: 'alg:missing', relation: 'uses' }], truncated: false,
  }));
  assert.equal((await app.inject({ url: '/api/graph', headers: { cookie: 'session' } })).statusCode, 502);
});
