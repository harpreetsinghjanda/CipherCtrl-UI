import type { FastifyInstance } from 'fastify';
import { normalizeAssetId } from '../src/asset-id';
import type { PlatformReadModels } from '../src/platform-read-models';
import { sendPublicError } from '../src/errors';
import type { PolicyDecision } from '../src/policy';
import inventory from '../test/fixtures/inventory.json';

const scores = new Map([
  ['9ccf2362-9bff-48ec-893a-774703347af1', { score: 72, factors: [{ name: 'Algorithm exposure', value: 72 }] }],
  ['b7524790-483e-4241-9c79-583014939648', { score: 0, factors: [] }],
]);

export function registerAssetRisk(
  app: FastifyInstance,
  authorize: (cookie: string | undefined, assetId?: string) => Promise<PolicyDecision>,
  demoEnabled: boolean,
  assetsToInspect: readonly { id: string; name: string; application?: string; quantum?: string; algorithms?: readonly { algorithm?: string | null; key_size?: number | null }[] }[] = inventory.details,
  extraScores?: ReadonlyMap<string, { score: number; factors: { name: string; value: number }[] }>,
  live?: Pick<PlatformReadModels, 'risk' | 'riskDetail' | 'riskApplications'>,
  applicationRows: readonly { id: string; name: string; business_unit?: string | null; risk_score?: number | null; severity?: string | null; assessed_assets?: number | null; vulnerable_assets?: number | null; hndl?: boolean | null; readiness?: number | null }[] = [],
): void {
  const scale = { min: 0, max: 100, higherIsRiskier: true };
  app.get<{ Querystring: { asset?: unknown; limit?: unknown; offset?: unknown } }>('/api/risk', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const cookie = request.headers.cookie;
    const decision = await authorize(cookie);
    if (decision !== 'permit') {
      return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    }
    const keys = Object.keys(request.query ?? {});
    const asset = request.query?.asset;
    const id = typeof asset === 'string' ? normalizeAssetId(asset) : undefined;
    const limit = parseInteger(request.query.limit, 50, 1, 100);
    const offset = parseInteger(request.query.offset, 0, 0, 10000);
    if (keys.some(key => !['asset', 'limit', 'offset'].includes(key) || (!live && key === 'asset')) ||
        (asset !== undefined && (!id || keys.some(key => key !== 'asset'))) || limit === undefined || offset === undefined) {
      return sendPublicError(reply, request.id, 400);
    }
    if (live) {
      const timeout = AbortSignal.timeout(7000);
      const signal = AbortSignal.any([request.signal, timeout]);
      try {
        if (id) {
          const access = await authorize(cookie, id);
          if (access !== 'permit') {
            return sendPublicError(reply, request.id, access === 'unavailable' ? 503 : access === 'unauthenticated' ? 401 : 404);
          }
          const detail = await live.riskDetail(id, signal);
          return detail ?? sendPublicError(reply, request.id, 404);
        }
        return { ...await live.risk(offset, limit, signal), scale };
      } catch {
        if (request.signal.aborted) return reply;
        return sendPublicError(reply, request.id, timeout.aborted ? 504 : 502);
      }
    }
    if (!demoEnabled) return sendPublicError(reply, request.id, 503);

    const items = [];
    for (const asset of assetsToInspect) {
      if (request.signal.aborted) return reply;
      const access = await authorize(cookie, asset.id);
      if (access === 'unavailable' || access === 'unauthenticated') {
        return sendPublicError(reply, request.id, access === 'unavailable' ? 503 : 401);
      }
      if (access === 'permit') {
        const use = asset.algorithms?.[0];
        items.push({ id: asset.id, name: asset.name, application: asset.application ?? null,
          quantum_status: asset.quantum ?? null,
          top_use: use?.algorithm ? { name: use.algorithm, key_size: use.key_size ?? null } : null,
          ...(scores.get(asset.id) ?? extraScores?.get(asset.id) ?? { score: null, factors: [] }) });
      }
    }
    const ranked = items.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return { items: ranked.slice(offset, offset + limit), total: ranked.length, has_more: offset + limit < ranked.length, scale, demo: true };
  });

  app.get<{ Querystring: { limit?: unknown; offset?: unknown } }>('/api/risk/applications', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const cookie = request.headers.cookie;
    const decision = await authorize(cookie);
    if (decision !== 'permit') return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    const limit = parseInteger(request.query.limit, 10, 1, 100);
    const offset = parseInteger(request.query.offset, 0, 0, 10000);
    if (Object.keys(request.query).some(key => !['limit', 'offset'].includes(key)) || limit === undefined || offset === undefined) {
      return sendPublicError(reply, request.id, 400);
    }
    if (!live) {
      if (!demoEnabled) return sendPublicError(reply, request.id, 503);
      return { total: applicationRows.length, items: applicationRows.slice(offset, offset + limit), demo: true };
    }
    const timeout = AbortSignal.timeout(7000);
    try { return await live.riskApplications(offset, limit, AbortSignal.any([request.signal, timeout])); }
    catch {
      if (request.signal.aborted) return reply;
      return sendPublicError(reply, request.id, timeout.aborted ? 504 : 502);
    }
  });
}

function parseInteger(value: unknown, fallback: number, min: number, max: number): number | undefined {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : undefined;
}
