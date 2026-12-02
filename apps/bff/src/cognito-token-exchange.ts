import type { CognitoSettings } from './cognito-transaction';

interface TokenExchangeInput {
  code: string;
  verifier: string;
  signal: AbortSignal;
}

export async function exchangeCognitoCode(
  settings: CognitoSettings,
  clientSecret: string,
  input: TokenExchangeInput,
  send: typeof fetch = fetch,
): Promise<{ accessToken: string; idToken: string } | undefined> {
  const endpoint = new URL('/oauth2/token', settings.domain);
  if (endpoint.origin !== settings.domain || endpoint.protocol !== 'https:' || !clientSecret) {
    throw new Error('Invalid token exchange configuration.');
  }
  const authorization = Buffer.from(`${settings.clientId}:${clientSecret}`).toString('base64');
  const response = await send(endpoint, {
    method: 'POST',
    headers: { authorization: 'Basic ' + authorization, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: input.code,
      code_verifier: input.verifier,
      redirect_uri: settings.callbackUrl,
    }),
    redirect: 'error',
    signal: input.signal,
  });
  if (response.status === 400) return undefined;
  if (!response.ok) throw new Error('Cognito token exchange unavailable.');
  const payload: unknown = await response.json();
  if (typeof payload !== 'object' || payload === null ||
      !('access_token' in payload) || typeof payload.access_token !== 'string' || !payload.access_token ||
      !('id_token' in payload) || typeof payload.id_token !== 'string' || !payload.id_token ||
      !('token_type' in payload) || payload.token_type !== 'Bearer') {
    throw new Error('Invalid Cognito token response.');
  }
  // The caller must verify both tokens before creating a session.
  return { accessToken: payload.access_token, idToken: payload.id_token };
}
