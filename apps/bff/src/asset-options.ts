import type { FastifyInstance } from 'fastify';
import { sendPublicError } from './errors';
import type { PolicyDecision } from './policy';

const quantum = ['weak', 'vulnerable', 'review', 'hybrid', 'resistant'] as const;
export interface InventoryFilterOptions {
  type: string[] | null;
  application: string[] | null;
  quantum: readonly string[];
}

export function registerAssetFilterOptions(app: FastifyInstance, options: {
  authorize(cookie: string | undefined): Promise<PolicyDecision>;
  read(signal: AbortSignal): Promise<{ type?: readonly string[]; application?: readonly string[] }>;
  demo?: boolean;
}): void {
  app.get('/api/assets/options', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const decision = await options.authorize(request.headers.cookie);
    if (decision !== 'permit') return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    if (Object.keys(request.query ?? {}).length) return sendPublicError(reply, request.id, 400);
    const timeout = AbortSignal.timeout(7000);
    try {
      const source = await options.read(AbortSignal.any([request.signal, timeout]));
      const project = (values: readonly string[] | undefined) => values === undefined ? null :
        Array.from(new Set(values.filter(value => typeof value === 'string' && value.trim() && value.length <= 120))).sort((a, b) => a.localeCompare(b));
      const types = project(source.type);
      return { type: types ? Array.from(new Set(['ALGO', ...types])) : null,
        application: project(source.application), quantum, ...(options.demo && { demo: true }) };
    } catch {
      if (request.signal.aborted) return reply;
      return sendPublicError(reply, request.id, timeout.aborted ? 504 : 502);
    }
  });
}
