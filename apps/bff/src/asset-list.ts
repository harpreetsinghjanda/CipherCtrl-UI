import type { FastifyInstance } from 'fastify';
import { normalizeAssetId } from './asset-id';
import { sendPublicError } from './errors';
import { UpstreamResponseError } from './platform-api';
import type { PolicyDecision } from './policy';

export interface AssetListQuery {
  readonly q?: string;
  readonly quantum?: 'weak' | 'vulnerable' | 'review' | 'hybrid' | 'resistant';
  readonly type?: string;
  readonly state?: string;
  readonly application?: string;
  readonly limit: number;
  readonly offset: number;
}

export interface AssetListItem {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly state: string;
  readonly application: string;
  readonly algorithms?: readonly string[];
  readonly environment?: string;
  readonly last_seen?: string;
  readonly source?: string;
  readonly quantum?: string;
  readonly discovery?: Readonly<Record<string, string>>;
  readonly observation_id?: string;
  readonly risk_score?: number;
}

export interface AssetListPage {
  readonly total: number;
  readonly rowKind?: 'observation' | 'algorithm';
  readonly items: readonly AssetListItem[];
}

export class TransientInventoryReadError extends Error {}

interface AssetListOptions {
  authorize(cookie: string | undefined): Promise<PolicyDecision>;
  read(query: AssetListQuery, signal: AbortSignal): Promise<AssetListPage>;
  timeoutMs?: number;
  liveInventory?: boolean;
  inventoryPreview?: { type: string[]; state: string[]; application: string[] };
  scopedRoute?: { path: string; type?: string; demo?: true };
}

const textKeys = ['q', 'type', 'state', 'application'] as const;
const queryKeys = new Set<string>([...textKeys, 'limit', 'offset']);

export function registerAssetList(app: FastifyInstance, options: AssetListOptions): void {
  app.get<{ Querystring: Record<string, unknown> }>(options.scopedRoute?.path ?? '/api/assets', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const decision = await options.authorize(request.headers.cookie);
    if (decision !== 'permit') {
      return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    }

    const scope = options.scopedRoute;
    if (scope && Object.keys(request.query).some(key => key !== 'limit' && key !== 'offset' && key !== 'q')) {
      return sendPublicError(reply, request.id, 400);
    }
    const query = parseQuery(request.query, !!options.inventoryPreview || options.liveInventory === true);
    if (!query) return sendPublicError(reply, request.id, 400);
    if (scope && !scope.type) return sendPublicError(reply, request.id, 503);

    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), options.timeoutMs ?? 2000);
    const signal = AbortSignal.any([request.signal, deadline.signal]);
    try {
      const page = await readWithinBudget(options.read, scope ? { ...query, type: scope.type } : query, signal);
      if (scope && page.items.some(item => item.type !== scope.type)) {
        return sendPublicError(reply, request.id, 502);
      }
      const result = projectPage(page, query.limit, !!options.inventoryPreview || options.liveInventory === true, scope !== undefined);
      if (options.inventoryPreview) return { ...result, demo: true, filterOptions: options.inventoryPreview };
      return scope?.demo ? { ...result, demo: true } : result;
    } catch (error) {
      if (request.signal.aborted) return reply;
      return sendPublicError(reply, request.id, deadline.signal.aborted ? 504 : error instanceof UpstreamResponseError && error.status === 503 ? 503 : 502);
    } finally {
      clearTimeout(timer);
    }
  });
}

function parseQuery(query: Record<string, unknown>, preview: boolean): AssetListQuery | undefined {
  if (Object.keys(query).some(key => !queryKeys.has(key) && !(preview && key === 'quantum'))) return undefined;
  const rawQuantum = query['quantum'];
  const quantumValues = ['weak', 'vulnerable', 'review', 'hybrid', 'resistant'] as const;
  if (rawQuantum !== undefined && (typeof rawQuantum !== 'string' || !quantumValues.includes(rawQuantum as typeof quantumValues[number]))) return undefined;
  const quantum = rawQuantum as AssetListQuery['quantum'];
  const limit = integer(query['limit'], 50, 1, 100);
  const offset = integer(query['offset'], 0, 0, 10000);
  if (limit === undefined || offset === undefined) return undefined;

  const filters: Partial<Record<typeof textKeys[number], string>> = {};
  for (const key of textKeys) {
    const value = query[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > 200) return undefined;
    const trimmed = value.trim();
    if (trimmed) filters[key] = trimmed;
  }
  return { ...filters, ...(quantum && { quantum }), limit, offset };
}

function integer(value: unknown, fallback: number, min: number, max: number): number | undefined {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return undefined;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : undefined;
}

function readWithinBudget(read: AssetListOptions['read'], query: AssetListQuery, signal: AbortSignal): Promise<AssetListPage> {
  signal.throwIfAborted();
  return new Promise<AssetListPage>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    const attempt = async () => {
      try {
        return await read(query, signal);
      } catch (error) {
        if (!(error instanceof TransientInventoryReadError)) throw error;
        signal.throwIfAborted();
        return read(query, signal);
      }
    };
    void attempt().then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function projectPage(page: AssetListPage, limit: number, includeInventoryFields: boolean, includeDiscoveryFields: boolean): AssetListPage {
  if (!Number.isSafeInteger(page.total) || page.total < 0 ||
      !Array.isArray(page.items) || page.items.length > Math.min(limit, page.total)) {
    throw new Error('Invalid inventory response.');
  }

  const rowKind = includeInventoryFields && page.rowKind;
  const items = page.items.map(({ id, name, type, state, application, algorithms, environment, last_seen, source, quantum, risk_score, discovery, observation_id }) => {
    if (![id, name, type, state, application].every(field => typeof field === 'string') || !(rowKind === 'algorithm' ? /^CA-[A-F0-9]{8}$/i.test(id) : normalizeAssetId(id))) {
      throw new Error('Invalid inventory item.');
    }
    return {
      id, name, type, state, application,
      ...(includeDiscoveryFields && { discovery }),
      ...((includeDiscoveryFields || rowKind === 'observation') && { observation_id }),
      ...(includeInventoryFields && {
        algorithms: Array.isArray(algorithms) ? algorithms.filter(name => typeof name === 'string') : undefined,
        environment: typeof environment === 'string' ? environment : undefined,
        last_seen: typeof last_seen === 'string' ? last_seen : undefined,
        source: typeof source === 'string' ? source.slice(0, 256) : undefined,
        quantum, risk_score,
      }),
    };
  });

  return { total: page.total, items, ...(rowKind && { rowKind }) };
}
