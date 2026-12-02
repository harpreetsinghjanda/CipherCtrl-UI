import { createHash, randomBytes } from 'node:crypto';
import { safeReturnTo } from './return-path';

const opaqueToken = /^[A-Za-z0-9_-]{43}$/;
const transactionLifetimeMs = 5 * 60 * 1000;

export interface CognitoTransaction {
  readonly verifier: string;
  readonly nonce: string;
  readonly returnTo: string;
  readonly expiresAt: number;
}

export interface CognitoTransactionStore {
  create(key: string, transaction: CognitoTransaction): Promise<void>;
  // Must retrieve and delete atomically across BFF instances.
  consume(key: string): Promise<CognitoTransaction | undefined>;
}

export interface CognitoSettings {
  readonly domain: string;
  readonly clientId: string;
  readonly callbackUrl: string;
}

function transactionKey(state: string, browserBinding: string): string {
  return createHash('sha256').update(state).update('.').update(browserBinding).digest('hex');
}

export async function beginCognitoLogin(
  settings: CognitoSettings,
  store: CognitoTransactionStore,
  requestedPath: unknown,
  now: number,
) {
  const domain = new URL(settings.domain);
  const callback = new URL(settings.callbackUrl);
  if (domain.protocol !== 'https:' || domain.origin !== settings.domain ||
      callback.href !== callback.origin + '/api/auth/callback' ||
      (callback.protocol !== 'https:' && callback.origin !== 'http://localhost:4200') ||
      !/^[A-Za-z0-9]{1,128}$/.test(settings.clientId)) {
    throw new Error('Invalid Cognito login configuration.');
  }

  const state = randomBytes(32).toString('base64url');
  const browserBinding = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  const expiresAt = now + transactionLifetimeMs;
  const authorizationUrl = new URL('/oauth2/authorize', domain);
  authorizationUrl.search = new URLSearchParams({
    client_id: settings.clientId,
    response_type: 'code',
    redirect_uri: callback.href,
    scope: 'openid',
    state,
    nonce,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  }).toString();

  await store.create(transactionKey(state, browserBinding), {
    verifier, nonce, expiresAt, returnTo: safeReturnTo(requestedPath, callback.origin),
  });
  return { authorizationUrl: authorizationUrl.href, browserBinding, expiresAt };
}

export async function consumeCognitoLogin(
  store: CognitoTransactionStore,
  state: unknown,
  browserBinding: unknown,
  now: number,
): Promise<CognitoTransaction | undefined> {
  if (typeof state !== 'string' || !opaqueToken.test(state) ||
      typeof browserBinding !== 'string' || !opaqueToken.test(browserBinding)) return undefined;
  const transaction = await store.consume(transactionKey(state, browserBinding));
  return transaction && transaction.expiresAt > now ? transaction : undefined;
}
