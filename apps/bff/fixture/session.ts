import { safeReturnTo } from '../src/return-path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { sendPublicError } from '../src/errors';
import { fixtureAnalyst } from './identity';

const sessionCookie = '__Host-cc_fixture_session';
const challengeCookie = '__Host-cc_fixture_signin';
const challengeSeconds = 60;
const sessionSeconds = 30 * 60;
const storeLimit = 256;

interface Challenge {
  expiresAt: number;
  returnTo: string;
}

interface Session {
  expiresAt: number;
  csrfToken: string;
}

export function registerFixtureSessions(app: FastifyInstance, origin: string, now: () => number) {
  const host = new URL(origin).host;
  const challenges = new Map<string, Challenge>();
  const sessions = new Map<string, Session>();

  app.addHook('onRequest', (request, reply, done) => {
    reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer');
    if (request.headers.host !== host || request.headers['sec-fetch-site'] === 'cross-site') {
      sendPublicError(reply, request.id, 403);
      return;
    }

    done();
  });

  app.get<{ Querystring: { returnTo?: unknown } }>('/api/auth/start', async (request, reply) => {
    const time = now();
    prune(challenges, time);
    const previous = readCookie(request.headers.cookie, challengeCookie);
    if (previous) challenges.delete(previous);
    if (challenges.size >= storeLimit) return sendPublicError(reply, request.id, 503);

    const state = token();
    challenges.set(state, {
      expiresAt: time + challengeSeconds * 1000,
      returnTo: safeReturnTo(request.query.returnTo, origin),
    });
    return reply.header('set-cookie', cookie(challengeCookie, state, challengeSeconds))
      .redirect(`/api/auth/callback?state=${state}`, 303);
  });

  app.get<{ Querystring: { state?: unknown } }>('/api/auth/callback', async (request, reply) => {
    const time = now();
    const state = readCookie(request.headers.cookie, challengeCookie);
    if (!state || !matchesToken(request.query.state, state)) {
      return sendPublicError(reply, request.id, 403);
    }

    const challenge = active(challenges, state, time);
    if (!challenge) return sendPublicError(reply, request.id, 403);

    prune(sessions, time);
    const previous = readCookie(request.headers.cookie, sessionCookie);
    if (previous) sessions.delete(previous);
    if (sessions.size >= storeLimit) return sendPublicError(reply, request.id, 503);

    challenges.delete(state);
    const sessionId = token();
    sessions.set(sessionId, {
      expiresAt: time + sessionSeconds * 1000,
      csrfToken: token(),
    });
    return reply.header('set-cookie', [
      cookie(challengeCookie, '', 0),
      cookie(sessionCookie, sessionId, sessionSeconds),
    ]).redirect(challenge.returnTo, 303);
  });

  app.get('/api/session', async (request, reply) => {
    const session = active(sessions, readCookie(request.headers.cookie, sessionCookie), now());
    if (!session) return sendPublicError(reply, request.id, 401);

    return { ...fixtureAnalyst, expiresAt: new Date(session.expiresAt).toISOString(), csrfToken: session.csrfToken };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const sessionId = readCookie(request.headers.cookie, sessionCookie);
    const session = active(sessions, sessionId, now());
    if (!sessionId || !session) return sendPublicError(reply, request.id, 401);
    if (request.headers.origin !== origin || !matchesToken(request.headers['x-csrf-token'], session.csrfToken)) {
      return sendPublicError(reply, request.id, 403);
    }

    sessions.delete(sessionId);
    return reply.header('set-cookie', cookie(sessionCookie, '', 0)).code(204).send();
  });

  return (cookieHeader: string | undefined) =>
    active(sessions, readCookie(cookieHeader, sessionCookie), now()) ? fixtureAnalyst : undefined;
}

function token(): string {
  return randomBytes(32).toString('base64url');
}

function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

function matchesToken(value: unknown, expected: string): boolean {
  return isToken(value) && timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}

function cookie(name: string, value: string, maxAge: number): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}

function readCookie(header: string | undefined, name: string): string | undefined {
  const prefix = `${name}=`;
  const matches = header?.split(';').map(part => part.trim()).filter(part => part.startsWith(prefix));
  const value = matches?.length === 1 ? matches[0].slice(prefix.length) : undefined;
  return isToken(value) ? value : undefined;
}

function active<T extends { expiresAt: number }>(store: Map<string, T>, id: string | undefined, now: number): T | undefined {
  if (!id) return undefined;
  const value = store.get(id);
  if (value && value.expiresAt > now) return value;
  store.delete(id);
}

function prune<T extends { expiresAt: number }>(store: Map<string, T>, now: number): void {
  for (const [id, value] of store) {
    if (value.expiresAt <= now) store.delete(id);
  }
}
