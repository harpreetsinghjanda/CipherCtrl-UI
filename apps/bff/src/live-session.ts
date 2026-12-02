import { createHash, randomBytes } from 'node:crypto';

export interface AnalystIdentity {
  subjectID: string;
  displayName: string;
  role: string;
  workspaceIds: readonly string[];
}

export interface LiveSession {
  subjectID: string;
  workspaceId: string;
  role: 'analyst';
  displayName: string;
  accessToken: string;
  csrfToken: string;
  expiresAt: number;
  hardExpiry: number;
}

export interface LiveSessionStore {
  create(key: string, session: LiveSession): Promise<void>;
  // Atomically reject missing/expired records and extend idle expiry up to hardExpiry.
  // The update must never recreate a deleted record.
  touch(key: string, now: number, idleMs: number): Promise<LiveSession | undefined>;
  // Atomically delete only a record with the expected CSRF token.
  revoke(key: string, csrfToken: string): Promise<boolean>;
}

const cookieName = '__Host-cc_session';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const token = () => randomBytes(32).toString('base64url');
const keyFor = (id: string) => createHash('sha256').update(id).digest('hex');

function sessionCookie(id: string, maxAge: number): string {
  return `${cookieName}=${id}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}

function readKey(header: string | undefined): string | undefined {
  const prefix = cookieName + '=';
  const values = header?.split(';').map(value => value.trim()).filter(value => value.startsWith(prefix)) ?? [];
  const id = values.length === 1 ? values[0].slice(prefix.length) : '';
  return tokenPattern.test(id) ? keyFor(id) : undefined;
}

function minutes(env: NodeJS.ProcessEnv, field: string, fallback: number): number {
  const raw = env[field];
  if (raw === undefined) return fallback;
  if (!/^[1-9]\d{0,3}$/.test(raw)) throw new Error(`${field} must be a positive whole number of minutes.`);
  return Number(raw);
}

export function createLiveSessionService(store: LiveSessionStore, env: NodeJS.ProcessEnv, now = Date.now) {
  const idleMs = minutes(env, 'BFF_SESSION_IDLE_MINUTES', 15) * 60_000;
  const absoluteMs = minutes(env, 'BFF_SESSION_ABSOLUTE_MINUTES', 60) * 60_000;
  return {
    async issue(identity: AnalystIdentity, accessToken: string, tokenExpiry: number) {
      const time = now();
      const workspaceId = identity.workspaceIds.length === 1 ? identity.workspaceIds[0] : undefined;
      const hardExpiry = Math.min(tokenExpiry, time + absoluteMs);
      const maxAge = Math.floor((hardExpiry - time) / 1000);
      if (typeof workspaceId !== 'string' || !workspaceId || workspaceId.trim() !== workspaceId ||
          [...workspaceId].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
          identity.role !== 'analyst' ||
          !identity.subjectID.trim() || !identity.displayName.trim() || !accessToken ||
          !Number.isSafeInteger(tokenExpiry) || maxAge < 1) return undefined;
      const id = token();
      await store.create(keyFor(id), {
        subjectID: identity.subjectID, workspaceId, role: 'analyst', displayName: identity.displayName,
        accessToken, csrfToken: token(), expiresAt: Math.min(hardExpiry, time + idleMs), hardExpiry,
      });
      return { sessionCookie: sessionCookie(id, maxAge) };
    },

    async read(cookie: string | undefined) {
      const key = readKey(cookie);
      if (!key) return undefined;
      const time = now();
      const session = await store.touch(key, time, idleMs);
      return session && session.expiresAt > time && session.hardExpiry > time ? session : undefined;
    },

    async signOut(cookie: string | undefined, csrfToken: unknown) {
      const key = readKey(cookie);
      if (!key || typeof csrfToken !== 'string' || !tokenPattern.test(csrfToken)) return false;
      return store.revoke(key, csrfToken);
    },
  };
}
