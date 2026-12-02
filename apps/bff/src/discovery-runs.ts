import type { FastifyInstance } from 'fastify';
import { sendPublicError } from './errors';
import type { PolicyDecision } from './policy';

interface RunSummary {
  id: string;
  status: string;
  trigger: string;
  source_name: string;
  surface?: string;
  started_at: string;
  finished_at?: string | null;
  record_count: number;
  quarantined_count: number;
  error_count: number;
}

export function projectPlatformRunRows(response: unknown): readonly RunSummary[] {
  if (!Array.isArray(response)) throw new Error('Invalid Platform API runs response.');
  return response.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid Platform API run.');
    const run = row as Record<string, unknown>;
    if (typeof run['id'] !== 'string' || typeof run['status'] !== 'string' ||
        typeof run['trigger'] !== 'string' || typeof run['source_name'] !== 'string' ||
        typeof run['started_at'] !== 'string' || !Number.isSafeInteger(run['record_count']) ||
        !Number.isSafeInteger(run['quarantined_count']) || !Number.isSafeInteger(run['error_count'])) {
      throw new Error('Invalid Platform API run fields.');
    }
    return {
      id: run['id'], status: run['status'], trigger: run['trigger'], source_name: run['source_name'],
      ...(typeof run['surface'] === 'string' && { surface: run['surface'] }),
      started_at: run['started_at'],
      finished_at: typeof run['finished_at'] === 'string' || run['finished_at'] === null ? run['finished_at'] : null,
      record_count: run['record_count'] as number, quarantined_count: run['quarantined_count'] as number,
      error_count: run['error_count'] as number,
    };
  });
}

interface DiscoveryRunsOptions {
  authorize(cookie: string | undefined): Promise<PolicyDecision>;
  read(cookie: string | undefined, offset: number, limit: number, signal: AbortSignal): readonly RunSummary[] | Promise<readonly RunSummary[]>;
}

const maxOffset = 10000;

function boundedInteger(value: unknown, fallback: number, minimum: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return NaN;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : NaN;
}

export function registerDiscoveryRuns(app: FastifyInstance, options: DiscoveryRunsOptions): void {
  app.get<{ Querystring: Record<string, unknown> }>('/api/discovery/runs', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const decision = await options.authorize(request.headers.cookie);
    if (decision !== 'permit') {
      return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    }
    const query = request.query;
    const limit = boundedInteger(query['limit'], 50, 1, 50);
    const offset = boundedInteger(query['offset'], 0, 0, maxOffset);
    if (Object.keys(query).some(key => key !== 'limit' && key !== 'offset') || Number.isNaN(limit) || Number.isNaN(offset)) {
      return sendPublicError(reply, request.id, 400);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const signal = AbortSignal.any([request.signal, controller.signal]);
    try {
      let rows: readonly RunSummary[];
      try { rows = await options.read(request.headers.cookie, offset, limit + 1, signal); }
      finally { clearTimeout(timer); }
      return {
        items: rows.slice(0, limit).map(({
          id, status, trigger, source_name, surface, started_at, finished_at, record_count, quarantined_count, error_count,
        }) => ({ id, status, trigger, source_name, surface, started_at, finished_at: finished_at ?? null,
          record_count, quarantined_count, error_count })),
        has_next: rows.length > limit && offset + limit <= maxOffset,
      };
    } catch {
      if (request.signal.aborted) return reply;
      return sendPublicError(reply, request.id, controller.signal.aborted ? 504 : 502);
    } finally {
      clearTimeout(timer);
    }
  });
}
