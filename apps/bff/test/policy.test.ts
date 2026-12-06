import assert from 'node:assert/strict';
import { test } from 'node:test';
import fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { authorizeSection, isNavigationEnabled, loadFeatureFlags, sectionFlags } from '../src/navigation';
import { buildFixtureBff } from '../fixture/app';
import { buildBff } from '../src/app';
import { registerAssetList } from '../src/asset-list';
import { registerCbomReport } from '../src/cbom-report';
import { registerCertificateReport } from '../src/certificate-report';
import cbomFixture from './fixtures/cbom.json';
import { loadStandardBffConfig } from '../src/config';
import { authorizeInventory } from '../src/policy';
import { registerIntegrations } from '../fixture/integrations';

const subject = { subjectID: 'test-analyst', role: 'analyst', workspaceId: 'fixture-workspace' };
const workspace = { workspaceId: subject.workspaceId };
const fixtureEnv = { NODE_ENV: 'test', BFF_FIXTURE_SESSION: '1', BFF_LOG_LEVEL: 'silent' };

test('Integrations requires a session and flag and excludes configuration and credential fields', async t => {
  const path = '/api/integrations/sources';
  for (const enabled of [false, true]) {
    const { app } = buildFixtureBff({ ...fixtureEnv, BFF_FLAG_NAV_INTEGRATIONS: String(enabled) });
    t.after(() => app.close());
    assert.equal((await app.inject({ url: path, headers: { host } })).statusCode, 401);
    const cookie = await fixtureSession(app);
    const response = await app.inject({ url: path, headers: { host, cookie } });
    assert.equal(response.statusCode, enabled ? 200 : 403);
    if (enabled) {
      assert.equal(response.headers['cache-control'], 'no-store');
      assert.equal(response.json().sources[0].name, 'Fixture code');
      assert.equal(response.json().connectors[0].display_name, 'Fixture Repository Scanner');
      assert.doesNotMatch(response.body, /config|synthetic|credential/i);
      assert.equal((await app.inject({ url: path + '?workspace=other', headers: { host, cookie } })).statusCode, 400);
    }
  }
});

test('live integrations project safe connector and source fields without fixture labeling', async t => {
  const app = fastify();
  t.after(() => app.close());
  registerIntegrations(app, async cookie => cookie ? 'permit' : 'unauthenticated', undefined, async (_cookie, signal) => {
    assert.equal(signal.aborted, false);
    return {
      connectors: [{ type: 'tls', version: '1', display_name: 'TLS scanner', config_schema: { secret: true },
        credential_schema: { password: true } }],
      sources: [{ id: 'src-1', name: 'Production probe', connector_name: 'TLS scanner', enabled: true,
        config: { secret: 'must-not-leak' }, has_credentials: true, last_run_at: null }],
    };
  });
  const response = await app.inject({ url: '/api/integrations/sources', headers: { cookie: 'session' } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    connectors: [{ type: 'tls', version: '1', display_name: 'TLS scanner' }],
    sources: [{ id: 'src-1', name: 'Production probe', connector_name: 'TLS scanner', enabled: true, last_run_at: null }],
  });
  assert.doesNotMatch(response.body, /must-not-leak|credential_schema|has_credentials|demo/);
});

test('certificate CSV attachment uses independent Reports access and preserves fixture date cases', async t => {
  const path = '/api/reports/certificates';
  const standard = buildBff(loadStandardBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  t.after(() => standard.close());
  assert.equal((await standard.inject(path)).statusCode, 404);
  for (const enabled of [false, true]) {
    const { app } = buildFixtureBff({ ...fixtureEnv, BFF_FLAG_NAV_REPORTS: String(enabled) });
    t.after(() => app.close());
    assert.equal((await app.inject({ url: path, headers: { host } })).statusCode, 401);
    const cookie = await fixtureSession(app);
    const result = await app.inject({ url: path, headers: { host, cookie } });
    assert.equal(result.statusCode, enabled ? 200 : 403);
    if (!enabled) {
      assert.equal(result.headers['content-disposition'], undefined);
      continue;
    }
    assert.equal(result.headers['content-disposition'], 'attachment; filename="cipherctrl-certificate-expiry-algorithm.csv"');
    assert.equal(result.headers['content-type'], 'text/csv; charset=utf-8');
    assert.equal(result.headers['cache-control'], 'no-store');
    assert.match(result.body, /"2026-11-20T00:00:00\.000Z"/);
    assert.match(result.body, /"2027-02-22T00:00:00\.000Z"/);
    assert.match(result.body, /"Fixture gateway, ""edge"""/);
    assert.match(result.body, /"Fixture certificate with unknown expiry",,,\r\n$/);
    assert.equal((await app.inject({ url: path + '?workspace=other', headers: { host, cookie } })).statusCode, 400);
  }
});

test('certificate report quotes formula-like cells and fails safely on invalid dates', async t => {
  const app = buildBff(loadStandardBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  t.after(() => app.close());
  const row = {
    asset_id: 'b7524790-483e-4241-9c79-583014939648',
    certificate_name: '=1+1',
    expires_at: '2026-11-24T00:00:00Z',
    public_key_algorithm: '  +1',
    signature_algorithm: '@test',
  };
  registerCertificateReport(app, async () => 'permit', () => [row]);
  const safe = await app.inject('/api/reports/certificates');
  assert.equal(safe.statusCode, 200);
  assert.ok(safe.body.includes(`"'=1+1","2026-11-24T00:00:00.000Z","'  +1","'@test"`));
  row.expires_at = '2026-02-30T00:00:00Z';
  const invalid = await app.inject('/api/reports/certificates');
  assert.equal(invalid.statusCode, 502);
  assert.equal(invalid.headers['content-disposition'], undefined);
  assert.doesNotMatch(invalid.body, /2026-02-30/);
});

test('CBOM download is scoped to the independent Reports flag and fixture session', async t => {
  const path = '/api/reports/cbom';
  const standard = buildBff(loadStandardBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  t.after(() => standard.close());
  assert.equal((await standard.inject(path)).statusCode, 404);
  for (const enabled of [false, true]) {
    const { app } = buildFixtureBff({ ...fixtureEnv, BFF_FLAG_NAV_REPORTS: String(enabled) });
    t.after(() => app.close());
    assert.equal((await app.inject({ url: path, headers: { host } })).statusCode, 401);
    const cookie = await fixtureSession(app);
    const download = await app.inject({ url: path, headers: { host, cookie } });
    assert.equal(download.statusCode, enabled ? 200 : 403);
    assert.equal(download.headers['cache-control'], 'no-store');
    if (enabled) {
      assert.equal(download.headers['content-disposition'], 'attachment; filename="cipherctrl-cbom.json"');
      assert.match(String(download.headers['content-type']), /^application\/json/);
      assert.deepEqual(download.json(), cbomFixture);
      assert.equal((await app.inject({ url: path + '?workspace=other', headers: { host, cookie } })).statusCode, 400);
    } else {
      assert.equal(download.headers['content-disposition'], undefined);
    }
  }
});

test('CBOM handler returns safe failures for invalid or oversized artifacts', async t => {
  for (const artifact of [{ ...cbomFixture, specVersion: '1.5' }, { ...cbomFixture, padding: 'x'.repeat(3 * 1024 * 1024) }]) {
    const app = buildBff(loadStandardBffConfig({ BFF_LOG_LEVEL: 'silent' }));
    t.after(() => app.close());
    registerCbomReport(app, { authorize: async () => 'permit', read: () => artifact });
    const result = await app.inject('/api/reports/cbom');
    assert.equal(result.statusCode, 502);
    assert.equal(result.headers['content-disposition'], undefined);
    assert.equal(result.json().code, 'UPSTREAM_ERROR');
  }
});

test('rejects partial or mixed fixture settings and all fixture startup settings in the standard runtime', () => {
  for (const overrides of [
    { BFF_UPSTREAM_ORIGIN: 'http://127.0.0.1:3001' },
    { BFF_POLICY_MODE: 'fixture' },
    { BFF_INVENTORY_MODE: 'live' },
  ]) assert.throws(() => buildFixtureBff({ ...fixtureEnv, ...overrides }), /entire local bundle/);

  for (const settings of [
    { BFF_FIXTURE_SESSION: '1' },
    { BFF_FIXTURE_ORIGIN: 'http://localhost:3000' },
    { BFF_POLICY_MODE: 'fixture' },
    { BFF_INVENTORY_MODE: 'fixture' },
    { BFF_UPSTREAM_ORIGIN: 'http://localhost:3001' },
  ]) assert.throws(() => loadStandardBffConfig({ NODE_ENV: 'production', ...settings }), /BFF_/);
});

test('rejects missing subject, roles, unknown actions and workspace mismatch before evaluation', async () => {
  const evaluate = async () => { assert.fail('Policy should not be reached'); };
  assert.equal(await authorizeInventory(evaluate, undefined, 'inventory:list', workspace), 'unauthenticated');
  assert.equal(await authorizeInventory(evaluate, { ...subject, subjectID: ' ' }, 'inventory:list', workspace), 'unauthenticated');
  assert.equal(await authorizeInventory(evaluate, { ...subject, role: 'reader' }, 'inventory:list', workspace), 'deny');
  assert.equal(await authorizeInventory(evaluate, subject, 'inventory:delete', workspace), 'deny');
  assert.equal(await authorizeInventory(evaluate, subject, 'inventory:read', workspace), 'deny');
  assert.equal(await authorizeInventory(evaluate, subject, 'inventory:list', { workspaceId: 'another-workspace' }), 'deny');
});

test('permits only explicit positive decisions and fails closed on provider errors', async () => {
  for (const [result, expected] of [[true, 'permit'], [false, 'deny'], [undefined, 'unavailable'], [{ allow: true }, 'unavailable']]) {
    assert.equal(await authorizeInventory(async () => result, subject, 'inventory:list', workspace), expected);
  }
  const failure = async () => { throw new Error('Synthetic policy service failure'); };
  assert.equal(await authorizeInventory(failure, subject, 'inventory:list', workspace), 'unavailable');
});

test('the fixture bundle exposes data only for a verified session and owned scope', async (t) => {
  const { app, accessInventory } = buildFixtureBff({ ...fixtureEnv, BFF_FLAG_NAV_CRYPTOBOM: 'true' });
  t.after(() => app.close());
  await app.ready();
  assert.deepEqual(await accessInventory(undefined, 'inventory:list', workspace), { decision: 'unauthenticated' });
  assert.deepEqual(await accessInventory('__Host-cc_fixture_session=' + 'a'.repeat(43), 'inventory:list', workspace), { decision: 'unauthenticated' });

  const session = await fixtureSession(app);

  const list = await accessInventory(session, 'inventory:list', workspace);
  assert.equal(list.decision, 'permit');
  assert.ok(Array.isArray(list.data));
  const assetId = list.data[0].response.items[0].id;
  const detail = await accessInventory(session, 'inventory:read', { ...workspace, assetId });
  assert.equal(detail.decision, 'permit');
  assert.ok(detail.data && !Array.isArray(detail.data));
  assert.equal(detail.data.id, assetId);
  assert.deepEqual(await accessInventory(session, 'inventory:read', { ...workspace, assetId: 'unrecognized' }), { decision: 'deny' });
  assert.deepEqual(await accessInventory(session, 'inventory:read', { workspaceId: 'other', assetId }), { decision: 'deny' });
});

const host = '127.0.0.1:3000';

async function fixtureSession(app: FastifyInstance): Promise<string> {
  const begin = await app.inject({ url: '/api/auth/start', headers: { host } });
  const callback = begin.headers.location;
  const firstCookie = begin.headers['set-cookie'];
  assert.ok(typeof callback === 'string' && typeof firstCookie === 'string');
  const signedIn = await app.inject({ url: callback, headers: { host, cookie: firstCookie.split(';', 1)[0] } });
  const cookies = signedIn.headers['set-cookie'];
  assert.ok(Array.isArray(cookies));
  const session = cookies.find(cookie => cookie.startsWith('__Host-cc_fixture_session='))?.split(';', 1)[0];
  assert.ok(session);
  return session;
}

test('flags default off and recognize only explicitly true registered settings', () => {
  const defaults = loadFeatureFlags({});
  assert.equal(sectionFlags.length, 12);
  assert.deepEqual(Object.keys(defaults), [...sectionFlags]);
  assert.ok(Object.values(defaults).every(value => value === false));
  const flags = loadFeatureFlags({
    BFF_FLAG_NAV_CRYPTOBOM: 'true',
    BFF_FLAG_NAV_OVERVIEW: 'false',
    BFF_FLAG_NAV_HELP: 'TRUE',
    BFF_FLAG_NAV_USERS_ACCESS: 'true',
    BFF_FLAG_NAV_UNKNOWN: 'true',
  });
  assert.deepEqual(Object.keys(flags).filter(key => flags[key as keyof typeof flags]), ['nav.cryptobom', 'nav.users-access']);
});

test('child inherits its parent or requires both flags when independently gated', () => {
  const parent = 'nav.cryptobom';
  const child = 'nav.cryptobom.example';
  assert.equal(isNavigationEnabled({ [child]: true }, parent, child), false);
  assert.equal(isNavigationEnabled({ [parent]: false, [child]: true }, parent, child), false);
  assert.equal(isNavigationEnabled({ [parent]: true }, parent), true);
  assert.equal(isNavigationEnabled({ [parent]: true }, parent, child), false);
  assert.equal(isNavigationEnabled({ [parent]: true, [child]: false }, parent, child), false);
  assert.equal(isNavigationEnabled({ [parent]: true, [child]: true }, parent, child), true);
});

test('protected sections evaluate policy before enforcing parent and child flags', async () => {
  const section = 'nav.cryptobom';
  const child = 'nav.cryptobom.example';
  const flags = { [section]: true, [child]: true };
  assert.equal(await authorizeSection(async () => 'deny', flags, section, child), 'deny');
  assert.equal(await authorizeSection(async () => 'unavailable', {}, section), 'unavailable');
  assert.equal(await authorizeSection(async () => 'unauthenticated', {}, section), 'unauthenticated');
  assert.equal(await authorizeSection(async () => 'permit', flags, section, child), 'permit');
  assert.equal(await authorizeSection(async () => 'permit', { [section]: true }, section, child), 'deny');
});

test('session-scoped endpoints keep policy and flags independent', async t => {
  const { app, accessInventory } = buildFixtureBff({ ...fixtureEnv, BFF_FLAG_NAV_OVERVIEW: 'true' });
  t.after(() => app.close());
  for (const url of ['/api/config/features', '/api/navigation/access']) {
    const guest = await app.inject({ url, headers: { host } });
    assert.equal(guest.statusCode, 401);
    assert.equal(guest.headers['cache-control'], 'no-store');
  }
  const cookie = await fixtureSession(app);
  const read = (url: string) => app.inject({ url, headers: { host, cookie } });
  const flagResponse = await read('/api/config/features');
  const accessResponse = await read('/api/navigation/access');
  assert.equal(flagResponse.statusCode, 200);
  assert.equal(accessResponse.statusCode, 200);
  assert.equal(flagResponse.headers['cache-control'], 'no-store');
  assert.equal(accessResponse.headers['cache-control'], 'no-store');
  assert.deepEqual(Object.keys(flagResponse.json()), [...sectionFlags]);
  assert.deepEqual(Object.keys(accessResponse.json()), [...sectionFlags]);
  assert.equal(flagResponse.json()['nav.overview'], true);
  assert.equal(accessResponse.json()['nav.overview'], true);
  assert.equal(flagResponse.json()['nav.cryptobom'], false);
  assert.equal(accessResponse.json()['nav.cryptobom'], true);
  assert.deepEqual(await accessInventory(cookie, 'inventory:list', workspace), { decision: 'deny' });
});

test('Overview fixture endpoint requires its own flag and session and returns only supported metrics', async t => {
  const standard = buildBff(loadStandardBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  t.after(() => standard.close());
  assert.equal((await standard.inject('/api/overview')).statusCode, 404);

  for (const enabled of [false, true]) {
    const { app } = buildFixtureBff({ ...fixtureEnv, BFF_FLAG_NAV_OVERVIEW: String(enabled) });
    t.after(() => app.close());
    const guest = await app.inject({ url: '/api/overview', headers: { host } });
    assert.equal(guest.statusCode, 401);
    const cookie = await fixtureSession(app);
    const read = (url: string) => app.inject({ url, headers: { host, cookie } });
    const response = await read('/api/overview');
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.statusCode, enabled ? 200 : 403);
    if (enabled) {
      assert.deepEqual(response.json(), {
        crypto_assets: 3,
        findings_by_severity: { critical: 0, high: 1, medium: 0, low: 0 },
      });
      assert.equal((await read('/api/overview?workspace=other')).statusCode, 400);
      assert.equal((await read('/api/assets')).statusCode, 403);
    }
  }
});

test('Overview demo response is opt-in and rejected in production', async t => {
  const settings = { BFF_FLAG_NAV_OVERVIEW: 'true', BFF_FIXTURE_OVERVIEW_DEMO: '1' };
  assert.throws(() => loadStandardBffConfig({ ...settings, NODE_ENV: 'production' }), /BFF_FIXTURE_/);
  assert.throws(() => buildFixtureBff({ ...fixtureEnv, ...settings, NODE_ENV: 'production' }), /development or test/);
  const { app } = buildFixtureBff({ ...fixtureEnv, ...settings });
  t.after(() => app.close());
  const cookie = await fixtureSession(app);
  const response = await app.inject({ url: '/api/overview', headers: { host, cookie } });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().demo, true);
  assert.equal(response.json().pqc_readiness_score, 42);
  assert.ok(response.json().inventory_by_quantum_status.some((row: { asset_count: number }) => row.asset_count === 0));
});

test('Discovery runs are protected, ordered newest first, paged and redacted', async t => {
  const route = '/api/discovery/runs';
  const standard = buildBff(loadStandardBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  t.after(() => standard.close());
  assert.equal((await standard.inject(route)).statusCode, 404);
  const disabled = buildFixtureBff(fixtureEnv).app;
  t.after(() => disabled.close());
  const disabledCookie = await fixtureSession(disabled);
  assert.equal((await disabled.inject({ url: route, headers: { host, cookie: disabledCookie } })).statusCode, 403);

  const { app } = buildFixtureBff({ ...fixtureEnv, BFF_FLAG_NAV_DISCOVERY: 'true' });
  t.after(() => app.close());
  assert.equal((await app.inject({ url: route, headers: { host } })).statusCode, 401);
  const cookie = await fixtureSession(app);
  const read = (query: string) => app.inject({ url: route + query, headers: { host, cookie } });
  const first = await read('?limit=2');
  assert.equal(first.statusCode, 200);
  assert.equal(first.headers['cache-control'], 'no-store');
  assert.deepEqual(first.json().items.map((run: { status: string }) => run.status), ['running', 'completed']);
  assert.equal(first.json().items[0].finished_at, null);
  assert.equal(first.json().has_next, true);
  const next = await read('?limit=2&offset=2');
  assert.equal(next.json().items[0].status, 'failed');
  assert.equal(next.json().has_next, false);
  assert.equal(Object.hasOwn(next.json().items[0], 'error'), false);
  assert.doesNotMatch(next.body, /Synthetic connector diagnostic|source_id/);
  assert.deepEqual((await read('?offset=10')).json(), { items: [], has_next: false });
  for (const query of ['?limit=0', '?offset=10001', '?offset=1&offset=2', '?workspace=other']) {
    assert.equal((await read(query)).statusCode, 400);
  }
});

test('Discovery tabs fail closed before an inventory read when their mapping is missing', async t => {
  const app = buildBff(loadStandardBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  t.after(() => app.close());
  registerAssetList(app, {
    authorize: async () => 'permit',
    scopedRoute: { path: '/test/discovery/code' },
    read: async () => assert.fail('unresolved mapping must never read inventory'),
  });
  assert.equal((await app.inject('/test/discovery/code')).statusCode, 503);
  assert.equal((await app.inject('/test/discovery/code?type=network')).statusCode, 400);
});

test('Discovery demo tabs apply one server-selected alias and remain isolated from CryptoBOM', async t => {
  const settings = { BFF_FLAG_NAV_DISCOVERY: 'true', BFF_FIXTURE_DISCOVERY_ASSETS: '1' };
  assert.throws(() => buildFixtureBff({ ...fixtureEnv, ...settings, NODE_ENV: 'production' }), /development or test/);
  const { app } = buildFixtureBff({ ...fixtureEnv, ...settings });
  t.after(() => app.close());
  assert.equal((await app.inject({ url: '/api/discovery/code', headers: { host } })).statusCode, 401);
  const cookie = await fixtureSession(app);
  const read = (url: string) => app.inject({ url, headers: { host, cookie } });
  for (const [tab, type] of [['code', 'code'], ['network', 'network'], ['iam', 'iam'],
      ['cloud-kms', 'cloud_kms'], ['infrastructure', 'infrastructure']]) {
    const result = await read(`/api/discovery/${tab}?limit=2`);
    assert.equal(result.statusCode, 200);
    assert.equal(result.json().demo, true);
    assert.deepEqual([...new Set(result.json().items.map((row: { type: string }) => row.type))], [type]);
  }
  const next = await read('/api/discovery/code?limit=2&offset=2');
  assert.equal(next.json().items.length, 1);
  assert.equal(next.json().total, 3);
  assert.equal((await read('/api/discovery/unknown')).statusCode, 404);
  assert.equal((await read('/api/assets')).statusCode, 403);
});
