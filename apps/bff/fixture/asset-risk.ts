import type { FastifyInstance } from 'fastify';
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
  assetsToInspect: readonly { id: string; name: string }[] = inventory.details,
  extraScores?: ReadonlyMap<string, { score: number; factors: { name: string; value: number }[] }>,
): void {
  app.get('/api/risk', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const cookie = request.headers.cookie;
    const decision = await authorize(cookie);
    if (decision !== 'permit') {
      return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    }
    if (Object.keys(request.query ?? {}).length) return sendPublicError(reply, request.id, 400);
    if (!demoEnabled) return sendPublicError(reply, request.id, 503);

    const items = [];
    for (const asset of assetsToInspect) {
      if (request.signal.aborted) return reply;
      const access = await authorize(cookie, asset.id);
      if (access === 'unavailable' || access === 'unauthenticated') {
        return sendPublicError(reply, request.id, access === 'unavailable' ? 503 : 401);
      }
      if (access === 'permit') {
        items.push({ id: asset.id, name: asset.name, ...(scores.get(asset.id) ?? extraScores?.get(asset.id) ?? { score: null, factors: [] }) });
      }
    }
    return { items, scale: { min: 0, max: 100, higherIsRiskier: true }, demo: true };
  });
}
