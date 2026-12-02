import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFixtureBff } from '../fixture/app';
import { buildBff } from '../src/app';
import { loadBffConfig } from '../src/config';
import { registerAssetDetail } from '../src/asset-detail';
import type { FastifyInstance } from 'fastify';

const host = '127.0.0.1:3000';
const env = { NODE_ENV: 'test', BFF_FIXTURE_SESSION: '1', BFF_LOG_LEVEL: 'silent' };
const config = loadBffConfig(env);
const id = '9ccf2362-9bff-48ec-893a-774703347af1';
const otherId = 'b7524790-483e-4241-9c79-583014939648';

async function session(app: FastifyInstance): Promise<string> {
  const begin = await app.inject({ url: '/api/auth/start', headers: { host } });
  const challenge = begin.headers['set-cookie'];
  const callback = begin.headers.location;
  assert.ok(typeof challenge === 'string' && typeof callback === 'string');
  const result = await app.inject({ url: callback, headers: { host, cookie: challenge.split(';', 1)[0] } });
  const cookies = result.headers['set-cookie'];
  assert.ok(Array.isArray(cookies));
  const cookie = cookies.find(value => value.startsWith('__Host-cc_fixture_session='))?.split(';', 1)[0];
  assert.ok(cookie);
  return cookie;
}

test('returns the same asset as the list with only safe detail fields', async t => {
  const { app } = buildFixtureBff({ ...env, BFF_FLAG_NAV_CRYPTOBOM: 'true' });
  t.after(() => app.close());
  const headers = { host, cookie: await session(app) };
  const list = await app.inject({ url: '/api/assets', headers });
  const row = list.json().items[0];
  const response = await app.inject({ url: '/api/assets/' + row.id, headers });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.partialDeepStrictEqual(response.json(), { id: row.id, name: row.name, type: row.type, state: row.state });
  assert.deepEqual(Object.keys(response.json()).sort(), [
    'algorithms', 'data_class', 'environment', 'findings', 'first_seen', 'id', 'last_seen', 'links', 'name', 'owner', 'state', 'type',
  ]);
  assert.deepEqual(Object.keys(response.json().algorithms[0]).sort(), ['algorithm', 'key_size', 'kind', 'role']);
  assert.deepEqual(Object.keys(response.json().links[0]).sort(), ['direction', 'kind', 'other_id', 'other_name', 'other_type']);
  assert.equal(response.json().links[0].other_id, otherId);
  assert.deepEqual(Object.keys(response.json().findings[0]).sort(), ['algorithm_name', 'id', 'policy', 'severity', 'state']);
});

test('requires fixture sign-in and an enabled flag and rejects invalid query or UUID', async t => {
  const { app } = buildFixtureBff(env);
  const standard = buildBff(config);
  t.after(async () => { await Promise.all([app.close(), standard.close()]); });
  assert.equal((await standard.inject('/api/assets/' + id)).statusCode, 404);
  assert.equal((await app.inject({ url: '/api/assets/' + id, headers: { host } })).statusCode, 401);
  const headers = { host, cookie: await session(app) };
  assert.equal((await app.inject({ url: '/api/assets/' + id, headers })).statusCode, 404);
  assert.equal((await app.inject({ url: '/api/assets/not-a-uuid', headers })).statusCode, 400);
  assert.equal((await app.inject({ url: '/api/assets/' + id + '?workspaceId=other', headers })).statusCode, 400);
});

test('masks denied and absent assets with the same public error and reads only after permit', async t => {
  const app = buildBff(config);
  t.after(() => app.close());
  let reads = 0;
  registerAssetDetail(app, {
    authorize: async (_cookie, assetId) => assetId === id ? 'deny' : 'permit',
    read: () => { reads++; return undefined; },
  });
  for (const assetId of [id, otherId]) {
    const response = await app.inject('/api/assets/' + assetId);
    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.json(), {
      code: 'NOT_FOUND',
      message: 'The requested resource is unavailable.',
      correlationId: response.headers['x-correlation-id'],
    });
  }
  assert.equal(reads, 1);
});

test('omits unauthorized link targets and rejects a mismatched adapter ID', async t => {
  const app = buildBff(config);
  t.after(() => app.close());
  let returnedId = id;
  registerAssetDetail(app, {
    authorize: async (_cookie, assetId) => assetId === id ? 'permit' : 'deny',
    read: () => ({
      id: returnedId, name: 'Safe resource', type: 'test', state: 'active', owner: '', environment: '',
      data_class: '', first_seen: '', last_seen: '', algorithms: [], findings: [],
      links: [{ kind: 'link', direction: 'outgoing', other_id: otherId, other_name: 'hidden-target', other_type: 'certificate' }],
    }),
  });
  const allowed = await app.inject('/api/assets/' + id);
  assert.equal(allowed.statusCode, 200);
  assert.deepEqual(allowed.json().links, []);
  assert.doesNotMatch(allowed.body, /hidden-target/);
  returnedId = otherId;
  const wrongAsset = await app.inject('/api/assets/' + id);
  assert.equal(wrongAsset.statusCode, 502);
  assert.equal(wrongAsset.json().code, 'UPSTREAM_ERROR');
});
