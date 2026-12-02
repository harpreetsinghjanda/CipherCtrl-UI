import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { loadCognitoSmoke } from '../src/cognito-smoke';

test('smoke mode is development-only and verifies signed Cognito tokens and nonce', async () => {
  assert.equal(loadCognitoSmoke({}), undefined);
  assert.throws(() => loadCognitoSmoke({ BFF_COGNITO_SMOKE: '1', NODE_ENV: 'production' }));
  assert.throws(() => loadCognitoSmoke({ BFF_COGNITO_SMOKE: '1', NODE_ENV: 'development' }));

  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'test', use: 'sig', alg: 'RS256' };
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const clientId = '43l8mkpg94umm8ni1le3mdstkq';
  const identity = {
    iss: 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_2sZXl4EcX',
    sub: 'analyst', exp: Math.floor(Date.now() / 1000) + 60,
  };
  function jwt(claims: object) {
    const data = encode({ alg: 'RS256', kid: 'test' }) + '.' + encode({ ...identity, ...claims });
    return data + '.' + sign('RSA-SHA256', Buffer.from(data), privateKey).toString('base64url');
  }
  let access = jwt({ client_id: clientId, token_use: 'access' });
  const id = jwt({ aud: clientId, token_use: 'id', nonce: 'expected' });
  const options = loadCognitoSmoke({
    NODE_ENV: 'development', BFF_COGNITO_SMOKE: '1', BFF_COGNITO_CLIENT_SECRET: 'test-only',
  }, async url => String(url).endsWith('/oauth2/token')
    ? Response.json({ token_type: 'Bearer', access_token: access, id_token: id })
    : Response.json({ keys: [key] }));
  assert.ok(options);
  const input = { code: 'code', verifier: 'pkce', nonce: 'expected', signal: new AbortController().signal };
  assert.deepEqual(await options.completeLogin(input), { verified: true });
  assert.equal(await options.completeLogin({ ...input, nonce: 'wrong' }), undefined);
  access = jwt({ client_id: 'wrong', token_use: 'access' });
  assert.equal(await options.completeLogin(input), undefined);
  access = jwt({ client_id: clientId, token_use: 'access', exp: 1 });
  assert.equal(await options.completeLogin(input), undefined);
  access = jwt({ client_id: clientId, token_use: 'access' }).replace(/\.[^.]+$/, '.invalid');
  assert.equal(await options.completeLogin(input), undefined);
});
