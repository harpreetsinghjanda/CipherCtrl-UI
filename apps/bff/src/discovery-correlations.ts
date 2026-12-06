import type { FastifyInstance } from 'fastify';
import { sendPublicError } from './errors';
import type { PolicyDecision } from './policy';

type Row = Record<string, unknown>;
type Status = 'needs_review' | 'auto_matched' | 'confirmed' | 'rejected';
type MatchType = 'exact' | 'strong' | 'weak';
type Kind = 'identity' | 'fingerprint' | 'host' | 'application' | 'rule';

export interface CorrelationQuery {
  status?: Status;
  match_type?: MatchType;
  kind?: Kind;
  q?: string;
  limit: number;
  offset: number;
}

interface DiscoveryCorrelationOptions {
  authorize(cookie: string | undefined): Promise<PolicyDecision>;
  read(cookie: string | undefined, query: CorrelationQuery, signal: AbortSignal): unknown | Promise<unknown>;
  demo?: boolean;
}

function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, maximum = 512): string {
  if (typeof value !== 'string' || value.length > maximum) throw new Error('Invalid correlation text.');
  return value;
}

function safeReference(value: unknown): string {
  const parsed = text(value, 128);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(parsed)) throw new Error('Invalid reference.');
  return parsed;
}

function enumValue<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) throw new Error('Invalid correlation enum.');
  return value as T;
}

function strings(value: unknown, maximum = 20): string[] {
  if (!Array.isArray(value) || value.length > maximum) throw new Error('Invalid string list.');
  return value.map(item => text(item));
}

function projectRecord(value: unknown) {
  if (!isRecord(value)) throw new Error('Invalid correlation record.');
  return {
    source: text(value['source'], 128),
    asset_id: safeReference(value['asset_id']),
    label: text(value['label']),
  };
}

function projectEvidence(value: unknown) {
  if (!isRecord(value) || typeof value['matched'] !== 'boolean') throw new Error('Invalid evidence.');
  return {
    type: text(value['type'], 128), value: text(value['value']), matched: value['matched'], detail: text(value['detail']),
  };
}

export function projectCorrelationPage(value: unknown) {
  if (!isRecord(value) || !Array.isArray(value['items']) || !isRecord(value['counts'])) throw new Error('Invalid correlation page.');
  const total = value['total'];
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0 || value['items'].length > 50) throw new Error('Invalid correlation total.');
  const rawCounts = value['counts'];
  const counts = Object.fromEntries((['needs_review', 'auto_matched', 'confirmed', 'rejected'] as const).map(status => {
    const count = rawCounts[status];
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) throw new Error('Invalid correlation count.');
    return [status, count];
  })) as Record<Status, number>;
  const items = value['items'].map(candidate => {
    if (!isRecord(candidate) || typeof candidate['confidence'] !== 'number' || !Number.isInteger(candidate['confidence']) || candidate['confidence'] < 0 || candidate['confidence'] > 100) {
      throw new Error('Invalid correlation item.');
    }
    const id = text(candidate['id'], 64);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Invalid correlation id.');
    const lastSeen = text(candidate['last_seen'], 64);
    if (!Number.isFinite(Date.parse(lastSeen))) throw new Error('Invalid correlation date.');
    const decidedAt = candidate['decided_at'];
    const records = candidate['records'];
    const evidence = candidate['evidence'];
    if (!Array.isArray(records) || records.length > 30 || !Array.isArray(evidence) || evidence.length > 30) {
      throw new Error('Invalid correlation evidence lists.');
    }
    return {
      id,
      ref: safeReference(candidate['ref']),
      kind: enumValue(candidate['kind'], ['identity', 'fingerprint', 'host', 'application', 'rule'] as const),
      title: text(candidate['title']),
      application: candidate['application'] == null ? null : text(candidate['application']),
      match_type: enumValue(candidate['match_type'], ['exact', 'strong', 'weak'] as const),
      confidence: candidate['confidence'],
      status: enumValue(candidate['status'], ['needs_review', 'auto_matched', 'confirmed', 'rejected'] as const),
      records: records.map(projectRecord),
      evidence: evidence.map(projectEvidence),
      conflicts: strings(candidate['conflicts']),
      duplicates: strings(candidate['duplicates']),
      last_seen: lastSeen,
      decided_at: typeof decidedAt === 'string' && Number.isFinite(Date.parse(decidedAt)) ? decidedAt : null,
    };
  });
  return { total, counts, items };
}

function boundedInteger(value: unknown, fallback: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return NaN;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= maximum ? parsed : NaN;
}

export function registerDiscoveryCorrelations(app: FastifyInstance, options: DiscoveryCorrelationOptions): void {
  app.get<{ Querystring: Record<string, unknown> }>('/api/discovery/correlations', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const decision = await options.authorize(request.headers.cookie);
    if (decision !== 'permit') return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    const query = request.query;
    const status = query['status'] === undefined ? 'needs_review' : query['status'];
    const matchType = query['match_type'];
    const kind = query['kind'];
    const search = query['q'];
    const limit = boundedInteger(query['limit'], 20, 50);
    const offset = boundedInteger(query['offset'], 0, 10000);
    if (Object.keys(query).some(key => !['status', 'match_type', 'kind', 'q', 'limit', 'offset'].includes(key)) ||
        !['all', 'needs_review', 'auto_matched', 'confirmed', 'rejected'].includes(String(status)) ||
        (matchType !== undefined && !['exact', 'strong', 'weak'].includes(String(matchType))) ||
        (kind !== undefined && !['identity', 'fingerprint', 'host', 'application', 'rule'].includes(String(kind))) ||
        (search !== undefined && (typeof search !== 'string' || search.length > 100)) || Number.isNaN(limit) || Number.isNaN(offset)) {
      return sendPublicError(reply, request.id, 400);
    }
    const filters: CorrelationQuery = { limit, offset };
    if (status !== 'all') filters.status = status as Status;
    if (matchType) filters.match_type = matchType as MatchType;
    if (kind) filters.kind = kind as Kind;
    if (search && String(search).trim()) filters.q = String(search).trim();
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), 7000);
    const signal = AbortSignal.any([request.signal, deadline.signal]);
    try {
      const response = await options.read(request.headers.cookie, filters, signal);
      return { ...projectCorrelationPage(response), ...(options.demo && { demo: true }) };
    } catch {
      if (request.signal.aborted) return reply;
      return sendPublicError(reply, request.id, deadline.signal.aborted ? 504 : 502);
    } finally { clearTimeout(timer); }
  });
}
