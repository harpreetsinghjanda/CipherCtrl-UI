import { createPublicKey, verify, type JsonWebKey } from 'node:crypto';
import type { CognitoLoginOptions } from './cognito-login';
import type { CognitoSettings } from './cognito-transaction';
import { exchangeCognitoCode } from './cognito-token-exchange';
import type { CognitoTransaction } from './cognito-transaction';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function verifiedClaims(token: string, keys: unknown[], issuer: string, now: number) {
  if (token.length > 16_384) return undefined;
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return undefined;
  try {
    const header: unknown = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!record(header) || header['alg'] !== 'RS256' || typeof header['kid'] !== 'string') return undefined;
    const key = keys.find(item => record(item) && item['kid'] === header['kid'] &&
      item['kty'] === 'RSA' && item['use'] === 'sig' && item['alg'] === 'RS256');
    if (!key || !verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]),
      createPublicKey({ key: key as JsonWebKey, format: 'jwk' }), Buffer.from(parts[2], 'base64url'))) return undefined;
    const claims: unknown = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!record(claims) || claims['iss'] !== issuer || typeof claims['sub'] !== 'string' || !claims['sub'] ||
        typeof claims['exp'] !== 'number' || !Number.isSafeInteger(claims['exp']) || claims['exp'] <= now ||
        (claims['nbf'] !== undefined && (typeof claims['nbf'] !== 'number' || claims['nbf'] > now))) return undefined;
    return claims;
  } catch {
    return undefined;
  }
}

export const pilotCognito = {
    domain: 'https://eu-west-12szxl4ecx.auth.eu-west-1.amazoncognito.com',
    clientId: '43l8mkpg94umm8ni1le3mdstkq',
    callbackUrl: 'http://localhost:4200/api/auth/callback',
  };
export const pilotIssuer = 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_2sZXl4EcX';

export function loadCognitoSmoke(env: NodeJS.ProcessEnv, send: typeof fetch = fetch): CognitoLoginOptions | undefined {
  const enabled = env.BFF_COGNITO_SMOKE;
  if (enabled === undefined && env.BFF_COGNITO_CLIENT_SECRET === undefined) return undefined;
  if (enabled !== '1' || env.NODE_ENV !== 'development') {
    throw new Error('BFF_COGNITO_SMOKE requires explicit development opt-in.');
  }
  const clientSecret = env.BFF_COGNITO_CLIENT_SECRET;
  if (!clientSecret?.trim()) throw new Error('BFF_COGNITO_CLIENT_SECRET is required for Cognito smoke mode.');

  const transactions = new Map<string, CognitoTransaction>();
  return {
    settings: pilotCognito,
    store: {
      async create(key, transaction) {
        const now = Date.now();
        for (const [id, value] of transactions) if (value.expiresAt <= now) transactions.delete(id);
        if (transactions.size >= 128 || transactions.has(key)) throw new Error('Smoke store unavailable.');
        transactions.set(key, transaction);
      },
      async consume(key) {
        const transaction = transactions.get(key);
        transactions.delete(key);
        return transaction;
      },
    },
    async completeLogin(input) {
      const verified = await verifyCognitoLogin(pilotCognito, pilotIssuer, clientSecret, input, send);
      return verified ? { verified: true } : undefined;
    },
  };
}

export async function verifyCognitoLogin(
  settings: CognitoSettings,
  issuer: string,
  clientSecret: string,
  { code, verifier, nonce, signal, reportRejection }: Parameters<CognitoLoginOptions['completeLogin']>[0],
  send: typeof fetch = fetch,
) {
  const tokens = await exchangeCognitoCode(settings, clientSecret, { code, verifier, signal }, send);
  if (!tokens) {
    reportRejection?.('token_exchange');
    return undefined;
  }
  const response = await send(issuer + '/.well-known/jwks.json', { redirect: 'error', signal });
  if (!response.ok) throw new Error('Cognito keys unavailable.');
  const jwks: unknown = await response.json();
  if (!record(jwks) || !Array.isArray(jwks['keys'])) throw new Error('Invalid Cognito key response.');
  const now = Math.floor(Date.now() / 1000);
  const access = verifiedClaims(tokens.accessToken, jwks['keys'], issuer, now);
  const identity = verifiedClaims(tokens.idToken, jwks['keys'], issuer, now);
  if (!access || !identity || access['token_use'] !== 'access' || access['client_id'] !== settings.clientId ||
      identity['token_use'] !== 'id' || identity['aud'] !== settings.clientId || identity['nonce'] !== nonce ||
      identity['sub'] !== access['sub']) {
    reportRejection?.('token_validation');
    return undefined;
  }
  const groups = access['cognito:groups'];
  return {
    accessToken: tokens.accessToken, expiresAt: Number(access['exp']) * 1000, subject: String(access['sub']),
    groups: Array.isArray(groups) && groups.every(group => typeof group === 'string') ? groups as string[] : [],
  };
}
