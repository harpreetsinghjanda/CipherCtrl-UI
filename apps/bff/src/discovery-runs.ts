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
  source_id?: string;
  role?: string;
  scope?: string;
  method?: string;
  resources_attempted?: number;
  resources_succeeded?: number;
  resources_failed?: number;
  assets_created?: number;
  assets_updated?: number;
  duration_seconds?: number | null;
  complete?: boolean;
  progress?: { stage: string; received: number; handled: number; expected: number | null; percent: number | null } | null;
}

export function projectPlatformRunRows(response: unknown): readonly RunSummary[] {
  if (!Array.isArray(response)) throw new Error('Invalid Platform API runs response.');
  return response.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid Platform API run.');
    const run = row as Record<string, unknown>;
    const statuses = ['queued', 'running', 'processing', 'completed', 'partial', 'failed'];
    if (typeof run['id'] !== 'string' || typeof run['status'] !== 'string' ||
        typeof run['trigger'] !== 'string' || typeof run['source_name'] !== 'string' ||
        typeof run['started_at'] !== 'string' || !Number.isSafeInteger(run['record_count']) ||
        (run['record_count'] as number) < 0 || !Number.isSafeInteger(run['quarantined_count']) ||
        (run['quarantined_count'] as number) < 0 || !Number.isSafeInteger(run['error_count']) ||
        (run['error_count'] as number) < 0) {
      throw new Error('Invalid Platform API run fields.');
    }
    if (!statuses.includes(run['status']) || !Number.isFinite(Date.parse(run['started_at']))) throw new Error('Invalid Platform API run status or timestamp.');
    if (typeof run['finished_at'] === 'string' && !Number.isFinite(Date.parse(run['finished_at']))) throw new Error('Invalid Platform API run finish time.');
    const optionalCount = (field: string) => {
      const value = run[field];
      if (value === undefined) return undefined;
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Invalid Platform API run count.');
      return value;
    };
    const progress = run['progress'];
    let projectedProgress: RunSummary['progress'];
    if (progress === null) projectedProgress = null;
    else if (progress !== undefined) {
      if (!progress || typeof progress !== 'object' || Array.isArray(progress)) throw new Error('Invalid Platform API progress.');
      const item = progress as Record<string, unknown>;
      const stage = item['stage'];
      const expected = item['expected'];
      const percent = item['percent'];
      if (typeof stage !== 'string' || !['queued', 'collecting', 'processing', 'finished'].includes(stage) ||
          !Number.isSafeInteger(item['received']) || (item['received'] as number) < 0 ||
          !Number.isSafeInteger(item['handled']) || (item['handled'] as number) < 0 ||
          !(expected === null || (Number.isSafeInteger(expected) && (expected as number) >= 0)) ||
          !(percent === null || (Number.isInteger(percent) && (percent as number) >= 0 && (percent as number) <= 100))) {
        throw new Error('Invalid Platform API progress fields.');
      }
      projectedProgress = { stage, received: item['received'] as number, handled: item['handled'] as number,
        expected: expected as number | null, percent: percent as number | null };
    }
    const duration = run['duration_seconds'];
    if (duration !== undefined && duration !== null && (!Number.isSafeInteger(duration) || (duration as number) < 0)) {
      throw new Error('Invalid Platform API run duration.');
    }
    return {
      id: run['id'], status: run['status'], trigger: run['trigger'], source_name: run['source_name'],
      ...(typeof run['surface'] === 'string' && { surface: run['surface'] }),
      started_at: run['started_at'],
      finished_at: typeof run['finished_at'] === 'string' || run['finished_at'] === null ? run['finished_at'] : null,
      record_count: run['record_count'] as number, quarantined_count: run['quarantined_count'] as number,
      error_count: run['error_count'] as number,
      ...(typeof run['source_id'] === 'string' && { source_id: run['source_id'] }),
      ...(run['role'] === 'discovery' || run['role'] === 'context' ? { role: run['role'] } : {}),
      ...(typeof run['scope'] === 'string' && { scope: run['scope'].slice(0, 512) }),
      ...(typeof run['method'] === 'string' && { method: run['method'].slice(0, 128) }),
      ...(['resources_attempted', 'resources_succeeded', 'resources_failed', 'assets_created', 'assets_updated'] as const)
        .reduce<Record<string, number>>((acc, field) => { const value = optionalCount(field); if (value !== undefined) acc[field] = value; return acc; }, {}),
      ...(duration !== undefined && { duration_seconds: duration as number | null }),
      ...(typeof run['complete'] === 'boolean' && { complete: run['complete'] }),
      ...(projectedProgress !== undefined && { progress: projectedProgress }),
    };
  });
}

interface DiscoveryRunsOptions {
  authorize(cookie: string | undefined): Promise<PolicyDecision>;
  read(cookie: string | undefined, offset: number, limit: number, signal: AbortSignal, q?: string): readonly RunSummary[] | Promise<readonly RunSummary[]>;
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
    const q = query.q;
    if ((q !== undefined && (typeof q !== 'string' || q.length > 200)) ||
        Object.keys(query).some(key => key !== 'limit' && key !== 'offset' && key !== 'q') || Number.isNaN(limit) || Number.isNaN(offset)) {
      return sendPublicError(reply, request.id, 400);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const signal = AbortSignal.any([request.signal, controller.signal]);
    try {
      let rows: readonly RunSummary[];
      try { rows = await options.read(request.headers.cookie, offset, limit + 1, signal, typeof q === 'string' ? q.trim() || undefined : undefined); }
      finally { clearTimeout(timer); }
      return {
        items: rows.slice(0, limit).map(({
          id, status, trigger, source_name, surface, started_at, finished_at, record_count, quarantined_count, error_count,
          source_id, role, scope, method, resources_attempted, resources_succeeded, resources_failed,
          assets_created, assets_updated, duration_seconds, complete, progress,
        }) => ({ id, status, trigger, source_name, surface, started_at, finished_at: finished_at ?? null,
          record_count, quarantined_count, error_count, source_id, role, scope, method, resources_attempted,
          resources_succeeded, resources_failed, assets_created, assets_updated, duration_seconds, complete, progress })),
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
