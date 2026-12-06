import type { FastifyInstance } from 'fastify';
import { beginCognitoLogin, consumeCognitoLogin, type CognitoSettings, type CognitoTransactionStore } from './cognito-transaction';
import { sendPublicError } from './errors';

export interface CognitoLoginOptions {
  settings: CognitoSettings;
  store: CognitoTransactionStore;
  localHttpCookies?: boolean;
  now?: () => number;
  completeLogin(input: {
    code: string;
    verifier: string;
    nonce: string;
    signal: AbortSignal;
    reportRejection?: (reason: 'token_exchange' | 'token_validation' | 'group_not_allowed') => void;
  }): Promise<{ sessionCookie: string } | { verified: true } | undefined>;
}

function readBinding(header: string | undefined, bindingCookie: string): string | undefined {
  const prefix = bindingCookie + '=';
  const values = header?.split(';').map(part => part.trim()).filter(part => part.startsWith(prefix)) ?? [];
  return values.length === 1 ? values[0].slice(prefix.length) : undefined;
}

export function registerCognitoLogin(app: FastifyInstance, options: CognitoLoginOptions): void {
  const now = options.now ?? Date.now;
  const host = new URL(options.settings.callbackUrl).host;
  const bindingCookie = options.localHttpCookies ? 'cc_local_cognito_signin' : '__Host-cc_cognito_signin';
  const secure = options.localHttpCookies ? '' : '; Secure';
  const cookie = (value: string, seconds: number) =>
    `${bindingCookie}=${value}; Path=/; Max-Age=${seconds}${secure}; HttpOnly; SameSite=Lax`;
  app.register(async scope => {
    scope.addHook('onRequest', (request, reply, done) => {
      reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer');
      if (request.headers.host !== host) {
        sendPublicError(reply, request.id, 403);
        return;
      }
      done();
    });

    scope.get<{ Querystring: { returnTo?: unknown } }>('/api/auth/start', async (request, reply) => {
      if (request.headers['sec-fetch-site'] === 'cross-site') return sendPublicError(reply, request.id, 403);
      try {
        const started = now();
        const transaction = await beginCognitoLogin(options.settings, options.store, request.query.returnTo, started);
        return reply.header('set-cookie', cookie(transaction.browserBinding, (transaction.expiresAt - started) / 1000))
          .redirect(transaction.authorizationUrl, 303);
      } catch (error) {
        request.log.error({
          errorName: error instanceof Error ? error.name : 'UnknownError',
        }, 'Cognito login start failed');
        return sendPublicError(reply, request.id, 503);
      }
    });

    scope.get<{ Querystring: { state?: unknown; code?: unknown; error?: unknown } }>('/api/auth/callback', async (request, reply) => {
      const { state, code, error } = request.query;
      const binding = readBinding(request.headers.cookie, bindingCookie);
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(5000)]);
      const reportRejection = (reason: string) => {
        request.log.warn({ reason }, 'Cognito callback rejected');
      };
      try {
        const transaction = await consumeCognitoLogin(options.store, state, binding, now());
        if (!transaction) {
          reportRejection(binding ? 'invalid_or_expired_transaction' : 'missing_browser_binding');
          return sendPublicError(reply, request.id, 401);
        }
        reply.header('set-cookie', cookie('', 0));
        if (error !== undefined || typeof code !== 'string' || !code || code.length > 2048) {
          return sendPublicError(reply, request.id, 401);
        }
        if (signal.aborted) return sendPublicError(reply, request.id, 504);
        const authenticated = await options.completeLogin({
          code, verifier: transaction.verifier, nonce: transaction.nonce, signal, reportRejection,
        });
        if (signal.aborted) return sendPublicError(reply, request.id, 504);
        if (!authenticated) return sendPublicError(reply, request.id, 401);
        if ('verified' in authenticated) {
          return reply.type('text/plain').send('Cognito sign-in and token verification succeeded. No CipherCtrl session was created.');
        }
        return reply.header('set-cookie', authenticated.sessionCookie).redirect(transaction.returnTo, 303);
      } catch {
        return sendPublicError(reply, request.id, signal.aborted ? 504 : 503);
      }
    });
  });
}
