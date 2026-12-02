import type { AnalystIdentity } from './live-session';

function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 &&
    value.trim() === value && ![...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}

export function createAnalystIdentityClient(origin: string, send: typeof fetch = fetch) {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.origin !== origin) {
    throw new Error('The pilot identity API requires a canonical HTTPS origin.');
  }
  const endpoint = new URL('/v1/auth/me', base);
  return async (accessToken: string, signal: AbortSignal): Promise<AnalystIdentity | undefined> => {
    const response = await send(endpoint, {
      headers: { authorization: 'Bearer ' + accessToken, accept: 'application/json' },
      redirect: 'error',
      signal,
    });
    if (response.status === 401 || response.status === 403) return undefined;
    if (!response.ok) throw new Error('Identity API unavailable.');

    const payload: unknown = await response.json();
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return undefined;
    const { subjectID, display_name, role, workspaceIds } = payload as Record<string, unknown>;
    if (!isIdentifier(subjectID) || typeof display_name !== 'string' || !display_name.trim() ||
        role !== 'analyst' || !Array.isArray(workspaceIds) ||
        workspaceIds.length !== 1 || !isIdentifier(workspaceIds[0])) return undefined;
    return { subjectID, displayName: display_name, role, workspaceIds: [workspaceIds[0]] };
  };
}
