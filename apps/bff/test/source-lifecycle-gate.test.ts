import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildFixtureBff } from '../fixture/app';
import { buildBff } from '../src/app';
import { loadStandardBffConfig } from '../src/config';

const host = '127.0.0.1:3000';
const sourceId = '0abc1dba-b2ed-4d47-acc0-52366c6b7ea6';

async function signIn(app: FastifyInstance): Promise<string> {
  const start = await app.inject({ url: '/api/auth/start', headers: { host } });
  const challenge = start.headers['set-cookie'];
  assert.ok(typeof challenge === 'string' && start.headers.location);
  const session = await app.inject({ url: start.headers.location, headers: { host, cookie: challenge.split(';')[0] } });
  const cookies = session.headers['set-cookie'];
  assert.ok(Array.isArray(cookies));
  const cookie = cookies.find(value => value.startsWith('__Host-cc_fixture_session='));
  assert.ok(cookie);
  return cookie.split(';')[0];
}

test('CC-25 keeps unapproved source writes and job or run status routes closed', async t => {
  const standard = buildBff(loadStandardBffConfig({ BFF_LOG_LEVEL: 'silent' }));
  const { app } = buildFixtureBff({
    BFF_FIXTURE_SESSION: '1', NODE_ENV: 'test', BFF_LOG_LEVEL: 'silent', BFF_FLAG_NAV_INTEGRATIONS: 'true',
  });
  t.after(() => Promise.all([standard.close(), app.close()]));
  const cookie = await signIn(app);
  const headers = { host, cookie };
  const before = await app.inject({ url: '/api/integrations/sources', headers });
  assert.equal(before.statusCode, 200);
  const source = '/api/integrations/sources/' + sourceId;
  for (const runtime of [standard, app]) {
    for (const [method, url] of [
      ['POST', '/api/integrations/sources'], ['PATCH', source], ['POST', source + '/test'],
      ['POST', source + '/run'], ['GET', '/api/integrations/jobs/' + sourceId], ['GET', '/api/integrations/runs/' + sourceId],
    ] as const) {
      const result = await runtime.inject({ method, url, headers });
      assert.equal(result.statusCode, 404, method + ' ' + url);
    }
  }
  const after = await app.inject({ url: '/api/integrations/sources', headers });
  assert.deepEqual(after.json(), before.json());
});

test('CC-26 keeps provider redirects, callbacks and external workflow actions unavailable', async t => {
  const { app } = buildFixtureBff({
    BFF_FIXTURE_SESSION: '1', NODE_ENV: 'test', BFF_LOG_LEVEL: 'silent', BFF_FLAG_NAV_INTEGRATIONS: 'true',
  });
  t.after(() => app.close());
  const cookie = await signIn(app);
  const headers = { host, cookie };
  const paths = [
    ['GET', '/api/integrations/providers/example/oauth/start'],
    ['GET', '/api/integrations/providers/example/oauth/callback'],
    ['POST', '/api/integrations/providers/example/disconnect'],
    ['POST', '/api/integrations/workflows/example'],
    ['POST', '/internal/connectors/register'],
  ] as const;
  for (const [method, url] of paths) {
    const result = await app.inject({ method, url, headers });
    assert.equal(result.statusCode, 404);
    assert.equal(result.headers.location, undefined);
    assert.equal(result.headers['set-cookie'], undefined);
  }
});
