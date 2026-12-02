import assert from 'node:assert/strict';
import { test } from 'node:test';
import fastify from 'fastify';
import { registerAssetRisk } from '../fixture/asset-risk';

test('risk preview preserves zero and missing scores and omits denied assets', async t => {
  const app = fastify();
  t.after(() => app.close());
  registerAssetRisk(app, async (cookie, id) => !cookie ? 'unauthenticated' : id?.startsWith('9ccf') ? 'deny' : 'permit', true);
  assert.equal((await app.inject('/api/risk')).statusCode, 401);
  const response = await app.inject({ url: '/api/risk', headers: { cookie: 'fixture=1' } });
  assert.equal(response.statusCode, 200);
  const data = response.json();
  assert.deepEqual(data.items.map((item: { score: number | null }) => item.score), [0, null]);
  assert.deepEqual(data.scale, { min: 0, max: 100, higherIsRiskier: true });
  assert.equal(data.demo, true);
  assert.doesNotMatch(response.body, /Fixture TLS endpoint|Algorithm exposure/);
});
