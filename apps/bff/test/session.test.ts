import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildFixtureBff } from '../fixture/app';
import { buildBff } from '../src/app';
import { loadBffConfig } from '../src/config';

const host = '127.0.0.1:3000';
const origin = `http://${host}`;
const env = { NODE_ENV: 'test', BFF_FIXTURE_SESSION: '1', BFF_LOG_LEVEL: 'silent' };
const sessionName = '__Host-cc_fixture_session';
const challengeName = '__Host-cc_fixture_signin';

function getCookie(header: string | string[] | undefined, name: string): string {
  const candidates = typeof header === 'string' ? [header] : (header ?? []);
  const found = candidates.find(value => value.startsWith(`${name}=`));
  assert.ok(found, `Missing cookie ${name}`);
  return found;
}

async function beginSignIn(app: FastifyInstance, returnTo: string) {
  const query = new URLSearchParams({ returnTo });
  const response = await app.inject({ url: `/api/auth/start?${query}`, headers: { host } });
  assert.equal(response.statusCode, 303);
  assert.equal(response.headers['cache-control'], 'no-store');
  const challenge = getCookie(response.headers['set-cookie'], challengeName);
  assert.match(challenge, /; Max-Age=60; Secure; HttpOnly; SameSite=Lax$/);
  const callback = response.headers.location;
  assert.ok(typeof callback === 'string');
  assert.match(callback, /^\/api\/auth\/callback\?state=/);
  return { callback, challengeCookie: challenge.split(';', 1)[0] };
}

async function signIn(app: FastifyInstance, returnTo = '/', previousSession?: string) {
  const { callback, challengeCookie } = await beginSignIn(app, returnTo);
  const cookie = previousSession ? `${challengeCookie}; ${previousSession}` : challengeCookie;
  const response = await app.inject({ url: callback, headers: { host, cookie } });
  assert.equal(response.statusCode, 303);
  const session = getCookie(response.headers['set-cookie'], sessionName);
  assert.match(session, /; Path=\/; Max-Age=1800; Secure; HttpOnly; SameSite=Lax$/);
  assert.match(getCookie(response.headers['set-cookie'], challengeName), /; Max-Age=0;/);
  return { location: response.headers.location, cookie: session.split(';', 1)[0] };
}

function readSession(app: FastifyInstance, cookie?: string) {
  return app.inject({ url: '/api/session', headers: cookie ? { host, cookie } : { host } });
}

test('fixture startup requires explicit dev/test opt-in and a loopback origin', async (t) => {
  assert.throws(() => buildFixtureBff({ BFF_FIXTURE_SESSION: '1' }), /explicit development or test/);
  assert.throws(() => buildFixtureBff({ ...env, NODE_ENV: 'production' }), /explicit development or test/);
  assert.throws(() => buildFixtureBff({ NODE_ENV: 'development' }), /explicit development or test/);
  assert.throws(() => buildFixtureBff({ ...env, BFF_FIXTURE_ORIGIN: 'https://example.invalid' }), /loopback/);

  const normal = buildBff(loadBffConfig(env));
  t.after(() => normal.close());
  const unavailable = await normal.inject('/api/auth/start');
  assert.equal(unavailable.statusCode, 404);
  assert.equal(unavailable.headers['set-cookie'], undefined);
});

test('issues a session only after the matching one-time sign-in callback', async (t) => {
  const { app } = buildFixtureBff(env);
  t.after(() => app.close());
  const guest = await readSession(app);
  assert.equal(guest.statusCode, 401);
  assert.equal(guest.json().code, 'AUTHENTICATION_REQUIRED');

  const pending = await beginSignIn(app, '/cryptobom?q=example');
  const denied = await app.inject({ url: pending.callback, headers: { host } });
  assert.equal(denied.statusCode, 403);

  const response = await app.inject({ url: pending.callback, headers: { host, cookie: pending.challengeCookie } });
  assert.equal(response.statusCode, 303);
  assert.equal(response.headers.location, '/cryptobom?q=example');
  const sessionCookie = getCookie(response.headers['set-cookie'], sessionName);
  assert.match(sessionCookie, /; Path=\/; Max-Age=1800; Secure; HttpOnly; SameSite=Lax$/);
  const session = await readSession(app, sessionCookie.split(';', 1)[0]);
  assert.equal(session.statusCode, 200);
  assert.equal(session.headers['cache-control'], 'no-store');
  assert.partialDeepStrictEqual(session.json(), {
    subjectID: 'fixture-analyst-001',
    workspaceId: 'fixture-workspace',
    role: 'analyst',
    displayName: 'Fixture Analyst',
  });
  assert.match(session.json().csrfToken, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(!session.body.includes(sessionCookie.split(';', 1)[0].slice(sessionName.length + 1)));

  const replay = await app.inject({ url: pending.callback, headers: { host, cookie: pending.challengeCookie } });
  assert.equal(replay.statusCode, 403);
});

test('uses a safe fallback for malformed, external or API return paths', async (t) => {
  const { app } = buildFixtureBff(env);
  t.after(() => app.close());
  for (const target of ['https://example.invalid', '//example.invalid', '/%2fexample.invalid', '/\\example.invalid', '/bad%ZZ', '/path/../api/session']) {
    const session = await signIn(app, target);
    assert.equal(session.location, '/', target);
  }
});

test('expires sign-in challenges and rotates and expires fixture sessions', async (t) => {
  let time = Date.parse('2026-11-24T12:00:00Z');
  const { app } = buildFixtureBff(env, () => time);
  t.after(() => app.close());

  const pending = await beginSignIn(app, '/');
  time += 60_000;
  const expired = await app.inject({ url: pending.callback, headers: { host, cookie: pending.challengeCookie } });
  assert.equal(expired.statusCode, 403);

  const first = await signIn(app);
  const second = await signIn(app, '/', first.cookie);
  assert.notEqual(second.cookie, first.cookie);
  assert.equal((await readSession(app, first.cookie)).statusCode, 401);
  assert.equal((await readSession(app, second.cookie)).statusCode, 200);

  time += 30 * 60_000;
  assert.equal((await readSession(app, second.cookie)).statusCode, 401);
});

test('requires same-origin and session CSRF proof before revoking the session on logout', async (t) => {
  const { app } = buildFixtureBff(env);
  t.after(() => app.close());
  const { cookie } = await signIn(app);
  const csrfToken: string = (await readSession(app, cookie)).json().csrfToken;
  const logout = (headers: Record<string, string>) => app.inject({
    method: 'POST', url: '/api/auth/logout', headers: { host, cookie, ...headers },
  });

  assert.equal((await logout({ origin })).statusCode, 403);
  assert.equal((await logout({ origin: 'https://example.invalid', 'x-csrf-token': csrfToken })).statusCode, 403);
  assert.equal((await logout({ origin, 'x-csrf-token': 'x'.repeat(43) })).statusCode, 403);
  assert.equal((await readSession(app, cookie)).statusCode, 200);

  const revoked = await logout({ origin, 'x-csrf-token': csrfToken });
  assert.equal(revoked.statusCode, 204);
  assert.equal(revoked.body, '');
  assert.match(getCookie(revoked.headers['set-cookie'], sessionName), /; Max-Age=0; Secure; HttpOnly; SameSite=Lax$/);
  assert.equal((await readSession(app, cookie)).statusCode, 401);
});

test('rejects cross-site navigation and unexpected host headers for fixture sign-in', async (t) => {
  const { app } = buildFixtureBff(env);
  t.after(() => app.close());

  const wrongHost = await app.inject({ url: '/api/auth/start', headers: { host: 'example.invalid' } });
  assert.equal(wrongHost.statusCode, 403);
  assert.equal(wrongHost.headers['set-cookie'], undefined);
  const crossSite = await app.inject({ url: '/api/auth/start', headers: { host, 'sec-fetch-site': 'cross-site' } });
  assert.equal(crossSite.statusCode, 403);
  assert.equal(crossSite.headers['set-cookie'], undefined);
});
