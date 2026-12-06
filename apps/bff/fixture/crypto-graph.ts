import type { FastifyInstance } from 'fastify';
import { sendPublicError } from '../src/errors';
import type { PolicyDecision } from '../src/policy';
import inventory from '../test/fixtures/inventory.json';

const maxAssets = 12;
const maxAlgorithms = 12;
const maxEdges = 36;

export function registerCryptoGraph(
  app: FastifyInstance,
  authorize: (cookie: string | undefined, assetId?: string) => Promise<PolicyDecision>,
  demoEnabled: boolean,
  assetsToInspect: readonly { id: string; name: string; algorithms: readonly { algorithm?: string | null }[] }[] = inventory.details,
  read?: (cookie: string | undefined, signal: AbortSignal) => Promise<unknown>,
): void {
  app.get('/api/graph', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const cookie = request.headers.cookie;
    const decision = await authorize(cookie);
    if (decision !== 'permit') {
      return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    }
    if (Object.keys(request.query ?? {}).length) return sendPublicError(reply, request.id, 400);
    if (read) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const signal = AbortSignal.any([request.signal, controller.signal]);
        const source = await read(cookie, signal);
        if (!source || typeof source !== 'object' || Array.isArray(source)) return sendPublicError(reply, request.id, 502);
        const graph = source as Record<string, unknown>;
        const rawNodes = graph['nodes'];
        const rawEdges = graph['edges'];
        if (!Array.isArray(rawNodes) || !Array.isArray(rawEdges) || typeof graph['truncated'] !== 'boolean') {
          return sendPublicError(reply, request.id, 502);
        }
        const nodes = rawNodes.filter((node): node is Record<string, unknown> => !!node && typeof node === 'object' && !Array.isArray(node));
        if (nodes.length !== rawNodes.length || nodes.some(node => typeof node['id'] !== 'string' || typeof node['kind'] !== 'string' || typeof node['label'] !== 'string')) {
          return sendPublicError(reply, request.id, 502);
        }
        const byId = new Map(nodes.map(node => [node['id'] as string, node]));
        const assets: { id: string; name: string }[] = [];
        const algorithms = new Set<string>();
        const relationships: { assetId: string; algorithm: string }[] = [];
        let partial = graph['truncated'];
        for (const edge of rawEdges) {
          if (!edge || typeof edge !== 'object' || Array.isArray(edge)) return sendPublicError(reply, request.id, 502);
          const item = edge as Record<string, unknown>;
          if (typeof item['from'] !== 'string' || typeof item['to'] !== 'string' || typeof item['relation'] !== 'string') {
            return sendPublicError(reply, request.id, 502);
          }
          const from = byId.get(item['from']);
          const to = byId.get(item['to']);
          if (!from || !to) return sendPublicError(reply, request.id, 502);
          const asset = typeof from['asset_id'] === 'string' && from['asset_id'] ? from : undefined;
          const algorithmNode = typeof to['kind'] === 'string' && to['kind'].toLowerCase() === 'algorithm' ? to : undefined;
          // Platform API labels these edges by use role (for example "key exchange"
          // or "signs with"), rather than the older generic "uses" relation.
          if (!asset || !algorithmNode) continue;
          const assetId = asset?.['asset_id'];
          const algorithm = algorithmNode?.['algorithm'] ?? algorithmNode?.['label'];
          const assetLabel = asset?.['label'];
          if (typeof assetId !== 'string' || typeof algorithm !== 'string' || typeof assetLabel !== 'string') { partial = true; continue; }
          if (!assets.some(row => row.id === assetId)) {
            if (assets.length >= maxAssets) { partial = true; continue; }
            assets.push({ id: assetId, name: assetLabel });
          }
          if ((!algorithms.has(algorithm) && algorithms.size >= maxAlgorithms) || relationships.length >= maxEdges) { partial = true; continue; }
          algorithms.add(algorithm);
          relationships.push({ assetId, algorithm });
        }
        return { assets, algorithms: [...algorithms], relationships, partial };
      } catch {
        if (request.signal.aborted) return reply;
        return sendPublicError(reply, request.id, controller.signal.aborted ? 504 : 502);
      } finally { clearTimeout(timer); }
    }
    if (!demoEnabled) return sendPublicError(reply, request.id, 503);

    const assets: { id: string; name: string }[] = [];
    const algorithms = new Set<string>();
    const relationships: { assetId: string; algorithm: string }[] = [];
    let partial = false;
    for (const asset of assetsToInspect) {
      if (request.signal.aborted) return reply;
      const access = await authorize(cookie, asset.id);
      if (access === 'unavailable' || access === 'unauthenticated') {
        return sendPublicError(reply, request.id, access === 'unauthenticated' ? 401 : 503);
      }
      if (access !== 'permit') continue;
      if (assets.length === maxAssets) {
        partial = true;
        break;
      }
      assets.push({ id: asset.id, name: asset.name });
      for (const algorithm of new Set(asset.algorithms.map(use => use.algorithm?.trim()))) {
        if (!algorithm || relationships.length >= maxEdges || (!algorithms.has(algorithm) && algorithms.size >= maxAlgorithms)) {
          partial = true;
          continue;
        }
        algorithms.add(algorithm);
        relationships.push({ assetId: asset.id, algorithm });
      }
    }
    return { assets, algorithms: [...algorithms], relationships, partial, demo: true };
  });
}
