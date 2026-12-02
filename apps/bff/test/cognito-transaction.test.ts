import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { beginCognitoLogin, consumeCognitoLogin, type CognitoTransaction, type CognitoTransactionStore } from '../src/cognito-transaction';
import { buildBff } from '../src/app';
import { loadBffConfig } from '../src/config';
import { exchangeCognitoCode } from '../src/cognito-token-exchange';

const settings = {
  domain: 'https://pilot.auth.eu-west-1.amazoncognito.com',
  clientId: 'pilotclient',
  callbackUrl: 'http://localhost:4200/api/auth/callback',
};

function store(): CognitoTransactionStore {
  const items = new Map<string, CognitoTransaction>();
  return {
    async create(key, transaction) { items.set(key, transaction); },
    async consume(key) {
      const transaction = items.get(key);
      items.delete(key);
      return transaction;
    },
  };
}

test('builds a Cognito authorization code request and consumes the bound transaction only once', async () => {
  const transactions = store();
  const start = await beginCognitoLogin(settings, transactions, '/cryptobom?limit=1#results', 1000);
  const authorize = new URL(start.authorizationUrl);
  const params = authorize.searchParams;
  assert.equal(authorize.origin + authorize.pathname, settings.domain + '/oauth2/authorize');
  assert.equal(params.get('redirect_uri'), settings.callbackUrl);
  assert.equal(params.get('response_type'), 'code');
  assert.equal(params.get('code_challenge_method'), 'S256');
  const state = params.get('state');
  assert.equal(await consumeCognitoLogin(transactions, state, 'a'.repeat(43), 1001), undefined);
  const transaction = await consumeCognitoLogin(transactions, state, start.browserBinding, 1001);
  assert.ok(transaction);
  assert.equal(transaction.returnTo, '/cryptobom?limit=1#results');
  assert.equal(params.get('nonce'), transaction.nonce);
  assert.equal(params.get('code_challenge'), createHash('sha256').update(transaction.verifier).digest('base64url'));
  assert.equal(await consumeCognitoLogin(transactions, state, start.browserBinding, 1002), undefined);
});

test('rejects expired callbacks and unsafe configuration and falls back from an external return path', async () => {
  const transactions = store();
  const start = await beginCognitoLogin(settings, transactions, '//example.invalid', 1000);
  const state = new URL(start.authorizationUrl).searchParams.get('state');
  const result = await consumeCognitoLogin(transactions, state, start.browserBinding, 1001);
  assert.equal(result?.returnTo, '/');

  const expired = await beginCognitoLogin(settings, transactions, '/', 1000);
  assert.equal(await consumeCognitoLogin(transactions, new URL(expired.authorizationUrl).searchParams.get('state'),
    expired.browserBinding, expired.expiresAt), undefined);
  await assert.rejects(beginCognitoLogin({ ...settings, callbackUrl: 'http://example.invalid/api/auth/callback' },
    transactions, '/', 1000), /Invalid Cognito login configuration/);
});

test('redirects with a secure binding cookie and completes a cross-site callback only once', async t => {
  let completions = 0;
  const app = buildBff(loadBffConfig({}), undefined, {
    settings, store: store(), now: () => 1000,
    async completeLogin({ code, verifier, nonce, signal }) {
      assert.equal(code, 'test-code');
      assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
      assert.match(nonce, /^[A-Za-z0-9_-]{43}$/);
      const tokens = await exchangeCognitoCode(settings, 'test-secret', { code, verifier, signal }, async (url, init) => {
        assert.equal(String(url), settings.domain + '/oauth2/token');
        assert.equal(init?.redirect, 'error');
        assert.equal(init?.signal, signal);
        assert.equal(new Headers(init?.headers).get('authorization'), 'Basic ' + Buffer.from('pilotclient:test-secret').toString('base64'));
        const form = new URLSearchParams(String(init?.body));
        assert.equal(form.get('code_verifier'), verifier);
        assert.equal(form.get('redirect_uri'), settings.callbackUrl);
        return Response.json({ token_type: 'Bearer', access_token: 'test-access', id_token: 'test-id', refresh_token: 'ignored' });
      });
      assert.deepEqual(tokens, { accessToken: 'test-access', idToken: 'test-id' });
      completions++;
      return { sessionCookie: '__Host-cc_session=test; Secure; HttpOnly; Path=/' };
    },
  });
  t.after(() => app.close());
  const headers = { host: 'localhost:4200' };
  const start = await app.inject({ url: '/api/auth/start?returnTo=%2Fcryptobom', headers });
  assert.equal(start.statusCode, 303);
  assert.equal(start.headers['cache-control'], 'no-store');
  const binding = start.cookies[0];
  assert.ok(binding.secure && binding.httpOnly);
  assert.equal(binding.sameSite?.toLowerCase(), 'lax');
  const authorization = new URL(String(start.headers.location));
  const url = '/api/auth/callback?code=test-code&state=' + authorization.searchParams.get('state');
  assert.equal((await app.inject({ url, headers })).statusCode, 401);
  const callback = { url, headers: { ...headers, cookie: `${binding.name}=${binding.value}`, 'sec-fetch-site': 'cross-site' } };
  const response = await app.inject(callback);
  assert.equal(response.statusCode, 303);
  assert.equal(response.headers.location, '/cryptobom');
  assert.equal(response.cookies.find(cookie => cookie.name === binding.name)?.maxAge, 0);
  assert.equal(response.cookies.find(cookie => cookie.name === '__Host-cc_session')?.value, 'test');
  assert.equal((await app.inject(callback)).statusCode, 401);
  assert.equal(completions, 1);
});

test('keeps live login opt-in and returns a safe error when the transaction store is unavailable', async t => {
  const config = loadBffConfig({});
  const standard = buildBff(config);
  const app = buildBff(config, undefined, {
    settings, store: {
      ...store(),
      async create() { throw new Error('private store diagnostic'); },
    },
    async completeLogin() { return undefined; },
  });
  t.after(async () => { await app.close(); await standard.close(); });
  const url = '/api/auth/start';
  assert.equal((await standard.inject(url)).statusCode, 404);
  assert.equal((await app.inject({ url, headers: { host: 'unexpected.invalid' } })).statusCode, 403);
  const response = await app.inject({ url, headers: { host: 'localhost:4200' } });
  assert.equal(response.statusCode, 503);
  assert.equal(response.headers['set-cookie'], undefined);
  assert.doesNotMatch(response.body, /private store diagnostic/);
});
