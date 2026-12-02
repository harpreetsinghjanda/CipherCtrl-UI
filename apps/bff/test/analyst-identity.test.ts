import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAnalystIdentityClient } from '../src/analyst-identity';
import { createLiveSessionService } from '../src/live-session';
import { completeAnalystLogin } from '../src/complete-analyst-login';

const origin = 'https://pilot-api.example.invalid';
const signal = new AbortController().signal;
const profile = { subjectID: 'principal-123', display_name: 'Pilot Analyst', role: 'analyst' };

test('forwards a Bearer token and issues a session only for one assigned workspace', async () => {
  let workspaceIds: unknown = ['workspace-456'];
  const read = createAnalystIdentityClient(origin, async (url, request) => {
    assert.equal(String(url), origin + '/v1/auth/me');
    assert.equal(new Headers(request?.headers).get('authorization'), 'Bearer test-token');
    assert.equal(request?.redirect, 'error');
    assert.equal(request?.signal, signal);
    return Response.json({ ...profile, workspaceIds });
  });
  let creates = 0;
  const session = createLiveSessionService({
    async create(_key, record) {
      assert.equal(record.workspaceId, 'workspace-456');
      creates++;
    },
    async touch() { return undefined; },
    async revoke() { return false; },
  }, {}, () => 0);
  for (workspaceIds of [undefined, null, 'workspace-456', [], ['', 'workspace-456'], ['duplicate', 'duplicate'], [' workspace'], [1]]) {
    assert.equal(await read('test-token', signal), undefined);
  }
  workspaceIds = ['workspace-456'];
  const callback = { code: 'code', verifier: 'verifier', nonce: 'nonce', signal };
  const rejected = completeAnalystLogin(async () => undefined, read, session);
  assert.equal(await rejected(callback), undefined);
  const complete = completeAnalystLogin(async () => ({ accessToken: 'test-token', expiresAt: 60_000, subject: 'principal-123' }), read, session);
  assert.ok(await complete(callback));
  workspaceIds = ['one', 'two'];
  assert.equal(await complete(callback), undefined);
  assert.equal(creates, 1);
});

test('distinguishes authentication denials from identity API outages', async () => {
  for (const status of [401, 403]) {
    const read = createAnalystIdentityClient(origin, async () => new Response(null, { status }));
    assert.equal(await read('test-token', signal), undefined);
  }
  const read = createAnalystIdentityClient(origin, async () => new Response('private error', { status: 503 }));
  await assert.rejects(read('test-token', signal), { message: 'Identity API unavailable.' });
  assert.throws(() => createAnalystIdentityClient('http://pilot-api.example.invalid'));
});
