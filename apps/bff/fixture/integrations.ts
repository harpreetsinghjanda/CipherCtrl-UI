import type { FastifyInstance } from 'fastify';
import { sendPublicError } from '../src/errors';
import type { PolicyDecision } from '../src/policy';
import fixture from '../test/fixtures/integrations.json';

type Row = Record<string, unknown>;
type RunStatus = 'queued' | 'running' | 'processing' | 'completed' | 'partial' | 'failed';
const record = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);
const safeTime = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;

function projectConnector(value: unknown) {
  if (!record(value) || typeof value.type !== 'string' || typeof value.version !== 'string' || typeof value.display_name !== 'string') throw new Error('Invalid connector.');
  const capabilities = record(value.capabilities) ? value.capabilities : {};
  return {
    type: value.type, version: value.version, display_name: value.display_name,
    ...(typeof value.description === 'string' && { description: value.description }),
    ...(typeof value.surface === 'string' && { surface: value.surface }),
    ...(value.role === 'discovery' || value.role === 'context' ? { role: value.role } : {}),
    ...(typeof value.method === 'string' && { method: value.method }),
    ...(typeof value.collects === 'string' && { collects: value.collects }),
    capabilities: { test: capabilities.test === true, run: capabilities.run === true },
  };
}

function projectSource(value: unknown) {
  if (!record(value) || typeof value.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value.id) ||
      typeof value.name !== 'string' || typeof value.connector_name !== 'string' || typeof value.enabled !== 'boolean') throw new Error('Invalid source.');
  const lastRun = record(value.last_run) ? value.last_run : undefined;
  const status = lastRun?.status;
  if (status !== undefined && !['queued', 'running', 'processing', 'completed', 'partial', 'failed'].includes(String(status))) throw new Error('Invalid run status.');
  return {
    id: value.id, name: value.name, connector_type: typeof value.connector_type === 'string' ? value.connector_type : null,
    connector_name: value.connector_name, role: value.role === 'discovery' || value.role === 'context' ? value.role : null,
    enabled: value.enabled, cron: typeof value.cron === 'string' ? value.cron : null,
    next_run_at: safeTime(value.next_run_at), last_run_at: safeTime(value.last_run_at), created_at: safeTime(value.created_at),
    last_run: lastRun ? {
      id: typeof lastRun.id === 'string' ? lastRun.id : null,
      status: typeof status === 'string' ? status as RunStatus : null,
      trigger: lastRun.trigger === 'manual' || lastRun.trigger === 'scheduled' ? lastRun.trigger : null,
      started_at: safeTime(lastRun.started_at), finished_at: safeTime(lastRun.finished_at),
      record_count: Number.isSafeInteger(lastRun.record_count) && Number(lastRun.record_count) >= 0 ? lastRun.record_count : null,
      quarantined_count: Number.isSafeInteger(lastRun.quarantined_count) && Number(lastRun.quarantined_count) >= 0 ? lastRun.quarantined_count : null,
    } : null,
  };
}

export function registerIntegrations(
  app: FastifyInstance, authorize: (cookie: string | undefined) => Promise<PolicyDecision>,
  data: { connectors: readonly unknown[]; sources: readonly unknown[] } = fixture,
  read?: (cookie: string | undefined, signal: AbortSignal) => Promise<{
    connectors: unknown; sources: unknown; connectors_status?: 'available' | 'unavailable'; sources_status?: 'available' | 'unavailable';
  }>,
): void {
  app.get('/api/integrations/sources', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const decision = await authorize(request.headers.cookie);
    if (decision !== 'permit') return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    if (Object.keys(request.query ?? {}).length) return sendPublicError(reply, request.id, 400);
    let response: { connectors: unknown; sources: unknown; connectors_status?: 'available' | 'unavailable'; sources_status?: 'available' | 'unavailable' } = data;
    if (read) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try { response = await read(request.headers.cookie, AbortSignal.any([request.signal, controller.signal])); }
      catch {
        if (request.signal.aborted) return reply;
        return sendPublicError(reply, request.id, controller.signal.aborted ? 504 : 502);
      } finally { clearTimeout(timer); }
    }
    let connectors: ReturnType<typeof projectConnector>[] = [];
    let sources: ReturnType<typeof projectSource>[] = [];
    let connectorsStatus = response.connectors_status ?? 'available';
    let sourcesStatus = response.sources_status ?? 'available';
    try {
      if (!Array.isArray(response.connectors)) throw new Error('Invalid connector list.');
      connectors = response.connectors.map(projectConnector);
    } catch { connectorsStatus = 'unavailable'; }
    try {
      if (!Array.isArray(response.sources)) throw new Error('Invalid source list.');
      sources = response.sources.map(projectSource);
    } catch { sourcesStatus = 'unavailable'; }
    return {
      connectors, sources, connectors_status: connectorsStatus, sources_status: sourcesStatus,
      ...(!read && { demo: true }),
    };
  });
}
