import type { FastifyInstance } from 'fastify';
import { sendPublicError } from './errors';
import { UpstreamTimeoutError } from './platform-api';
import type { PolicyDecision } from './policy';

interface OverviewOptions {
  authorize(cookie: string | undefined): Promise<PolicyDecision>;
  read(cookie: string | undefined, signal: AbortSignal): unknown | Promise<unknown>;
  demo?: {
    readonly quantum_filter_available?: boolean;
    readonly quantum_vulnerable_assets?: number;
    readonly certificates_expiring_within_90_days?: number;
    readonly hndl_exposed_assets?: number;
    readonly hndl_expiry_window_days?: number;
    readonly algorithms_in_use?: readonly { algorithm_name: string; asset_count: number; quantum_vulnerable: boolean }[];
    readonly expiring_certificates?: readonly { asset_id: string; name: string; expires_at: string }[];
    readonly pqc_readiness_score: number;
    readonly inventory_by_quantum_status: readonly { quantum_status: string; asset_count: number }[];
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function overviewProjection(source: Record<string, unknown>, demo?: OverviewOptions['demo']) {
  if (!isCount(source['crypto_assets']) || !isRecord(source['findings_by_severity'])) return undefined;
  const findings = Object.entries(source['findings_by_severity']);
  if (!findings.every(([, count]) => isCount(count))) return undefined;
  const result: Record<string, unknown> = {
    crypto_assets: source['crypto_assets'],
    findings_by_severity: Object.fromEntries(findings),
  };
  const countFields = ['quantum_vulnerable_assets', 'certificates_expiring_within_90_days', 'hndl_exposed_assets'] as const;
  for (const field of countFields) if (isCount(source[field])) result[field] = source[field];
  const readiness = source['pqc_readiness_score'];
  if (typeof readiness === 'number' && Number.isFinite(readiness) && readiness >= 0 && readiness <= 100) {
    result['pqc_readiness_score'] = readiness;
  }
  if (source['inventory_by_quantum_status'] !== undefined) {
    const raw = source['inventory_by_quantum_status'];
    const entries = Array.isArray(raw) ? raw.map(row => {
      if (!isRecord(row)) return undefined;
      const status = row['quantum_status'];
      const count = row['asset_count'];
      return typeof status === 'string' && isCount(count) ? { quantum_status: status, asset_count: count } : undefined;
    }) : isRecord(raw) ? Object.entries(raw).map(([status, count]) =>
      isCount(count) ? { quantum_status: status, asset_count: count } : undefined) : undefined;
    if (entries?.every(Boolean)) result['inventory_by_quantum_status'] = entries;
  }
  if (Array.isArray(source['algorithms_in_use'])) {
    const rows = source['algorithms_in_use'].map(row => {
      if (!isRecord(row)) return undefined;
      const name = row['algorithm_name'] ?? row['name'];
      const count = row['asset_count'] ?? row['assets'];
      const vulnerable = typeof row['quantum_vulnerable'] === 'boolean'
        ? row['quantum_vulnerable'] : row['quantum_status'] === 'vulnerable' ? true : row['quantum_status'] === 'resistant' ? false : null;
      return typeof name === 'string' && (isCount(count) || count === null) &&
        (typeof vulnerable === 'boolean' || vulnerable === null)
        ? { algorithm_name: name, asset_count: count, quantum_vulnerable: vulnerable } : undefined;
    });
    if (rows.every(Boolean)) result['algorithms_in_use'] = rows;
  }
  if (Array.isArray(source['expiring_certificates'])) {
    const rows = source['expiring_certificates'].map(row => {
      if (!isRecord(row)) return undefined;
      const assetId = row['asset_id'];
      const name = row['name'];
      const expiresAt = row['expires_at'] ?? row['not_after'];
      return typeof assetId === 'string' && typeof name === 'string' &&
        (typeof expiresAt === 'string' || expiresAt === null)
        ? { asset_id: assetId, name, expires_at: expiresAt } : undefined;
    });
    if (rows.every(Boolean)) result['expiring_certificates'] = rows;
  }
  return { ...result, ...(demo && { ...demo, demo: true }) };
}

export function registerOverview(app: FastifyInstance, options: OverviewOptions): void {
  app.get('/api/overview', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const decision = await options.authorize(request.headers.cookie);
    if (decision !== 'permit') {
      return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    }
    if (Object.keys(request.query ?? {}).length > 0) return sendPublicError(reply, request.id, 400);

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(new DOMException('Upstream timeout.', 'TimeoutError')), 7000);
      const signal = AbortSignal.any([request.signal, controller.signal]);
      let source: unknown;
      try {
        source = await options.read(request.headers.cookie, signal);
      } finally {
        clearTimeout(timeout);
      }
      if (isRecord(source)) {
        const projected = overviewProjection(source, options.demo);
        if (projected) return projected;
      }
    } catch (error) {
      if (request.signal.aborted) return reply;
      return sendPublicError(reply, request.id, error instanceof UpstreamTimeoutError ? 504 : 502);
    }
    return sendPublicError(reply, request.id, 502);
  });
}
