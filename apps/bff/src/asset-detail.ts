import type { FastifyInstance } from 'fastify';
import { normalizeAssetId } from './asset-id';
import { sendPublicError } from './errors';
import type { PolicyDecision } from './policy';

export interface AssetDetailRecord {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly state: string;
  readonly owner: string;
  readonly environment: string;
  readonly data_class: string;
  readonly first_seen: string;
  readonly last_seen: string;
  readonly algorithms: readonly {
    role: string;
    algorithm?: string | null;
    kind?: string | null;
    key_size?: number | null;
  }[];
  readonly links: readonly {
    kind: string;
    direction: string;
    other_id: string;
    other_name: string;
    other_type: string;
  }[];
  readonly findings: readonly {
    id: string;
    algorithm_name: string;
    severity: string;
    state: string;
    policy: string;
  }[];
}

interface AssetDetailOptions {
  authorize(cookie: string | undefined, assetId: string): Promise<PolicyDecision>;
  read(assetId: string, signal: AbortSignal): AssetDetailRecord | undefined | Promise<AssetDetailRecord | undefined>;
}

export function registerAssetDetail(app: FastifyInstance, options: AssetDetailOptions): void {
  app.get<{ Params: { assetId: string } }>('/api/assets/:assetId', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const assetId = normalizeAssetId(request.params.assetId);
    if (!assetId || Object.keys(request.query ?? {}).length > 0) {
      return sendPublicError(reply, request.id, 400);
    }

    const cookie = request.headers.cookie;
    const decision = await options.authorize(cookie, assetId);
    if (decision !== 'permit') {
      return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 404);
    }

    const timeout = AbortSignal.timeout(7000);
    try {
      const asset = await options.read(assetId, AbortSignal.any([request.signal, timeout]));
      if (!asset) return sendPublicError(reply, request.id, 404);
      if (asset.id !== assetId) return sendPublicError(reply, request.id, 502);

      const links = [];
      for (const { kind, direction, other_id, other_name, other_type } of asset.links) {
        if (request.signal.aborted) return reply;
        const linkedId = normalizeAssetId(other_id);
        if (linkedId && await options.authorize(cookie, linkedId) === 'permit') {
          links.push({ kind, direction, other_id: linkedId, other_name, other_type });
        }
      }

      if (request.signal.aborted) return reply;
      return {
        id: asset.id,
        name: asset.name,
        type: asset.type,
        state: asset.state,
        owner: asset.owner,
        environment: asset.environment,
        data_class: asset.data_class,
        first_seen: asset.first_seen,
        last_seen: asset.last_seen,
        algorithms: asset.algorithms.map(({ role, algorithm, kind, key_size }) => ({
          role,
          algorithm: algorithm ?? null,
          kind: kind ?? null,
          key_size: key_size ?? null,
        })),
        links,
        findings: asset.findings.map(({ id, algorithm_name, severity, state, policy }) => ({
          id, algorithm_name, severity, state, policy,
        })),
      };
    } catch {
      if (request.signal.aborted) return reply;
      return sendPublicError(reply, request.id, timeout.aborted ? 504 : 502);
    }
  });
}
