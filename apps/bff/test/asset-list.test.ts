import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildFixtureBff } from '../fixture/app';
import { buildBff } from '../src/app';
import { loadBffConfig } from '../src/config';
import { registerAssetList, TransientInventoryReadError } from '../src/asset-list';
import type { PolicyDecision } from '../src/policy';

const config = loadBffConfig({ BFF_LOG_LEVEL: 'silent' });
const host = '127.0.0.1:3000';
const env = { NODE_ENV: 'test', BFF_FIXTURE_SESSION: '1', BFF_LOG_LEVEL: 'silent' };

async function signIn(app: FastifyInstance): Promise<string> {
  const start = await app.inject({ url: '/api/auth/start', headers: { host } });
  const redirect = start.headers.location;
  const challenge = start.headers['set-cookie'];
  assert.ok(typeof redirect === 'string' && typeof challenge === 'string');
  const response = await app.inject({ url: redirect, headers: { host, cookie: challenge.split(';', 1)[0] } });
  const cookies = response.headers['set-cookie'];
  assert.ok(Array.isArray(cookies));
  const session = cookies.find(value => value.startsWith('__Host-cc_fixture_session='))?.split(';', 1)[0];
  assert.ok(session);
  return session;
}

test('fixture list enforces session and flag and remains absent from the standard BFF', async t => {
  const { app } = buildFixtureBff(env);
  const standard = buildBff(config);
  t.after(() => Promise.all([app.close(), standard.close()]));
  assert.equal((await standard.inject('/api/assets')).statusCode, 404);
  assert.equal((await app.inject({ url: '/api/assets', headers: { host } })).statusCode, 401);
  const cookie = await signIn(app);
  assert.equal((await app.inject({ url: '/api/assets', headers: { host, cookie } })).statusCode, 403);
});

test('filters fixture rows, keeps stable page order and allowlists response fields', async t => {
  const { app } = buildFixtureBff({ ...env, BFF_FLAG_NAV_CRYPTOBOM: 'true' });
  t.after(() => app.close());
  const cookie = await signIn(app);
  const read = (query: string) => app.inject({ url: '/api/assets' + query, headers: { host, cookie } });
  const first = await read('?limit=2');
  const second = await read('?limit=2&offset=2');
  const empty = await read('?limit=2&offset=4');
  assert.equal(first.statusCode, 200);
  assert.equal(first.headers['cache-control'], 'no-store');
  assert.equal(first.json().total, 3);
  assert.equal(second.json().total, 3);
  assert.deepEqual(first.json().items.map((row: { name: string }) => row.name), [
    'Fixture TLS endpoint', 'Fixture service certificate',
  ]);
  assert.equal(second.json().items[0].name, 'Fixture referenced key');
  assert.deepEqual(empty.json(), { total: 3, items: [] });
  assert.deepEqual(Object.keys(first.json().items[0]).sort(), ['application', 'id', 'name', 'state', 'type']);
  assert.match(first.json().items[0].id, /^[0-9a-f-]{36}$/);
  const filtered = await read('?q=SERVICE&state=active&type=certificate&application=Fixture%20service');
  assert.deepEqual(filtered.json().items, [first.json().items[1]]);
  assert.equal(filtered.json().total, 1);
  assert.deepEqual((await read('?q=unmatched')).json(), { total: 0, items: [] });
  assert.equal((await read('?q=%20%20')).json().total, 3);
});

test('rejects invalid queries and policy decisions without data reads', async t => {
  const app = buildBff(config);
  t.after(() => app.close());
  let reads = 0;
  let decision: PolicyDecision = 'permit';
  registerAssetList(app, {
    authorize: async () => decision,
    read: async () => { reads++; return { total: 0, items: [] }; },
  });
  for (const query of ['limit=0', 'limit=101', 'limit=1.5', 'offset=-1', 'offset=10001', 'q=a&q=b',
    'limit=1&limit=2', 'workspaceId=spoofed', 'q=' + 'x'.repeat(201)]) {
    const response = await app.inject('/api/assets?' + query);
    assert.equal(response.statusCode, 400, query);
    assert.equal(response.json().code, 'INVALID_REQUEST');
  }
  decision = 'deny';
  assert.equal((await app.inject('/api/assets')).statusCode, 403);
  decision = 'unavailable';
  assert.equal((await app.inject('/api/assets')).statusCode, 503);
  assert.equal(reads, 0);
});

test('permits one retry for an explicitly transient read failure', async t => {
  const app = buildBff(config);
  t.after(() => app.close());
  let reads = 0;
  registerAssetList(app, {
    authorize: async () => 'permit',
    read: async (query, signal) => {
      assert.deepEqual(query, { limit: 50, offset: 0 });
      assert.equal(signal.aborted, false);
      if (++reads === 1) throw new TransientInventoryReadError('synthetic');
      return { total: 0, items: [] };
    },
  });
  assert.equal((await app.inject('/api/assets')).statusCode, 200);
  assert.equal(reads, 2);
});

test('times out once and aborts the data adapter', async t => {
  const app = buildBff(config);
  t.after(() => app.close());
  let signal: AbortSignal | undefined;
  let reads = 0;
  registerAssetList(app, {
    authorize: async () => 'permit',
    timeoutMs: 20,
    read: async (_query, readSignal) => {
      reads++;
      signal = readSignal;
      return new Promise(() => undefined);
    },
  });
  const response = await app.inject('/api/assets');
  assert.equal(response.statusCode, 504);
  assert.equal(response.json().code, 'UPSTREAM_TIMEOUT');
  assert.equal(signal?.aborted, true);
  assert.equal(reads, 1);
});

test('malformed responses and permanent errors are safe and are not retried', async t => {
  const app = buildBff(config);
  t.after(() => app.close());
  let reads = 0;
  registerAssetList(app, {
    authorize: async () => 'permit',
    read: async () => {
      if (++reads === 1) return { total: -1, items: [] };
      throw new Error('sentinel-raw-error');
    },
  });
  for (let request = 1; request <= 2; request++) {
    const response = await app.inject('/api/assets');
    assert.equal(response.statusCode, 502);
    assert.equal(response.json().code, 'UPSTREAM_ERROR');
    assert.doesNotMatch(response.body, /sentinel|Invalid inventory/);
    assert.equal(reads, request);
  }
});
