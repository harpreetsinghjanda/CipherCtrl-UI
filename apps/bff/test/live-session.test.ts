import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLiveSessionService, type LiveSession, type LiveSessionStore } from '../src/live-session';
import { pilotIssuer } from '../src/cognito-smoke';
import { registerPilotSessionRoutes } from '../src/cognito-pilot';
import { buildBff } from '../src/app';
import { loadBffConfig } from '../src/config';
import { getFixtureAsset, listFixtureAssets } from '../fixture/inventory';
import { buildFixtureBff } from '../fixture/app';
import type { SectionFlag } from '../src/navigation';

const cognitoAuthorization = { group: 'CipherCtrlAnalysts', issuer: pilotIssuer };
const minute = 60_000;
const identity = { subjectID: 'analyst', role: 'analyst', displayName: 'Analyst', workspaceIds: ['workspace'] };

test('local HTTP sessions use a host-only cookie that can be read and cleared', async () => {
  const sessions = createLiveSessionService(testStore(), {}, () => 0, true);
  const issued = await sessions.issue(identity, 'access-token', minute);
  assert.ok(issued);
  assert.match(issued.sessionCookie, /^cc_local_session=[\w-]+; Path=\/; Max-Age=60; HttpOnly; SameSite=Lax$/);
  const cookie = issued.sessionCookie.split(';')[0];
  const session = await sessions.read(cookie);
  assert.equal(session?.subjectID, identity.subjectID);
  assert.equal(await sessions.signOut(cookie, session?.csrfToken), true);
  assert.equal(await sessions.read(cookie), undefined);
  assert.equal(sessions.expiredCookie(), 'cc_local_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
});

test('Cognito pilot fixture exposes all delivered read routes behind the same session', async t => {
  const sessions = createLiveSessionService(testStore(), {}, () => 0);
  const app = buildBff(loadBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  const sections = new Set<SectionFlag>(['nav.overview', 'nav.discovery', 'nav.cryptobom', 'nav.graph', 'nav.reports', 'nav.risk', 'nav.integrations']);
  const env = {
    ...Object.fromEntries([...sections].map(section => ['BFF_FLAG_' + section.replace('.', '_').toUpperCase(), 'true'])),
    BFF_FIXTURE_GRAPH: '1', BFF_FIXTURE_RISK: '1',
  };
  registerPilotSessionRoutes(app, sessions, env, undefined, sections);
  let reads = 0;
  buildFixtureBff(env, () => 0, { app, async permitsFixture(cookie) {
    reads++;
    const session = await sessions.read(cookie);
    return session?.subjectID === identity.subjectID && session.workspaceId === 'pilot-workspace';
  } });
  t.after(() => app.close());
  const issued = await sessions.issue({ ...identity, workspaceIds: ['pilot-workspace'], cognitoAuthorization }, 'token', minute);
  assert.ok(issued);
  const host = 'localhost:4200';
  const headers = { host, cookie: issued.sessionCookie.split(';')[0] };
  const grants = await app.inject({ url: '/api/navigation/access', headers });
  assert.deepEqual(new Set(Object.keys(grants.json()).filter(section => grants.json()[section])), sections);
  const routes = ['/api/overview', '/api/discovery/runs', '/api/assets', '/api/graph', '/api/risk',
    '/api/reports/cbom', '/api/integrations/sources'];
  for (const url of routes) {
    assert.equal((await app.inject({ url, headers: { host } })).statusCode, 401, url);
    assert.equal((await app.inject({ url, headers })).statusCode, 200, url);
  }
  assert.equal(reads, routes.length * 2);
});

function testStore(): LiveSessionStore {
  const sessions = new Map<string, LiveSession>();
  return {
    async create(key, session) { sessions.set(key, session); },
    async touch(key, now, idle) {
      const session = sessions.get(key);
      if (!session || session.expiresAt <= now || session.hardExpiry <= now) return undefined;
      session.expiresAt = Math.min(session.hardExpiry, now + idle);
      return session;
    },
    async revoke(key, csrfToken) {
      return sessions.get(key)?.csrfToken === csrfToken && sessions.delete(key);
    },
  };
}

test('requires exactly one valid workspace and an Analyst identity', async () => {
  const service = createLiveSessionService(testStore(), {}, () => 0);
  for (const workspaceIds of [[], ['one', 'two'], [' '], ['bad\nvalue']]) {
    assert.equal(await service.issue({ ...identity, workspaceIds }, 'token', minute), undefined);
  }
  assert.equal(await service.issue({ ...identity, role: 'reader' }, 'token', minute), undefined);
});

test('enforces idle and hard expiry independently of store cleanup', async () => {
  const store = testStore();
  let now = 0;
  const service = createLiveSessionService(store, {}, () => now);
  const issued = await service.issue(identity, 'access-token', 23 * minute);
  assert.ok(issued);
  assert.match(issued.sessionCookie, /Max-Age=1380; Secure; HttpOnly; SameSite=Lax/);
  const cookie = issued.sessionCookie.split(';')[0];
  now = 10 * minute;
  assert.equal((await service.read(cookie))?.expiresAt, 23 * minute);
  now = 23 * minute;
  assert.equal(await service.read(cookie), undefined);
  const idle = await service.issue(identity, 'access-token', now + 120 * minute);
  assert.ok(idle);
  assert.match(idle.sessionCookie, /Max-Age=3600/);
  now += 15 * minute;
  assert.equal(await service.read(idle.sessionCookie.split(';')[0]), undefined);
});

test('uses configurable limits and invalidates a session across service instances', async () => {
  const store = testStore();
  const env = { BFF_SESSION_IDLE_MINUTES: '5', BFF_SESSION_ABSOLUTE_MINUTES: '20' };
  const issuing = createLiveSessionService(store, env, () => 0);
  const reading = createLiveSessionService(store, env, () => minute);
  const issued = await issuing.issue(identity, 'token', 60 * minute);
  assert.ok(issued);
  assert.match(issued.sessionCookie, /Max-Age=1200/);
  const cookie = issued.sessionCookie.split(';')[0];
  const session = await reading.read(cookie);
  assert.ok(session);
  assert.equal(session.expiresAt, 6 * minute);
  assert.equal(await reading.signOut(cookie, 'x'.repeat(43)), false);
  assert.equal(await issuing.signOut(cookie, session.csrfToken), true);
  assert.equal(await reading.read(cookie), undefined);
});

test('pilot session returns no tokens and sign-out invalidates the session before Cognito redirect', async t => {
  const sessions = createLiveSessionService(testStore(), {}, () => 0);
  const app = buildBff(loadBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  registerPilotSessionRoutes(app, sessions, {});
  t.after(() => app.close());
  const issued = await sessions.issue({ ...identity, workspaceIds: ['pilot-workspace'], cognitoAuthorization }, 'private-access-token', minute);
  assert.ok(issued);
  const headers = { host: 'localhost:4200', cookie: issued.sessionCookie.split(';')[0] };
  const read = await app.inject({ url: '/api/session', headers });
  assert.equal(read.statusCode, 200);
  assert.doesNotMatch(read.body, /private-access-token/);
  const { csrfToken } = read.json();
  const request = { method: 'POST' as const, url: '/api/auth/logout' };
  assert.equal((await app.inject({ ...request, headers })).statusCode, 403);
  const logout = await app.inject({
    ...request, headers: { ...headers, origin: 'http://localhost:4200', 'x-csrf-token': csrfToken },
  });
  assert.equal(logout.statusCode, 200);
  assert.equal(logout.cookies[0]?.maxAge, 0);
  assert.equal((await app.inject({ url: '/api/session', headers })).statusCode, 401);
  const next = await app.inject({ url: logout.json().continueTo, headers });
  assert.equal(next.statusCode, 303);
  const target = new URL(String(next.headers.location));
  assert.equal(target.pathname, '/logout');
  assert.equal(target.searchParams.get('logout_uri'), 'http://localhost:4200/login');
});

test('Cognito pilot fixture grants read-only CryptoBOM to an analyst in the pilot workspace', async t => {
  const sessions = createLiveSessionService(testStore(), {}, () => 0);
  const app = buildBff(loadBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  const disabled = buildBff(loadBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  const inventory = { list: listFixtureAssets, detail: getFixtureAsset, filterOptions: undefined };
  registerPilotSessionRoutes(app, sessions, { BFF_FLAG_NAV_CRYPTOBOM: 'true' }, inventory);
  registerPilotSessionRoutes(disabled, sessions, {}, inventory);
  t.after(async () => { await app.close(); await disabled.close(); });
  const host = 'localhost:4200';
  assert.equal((await app.inject({ url: '/api/assets', headers: { host } })).statusCode, 401);
  const makeHeaders = async (workspaceId: string, subjectID = identity.subjectID) => {
    const issued = await sessions.issue({ ...identity, subjectID, workspaceIds: [workspaceId], cognitoAuthorization }, 'test-token', minute);
    assert.ok(issued);
    return { host, cookie: issued.sessionCookie.split(';')[0] };
  };
  const headers = await makeHeaders('pilot-workspace');
  const access = await app.inject({ url: '/api/navigation/access', headers });
  assert.deepEqual(Object.entries(access.json()).filter(([, allowed]) => allowed), [['nav.cryptobom', true]]);
  assert.equal((await disabled.inject({ url: '/api/assets', headers })).statusCode, 403);
  const rows = await app.inject({ url: '/api/assets?limit=1', headers });
  assert.equal(rows.statusCode, 200);
  assert.equal(rows.json().items.length, 1);
  const id = rows.json().items[0].id;
  const detail = await app.inject({ url: '/api/assets/' + id, headers });
  assert.equal(detail.statusCode, 200);
  assert.equal(detail.json().id, id);
  assert.equal((await app.inject({ method: 'POST', url: '/api/assets', headers })).statusCode, 404);
  assert.equal((await app.inject({ url: '/api/assets', headers: await makeHeaders('other-workspace') })).statusCode, 403);
  assert.equal((await app.inject({ url: '/api/assets', headers: await makeHeaders('pilot-workspace', 'other-user') })).statusCode, 200);
});

test('hosted sign-out uses the configured Cognito client and public origin', async t => {
  const origin = 'https://pilot.cloudfront.net';
  const domain = 'https://fresh-pilot.auth.eu-west-1.amazoncognito.com';
  const app = buildBff(loadBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  const sessions = createLiveSessionService(testStore(), {});
  registerPilotSessionRoutes(app, sessions, {}, undefined, undefined, origin, {
    domain, clientId: 'fresh-client', callbackUrl: origin + '/api/auth/callback',
  });
  t.after(() => app.close());

  const response = await app.inject({ url: '/api/auth/signed-out', headers: { host: new URL(origin).host } });
  assert.equal(response.statusCode, 303);
  const location = new URL(String(response.headers.location));
  assert.equal(location.origin, domain);
  assert.equal(location.pathname, '/logout');
  assert.equal(location.searchParams.get('client_id'), 'fresh-client');
  assert.equal(location.searchParams.get('logout_uri'), origin + '/login');
});

test('group authorization rejects legacy sessions and sessions from a different group or issuer', async t => {
  const sessions = createLiveSessionService(testStore(), {}, () => 0);
  const app = buildBff(loadBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  const group = 'CipherCtrlAnalysts';
  const issuer = 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_F6ZhzT3iW';
  registerPilotSessionRoutes(app, sessions, {
    BFF_COGNITO_ISSUER: issuer,
  });
  t.after(() => app.close());
  for (const [subjectID, cognitoAuthorization, status] of [
    ['new-user', { group, issuer }, 200],
    ['legacy-user', undefined, 401],
    ['legacy-user', { group: 'Other', issuer }, 401],
    ['legacy-user', { group, issuer: 'https://other.example' }, 401],
  ] as const) {
    const issued = await sessions.issue({ ...identity, workspaceIds: ['pilot-workspace'], subjectID, cognitoAuthorization }, 'test-token', minute);
    assert.ok(issued);
    const headers = { host: 'localhost:4200', cookie: issued.sessionCookie.split(';')[0] };
    const response = await app.inject({ url: '/api/session', headers });
    assert.equal(response.statusCode, status);
    assert.doesNotMatch(response.body, /cognitoAuthorization|test-token/);
  }
});
