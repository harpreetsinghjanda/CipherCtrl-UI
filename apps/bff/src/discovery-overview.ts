import type { FastifyInstance } from 'fastify';
import { sendPublicError } from './errors';
import type { PolicyDecision } from './policy';

type Row = Record<string, unknown>;
type Section<T> = { status: 'available'; data: T } | { status: 'unavailable' };

interface DiscoveryOverviewInput {
  overview: unknown;
  connectors: unknown;
  sources: unknown;
  runs: unknown;
  correlations: unknown;
}

interface DiscoveryOverviewOptions {
  authorize(cookie: string | undefined): Promise<PolicyDecision>;
  read(cookie: string | undefined, signal: AbortSignal): Promise<DiscoveryOverviewInput>;
  demo?: boolean;
}

const surfaceLabels = [
  ['code', 'Code'], ['network', 'Network'], ['iam', 'IAM'], ['cloud-kms', 'Cloud & KMS'], ['infrastructure', 'Infrastructure'],
] as const;
type SurfaceKey = typeof surfaceLabels[number][0];

function record(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function safeText(value: unknown, limit = 512): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit ? value.trim() : undefined;
}

function surfaceKey(value: unknown): SurfaceKey | undefined {
  if (typeof value !== 'string') return undefined;
  if (value === 'Code') return 'code';
  if (value === 'Network' || value === 'Network traffic' || value === 'Endpoints') return 'network';
  if (value === 'IAM') return 'iam';
  if (value === 'Cloud' || value === 'Cloud & KMS') return 'cloud-kms';
  if (value === 'Infrastructure') return 'infrastructure';
  return undefined;
}

function runState(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return ['queued', 'running', 'processing', 'completed', 'partial', 'failed'].includes(value) ? value : undefined;
}

function section<T>(project: (input: unknown) => T, input: unknown): Section<T> {
  try { return { status: 'available', data: project(input) }; }
  catch { return { status: 'unavailable' }; }
}

function projectOverview(input: unknown) {
  if (!record(input)) throw new Error('Invalid overview');
  const resources = count(input['resources']);
  const observations = count(input['observations']);
  if (resources === undefined || observations === undefined) throw new Error('Missing counts');
  const raw = input['surfaces'];
  if (!Array.isArray(raw)) throw new Error('Invalid surfaces');
  const stats = new Map<SurfaceKey, Row>();
  for (const candidate of raw) {
    if (!record(candidate)) throw new Error('Invalid surface');
    const key = candidate['name'] === 'Cloud' ? undefined : surfaceKey(candidate['name']);
    if (!key) continue;
    const surfaceName = safeText(candidate['name'], 128);
    if (stats.has(key) && !(key === 'network' && surfaceName === 'Endpoints')) continue;
    const parsed: Row = {};
    for (const field of ['sources', 'resources', 'observations', 'vulnerable_resources'] as const) {
      const value = count(candidate[field]);
      if (value !== undefined) parsed[field] = value;
    }
    const scan = candidate['last_scan'];
    if (typeof scan === 'string' && Number.isFinite(Date.parse(scan))) parsed['last_scan'] = scan;
    stats.set(key, parsed);
  }
  return { resources, observations, stats };
}

function projectConnectors(input: unknown) {
  if (!Array.isArray(input)) throw new Error('Invalid connectors');
  return input.map(candidate => {
    if (!record(candidate)) throw new Error('Invalid connector');
    const type = safeText(candidate['type'], 128);
    const surface = surfaceKey(candidate['surface']);
    const role = safeText(candidate['role'], 32) ?? 'discovery';
    if (!type || (role !== 'discovery' && role !== 'context')) throw new Error('Invalid connector fields');
    return { type, surface, role };
  }).filter(connector => connector.role === 'discovery');
}

function projectSources(input: unknown) {
  if (!Array.isArray(input)) throw new Error('Invalid sources');
  return input.flatMap(candidate => {
    if (!record(candidate)) throw new Error('Invalid source');
    const role = safeText(candidate['role'], 32) ?? 'discovery';
    if (role !== 'discovery' && role !== 'context') throw new Error('Invalid source role');
    if (role !== 'discovery') return [];
    const id = safeText(candidate['id'], 128);
    const name = safeText(candidate['name']);
    const connectorType = safeText(candidate['connector_type'], 128);
    if (!id || !name || !connectorType) throw new Error('Invalid source fields');
    const run = record(candidate['last_run']) ? candidate['last_run'] : undefined;
    const status = runState(run?.['status']);
    const finishedAt = run?.['finished_at'];
    const startedAt = run?.['started_at'];
    const activity = typeof finishedAt === 'string' && Number.isFinite(Date.parse(finishedAt)) ? finishedAt
      : typeof startedAt === 'string' && Number.isFinite(Date.parse(startedAt)) ? startedAt : undefined;
    return [{
      id, name, connector_type: connectorType,
      surface: safeText(candidate['surface'], 128),
      status: status ?? (run ? 'unavailable' : 'never_run'),
      activity,
    }];
  });
}

function projectRuns(input: unknown) {
  if (!Array.isArray(input) || input.length > 50) throw new Error('Invalid runs');
  const items = input.map(candidate => {
    if (!record(candidate)) throw new Error('Invalid run');
    const status = runState(candidate['status']);
    const id = safeText(candidate['id'], 128);
    if (!id || !status) throw new Error('Invalid run fields');
    return { status };
  });
  const active = items.filter(item => ['queued', 'running', 'processing'].includes(item.status)).length;
  return { active, sample_size: items.length, sample_limit: 50, truncated: items.length >= 50 };
}

function projectCorrelationCounts(input: unknown) {
  if (!record(input) || !record(input['counts'])) throw new Error('Invalid correlation count response');
  const waiting = count(input['counts']['needs_review']);
  if (waiting === undefined) throw new Error('Invalid review count');
  return waiting;
}

function statusFor(sources: readonly { status: string }[]) {
  if (!sources.length) return 'not_connected';
  const states = sources.map(source => source.status);
  const failed = states.filter(status => status === 'failed').length;
  const partial = states.filter(status => status === 'partial').length;
  const completed = states.filter(status => status === 'completed').length;
  if (states.some(status => ['queued', 'running', 'processing'].includes(status))) return failed || partial ? 'partial' : 'running';
  if (failed === states.length) return 'failed';
  if (failed || partial) return 'partial';
  if (completed && completed === states.length) return 'completed';
  if (completed) return 'partial';
  if (states.some(status => status === 'unavailable')) return 'unavailable';
  return 'never_run';
}

function project(input: DiscoveryOverviewInput) {
  const overview = section(projectOverview, input.overview);
  const connectors = section(projectConnectors, input.connectors);
  const sources = section(projectSources, input.sources);
  const runs = section(projectRuns, input.runs);
  const correlations = section(projectCorrelationCounts, input.correlations);
  const cards = surfaceLabels.map(([key, label]) => {
    const cardSources = sources.status === 'available' && connectors.status === 'available'
      ? sources.data.flatMap(source => {
        const connector = connectors.data.find(item => item.type === source.connector_type);
        return connector?.surface === key || surfaceKey(source.surface) === key
          ? [{ ...source, surface: connector?.surface ?? key }]
          : [];
      }) : undefined;
    const connectorTypes = connectors.status === 'available'
      ? new Set(connectors.data.filter(item => item.surface === key).map(item => item.type)).size : undefined;
    const stat = overview.status === 'available' ? overview.data.stats.get(key) : undefined;
    const lastScan = typeof stat?.['last_scan'] === 'string' ? stat['last_scan'] : undefined;
    const lastActivity = cardSources?.map(source => source.activity).filter((value): value is string => !!value)
      .sort((left, right) => Date.parse(right) - Date.parse(left))[0] ?? lastScan;
    return {
      key, label,
      status: cardSources ? statusFor(cardSources) : 'unavailable',
      sources: cardSources?.length ?? null,
      connectors: connectorTypes ?? null,
      resources: count(stat?.['resources']) ?? null,
      observations: count(stat?.['observations']) ?? null,
      vulnerable_resources: count(stat?.['vulnerable_resources']) ?? null,
      last_activity: lastActivity ?? null,
    };
  });
  return {
    summary: {
      sources: sources.status === 'available' ? { status: 'available' as const, count: sources.data.length } : { status: 'unavailable' as const },
      runs: runs.status === 'available' ? { status: 'available' as const, ...runs.data } : { status: 'unavailable' as const },
      inventory: overview.status === 'available' ? {
        status: 'available' as const, resources: overview.data.resources, observations: overview.data.observations,
      } : { status: 'unavailable' as const },
      correlations: correlations.status === 'available' ? { status: 'available' as const, needs_review: correlations.data } : { status: 'unavailable' as const },
    },
    surfaces: cards,
  };
}

export function registerDiscoveryOverview(app: FastifyInstance, options: DiscoveryOverviewOptions): void {
  app.get('/api/discovery/overview', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const decision = await options.authorize(request.headers.cookie);
    if (decision !== 'permit') return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    if (Object.keys(request.query ?? {}).length) return sendPublicError(reply, request.id, 400);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const signal = AbortSignal.any([request.signal, controller.signal]);
    try {
      const input = await options.read(request.headers.cookie, signal);
      if (signal.aborted) return sendPublicError(reply, request.id, 504);
      return { ...project(input), ...(options.demo && { demo: true }) };
    } catch {
      if (request.signal.aborted) return reply;
      return sendPublicError(reply, request.id, controller.signal.aborted ? 504 : 502);
    } finally { clearTimeout(timer); }
  });
}
