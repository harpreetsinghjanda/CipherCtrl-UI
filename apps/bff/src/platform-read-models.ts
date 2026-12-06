import type { AssetDetailRecord } from './asset-detail';
import type { AssetListItem, AssetListPage, AssetListQuery } from './asset-list';
import { normalizeAssetId } from './asset-id';
import type { CertificateRow } from './certificate-report';
import type { CorrelationQuery } from './discovery-correlations';
import { projectPlatformRunRows } from './discovery-runs';
import { PlatformApiClient, UpstreamResponseError } from './platform-api';

type Row = Record<string, unknown>;

export interface ApplicationRiskReportRow {
  id: string;
  name: string;
  business_unit: string | null;
  risk_score: number | null;
  severity: string | null;
  assessed_assets: number | null;
  vulnerable_assets: number | null;
  hndl: boolean | null;
  readiness: number | null;
}

function row(value: unknown): Row {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new UpstreamResponseError();
  return value as Row;
}

function rows(value: unknown): Row[] {
  if (!Array.isArray(value)) throw new UpstreamResponseError();
  return value.map(row);
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw new UpstreamResponseError();
  return value;
}

function assetId(value: unknown): string {
  const id = normalizeAssetId(text(value));
  if (!id) throw new UpstreamResponseError();
  return id;
}

function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new UpstreamResponseError();
  return value;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function riskScore(value: unknown): number {
  const score = number(value);
  if (!Number.isInteger(score) || score < 0 || score > 100) throw new UpstreamResponseError();
  return score;
}

function riskKeySize(value: unknown): number {
  const parsed = number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new UpstreamResponseError();
  return parsed;
}

function safeReference(value: unknown): string {
  const parsed = text(value);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(parsed)) throw new UpstreamResponseError();
  return parsed;
}

function severity(value: unknown): string | null {
  if (value == null) return null;
  if (value === 'critical' || value === 'high' || value === 'medium' || value === 'low') return value;
  throw new UpstreamResponseError();
}

function discoveryRunStatus(value: unknown): string {
  const parsed = text(value);
  if (!['queued', 'running', 'processing', 'completed', 'partial', 'failed'].includes(parsed)) throw new UpstreamResponseError();
  return parsed;
}

function nullableCount(value: unknown): number | null {
  if (value === null) return null;
  const parsed = number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new UpstreamResponseError();
  return parsed;
}

function nullableInteger(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new UpstreamResponseError();
  return value;
}

function nullableBoolean(value: unknown): boolean | null {
  if (value === null) return null;
  if (typeof value !== 'boolean') throw new UpstreamResponseError();
  return value;
}

function applicationRisk(item: Row): ApplicationRiskReportRow {
  return {
    id: safeReference(item.id), name: text(item.name),
    business_unit: optionalText(item.business_unit) ?? null,
    risk_score: item.risk_score == null ? null : riskScore(item.risk_score),
    severity: severity(item.severity),
    assessed_assets: nullableCount(item.assessed_assets ?? null),
    vulnerable_assets: nullableCount(item.vulnerable_assets ?? null),
    hndl: nullableBoolean(item.hndl ?? null),
    readiness: nullableReadiness(item.readiness ?? null),
  };
}

function nullableReadiness(value: unknown): number | null {
  if (value === null) return null;
  const parsed = number(value);
  if (parsed < 0 || parsed > 100) throw new UpstreamResponseError();
  return parsed;
}

function page(value: unknown, limit: number) {
  const source = row(value);
  const items = rows(source.items);
  const total = number(source.total);
  if (!Number.isSafeInteger(total) || total < 0 || items.length > Math.min(total, limit)) {
    throw new UpstreamResponseError();
  }
  return { total, items };
}

function optionalText(value: unknown): string | undefined {
  return value == null ? undefined : text(value);
}

function asset(item: Row): AssetListItem {
  return {
    id: assetId(item.id), name: text(item.name), type: text(item.type), state: text(item.state),
    application: text(item.application), environment: text(item.environment), last_seen: text(item.last_seen),
    algorithms: Array.isArray(item.algorithms) ? item.algorithms.map(text) : undefined,
    quantum: optionalText(item.quantum_status),
    risk_score: item.risk_score == null ? undefined : riskScore(item.risk_score),
  };
}

function detail(value: unknown): AssetDetailRecord {
  const item = row(value);
  return {
    id: assetId(item.id), name: text(item.name), type: text(item.type), state: text(item.state),
    owner: text(item.owner), environment: text(item.environment), data_class: text(item.data_class),
    first_seen: text(item.first_seen), last_seen: text(item.last_seen),
    algorithms: rows(item.algorithms).map(entry => ({
      role: text(entry.role), algorithm: optionalText(entry.algorithm), kind: optionalText(entry.kind),
      key_size: entry.key_size == null ? null : number(entry.key_size),
    })),
    links: rows(item.links).map(entry => ({
      kind: text(entry.kind), direction: text(entry.direction), other_id: assetId(entry.other_id),
      other_name: text(entry.other_name), other_type: text(entry.other_type),
    })),
    findings: rows(item.findings).map(entry => ({
      id: text(entry.id), algorithm_name: text(entry.algorithm_name), severity: text(entry.severity),
      state: text(entry.state), policy: text(entry.policy),
    })),
  };
}

const discovery = {
  code: { resource: 'observations', query: { surface: 'Code' }, fields: { Location: 'location', Algorithm: 'name', Confidence: 'confidence', Method: 'method' } },
  network: { resource: 'endpoints', query: {}, fields: {
    Protocol: 'protocol', 'Cipher suite': 'cipher_suite', 'Key exchange': 'key_exchange',
    'TLS version': 'tls_version', Signature: 'signature_algorithm', 'Certificate key': 'certificate_key',
    'Key exchange group': 'key_exchange_group', 'Key exchange status': 'key_exchange_quantum',
  } },
  iam: { resource: 'observations', query: { surface: 'IAM' }, fields: {} },
  infrastructure: { resource: 'observations', query: { surface: 'Infrastructure' }, fields: {} },
  'cloud-kms': { resource: 'keys', query: { type: 'kms_key' }, fields: { 'Key spec': 'key_spec', Region: 'region', 'Key state': 'key_state', Quantum: 'quantum_status' } },
} as const;

type LiveDiscoveryTab = keyof typeof discovery;

function discoveryFields(tab: LiveDiscoveryTab, item: Row): Record<string, string> {
  const fields: Record<string, string> = Object.fromEntries(Object.entries(discovery[tab].fields).flatMap(([label, field]) =>
    item[field] == null ? [] : [[label, text(item[field])]]));
  if (tab === 'network') {
    const host = safeField(item.host);
    const port = typeof item.port === 'number' && Number.isSafeInteger(item.port) && item.port > 0 && item.port <= 65535 ? String(item.port) : undefined;
    const address = safeField(item.ip_address);
    if (host) fields.Endpoint = port ? `${host}:${port}` : host;
    if (address) fields['IP address'] = address;
    return fields;
  }
  if (tab === 'cloud-kms') return fields;
  if (tab === 'code') return fields;

  const evidence = item.evidence != null && typeof item.evidence === 'object' && !Array.isArray(item.evidence)
    ? item.evidence as Row : {};
  const safeText = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 256) : undefined;
  const labels = tab === 'iam'
    ? { Provider: evidence.provider, Protocol: evidence.protocol, Signing: item.role === 'signature' ? item.name : undefined,
        Federation: evidence.federation, 'Token lifetime': evidence.token_lifetime, Quantum: item.algorithm_quantum }
    : { Library: evidence.library, 'Runtime evidence': evidence.runtime_evidence };
  for (const [label, value] of Object.entries(labels)) {
    const content = safeText(value);
    if (content) fields[label] = content;
  }
  if (tab === 'infrastructure') {
    const os = safeText(evidence.os);
    const kind = safeText(evidence.kind);
    if (os) fields.OS = os;
    if (kind) fields.Kind = kind;
  }
  if (tab === 'iam' && fields.Signing && typeof item.key_size === 'number' && Number.isSafeInteger(item.key_size) && item.key_size > 0) {
    fields.Signing += ' ' + item.key_size + '-bit';
  }
  if (tab === 'infrastructure') {
    const version = safeText(evidence.version);
    if (fields.Library && version) fields.Library += ' ' + version;
    if (typeof evidence.supported === 'boolean') fields.Support = evidence.supported ? 'Supported' : 'Unsupported';
    if (Array.isArray(evidence.protocols)) {
      const protocols = evidence.protocols.slice(0, 12).map(safeText).filter(Boolean);
      if (protocols.length) fields.Protocols = protocols.join(', ');
    }
  }
  return fields;
}

function safeField(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 256) : undefined;
}

export function platformReadModels(client: PlatformApiClient) {
  async function inventoryOptions(signal: AbortSignal) {
    let type: string[] | undefined;
    let application: string[] | undefined;
    try {
      const coverage = row(await client.getWorkspaceResource('reports/coverage', signal));
      const byType = row(coverage.assets_by_type);
      type = Object.entries(byType).filter(([, count]) => isCount(count)).map(([name]) => name);
    } catch (error) {
      if (signal.aborted) throw error;
    }
    try {
      const names = new Set<string>();
      const maxRows = 2000;
      const limit = 200;
      let total: number | undefined;
      do {
        const source = page(await client.getWorkspaceResource('applications', signal, { limit, offset: names.size }), limit);
        total ??= source.total;
        if (total > maxRows || total !== source.total || source.items.length !== Math.min(limit, total - names.size)) {
          throw new UpstreamResponseError();
        }
        for (const item of source.items) {
          const name = text(item.name).trim();
          if (!name || name.length > 120 || names.has(name)) throw new UpstreamResponseError();
          names.add(name);
        }
      } while (names.size < (total ?? 0));
      application = Array.from(names).sort((a, b) => a.localeCompare(b));
    } catch (error) {
      if (signal.aborted) throw error;
    }
    return { type, application };
  }

  async function discoveryOverview(signal: AbortSignal) {
    const optional = async (resource: Parameters<PlatformApiClient['getWorkspaceResource']>[0],
      query: Readonly<Record<string, string | number | boolean | undefined>> = {}) => {
      try { return await client.getWorkspaceResource(resource, signal, query); }
      catch (error) {
        if (signal.aborted) throw error;
        return undefined;
      }
    };
    const [overview, connectors, sources, runs, correlations] = await Promise.all([
      optional('reports/overview'), optional('connectors'), optional('sources'),
      optional('runs', { role: 'discovery', limit: 50 }),
      optional('correlations', { status: 'needs_review', limit: 1, offset: 0 }),
    ]);
    if (signal.aborted) throw signal.reason;
    return { overview, connectors, sources, runs, correlations };
  }

  async function overviewDetails(signal: AbortSignal) {
    const read = async <T>(resource: Parameters<PlatformApiClient['getWorkspaceResource']>[0],
      query: Readonly<Record<string, string | number | boolean | undefined>>,
      project: (value: unknown) => T): Promise<{ status: 'available'; data: T } | { status: 'unavailable' }> => {
      try {
        return { status: 'available', data: project(await client.getWorkspaceResource(resource, signal, query)) };
      } catch {
        if (signal.aborted) throw signal.reason;
        return { status: 'unavailable' };
      }
    };
    const [history, applications, assets, runs] = await Promise.all([
      read('history/readiness', { days: 365, interval: 'day' }, value => {
        const source = row(value);
        return rows(source.points).map(point => {
          const date = text(point.date);
          if (!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(date) || !Number.isFinite(Date.parse(date))) throw new UpstreamResponseError();
          return {
            date,
            readiness: nullableReadiness(point.readiness),
            quantum_vulnerable: nullableCount(point.quantum_vulnerable),
            quantum_safe: nullableCount(point.quantum_safe),
          };
        });
      }),
      read('risk/applications', { limit: 6 }, value => {
        const source = page(value, 6);
        return source.items.map(item => ({
          id: safeReference(item.id), name: text(item.name), business_unit: optionalText(item.business_unit) ?? null,
          assessed_assets: nullableCount(item.assessed_assets), vulnerable_assets: nullableCount(item.vulnerable_assets),
          hndl: typeof item.hndl === 'boolean' ? item.hndl : null,
          readiness: nullableReadiness(item.readiness), risk_score: item.risk_score == null ? null : riskScore(item.risk_score),
          severity: severity(item.severity),
        }));
      }),
      read('risk/assets', { limit: 5 }, value => {
        const source = page(value, 5);
        return source.items.map(item => {
          const topUse = item.top_use == null ? undefined : row(item.top_use);
          return {
            id: assetId(item.id), name: text(item.name), application: optionalText(item.application) ?? null,
            severity: severity(item.severity),
            risk_score: item.risk_score == null ? null : riskScore(item.risk_score),
            top_use: topUse ? { name: text(topUse.name), key_size: topUse.key_size == null ? null : riskKeySize(topUse.key_size) } : null,
          };
        });
      }),
      read('runs', { role: 'discovery', limit: 4 }, value => rows(value).map(item => {
        const startedAt = text(item.started_at);
        if (!Number.isFinite(Date.parse(startedAt))) throw new UpstreamResponseError();
        return {
          id: safeReference(item.id), source_name: text(item.source_name), status: discoveryRunStatus(item.status),
          scope: optionalText(item.scope) ?? null, started_at: startedAt,
          resources_succeeded: isCount(item.resources_succeeded) ? item.resources_succeeded : null,
          assets_created: isCount(item.assets_created) ? item.assets_created : null,
        };
      })),
    ]);
    return { history, applications, assets, runs };
  }

  async function getAsset(id: string, signal: AbortSignal) {
    try {
      return detail(await client.getWorkspaceResource(`assets/${assetId(id)}`, signal));
    } catch (error) {
      if (error instanceof UpstreamResponseError && error.status === 404) return undefined;
      throw error;
    }
  }

  return {
    overview: (signal: AbortSignal) => client.getOverview(signal),
    inventoryOptions,
    overviewDetails,
    discoveryOverview,
    correlations: (query: CorrelationQuery, signal: AbortSignal) => client.getWorkspaceResource('correlations', signal, {
      status: query.status, match_type: query.match_type, kind: query.kind, q: query.q, limit: query.limit, offset: query.offset,
    }),
    async runs(offset: number, limit: number, signal: AbortSignal, q?: string) {
      return projectPlatformRunRows(await client.getWorkspaceResource('runs', signal, { limit, offset, q }));
    },
    graph: (signal: AbortSignal) => client.getWorkspaceResource('graph', signal, { limit: 200 }),
    async integrations(signal: AbortSignal) {
      const [connectors, sources] = await Promise.allSettled([
        client.getWorkspaceResource('connectors', signal), client.getWorkspaceResource('sources', signal),
      ]);
      if (signal.aborted) throw signal.reason;
      return {
        connectors: connectors.status === 'fulfilled' ? connectors.value : undefined,
        sources: sources.status === 'fulfilled' ? sources.value : undefined,
        connectors_status: connectors.status === 'fulfilled' ? 'available' as const : 'unavailable' as const,
        sources_status: sources.status === 'fulfilled' ? 'available' as const : 'unavailable' as const,
      };
    },
    async assets({ limit, offset, q, type, state, application, quantum }: AssetListQuery, signal: AbortSignal): Promise<AssetListPage> {
      // The port's existing Keys view uses "key" for the public key-pair inventory type.
      const resourceType = type === 'key' ? 'key_pair' : type;
      try {
        const source = page(await client.getWorkspaceResource('assets', signal, {
          limit, offset, q, type: resourceType, state, application,
        }), limit);
        return { total: source.total, items: source.items.map(asset) };
      } catch (error) {
        if (!(error instanceof UpstreamResponseError) || error.status !== 404) throw error;
      }
      if (state && state !== 'active') throw new UpstreamResponseError(503);
      if (resourceType === 'ALGO') {
        if (application) throw new UpstreamResponseError(503);
        const source = page(await client.getWorkspaceResource('crypto-assets', signal, { limit, offset, q }), limit);
        return {
          total: source.total, rowKind: 'algorithm',
          items: source.items.map(item => ({
            id: text(item.id), name: text(item.name), type: 'ALGO', state: text(item.use_state), application: '',
            quantum: optionalText(item.quantum_status), last_seen: text(item.last_seen),
          })),
        };
      }
      const observationType = resourceType === 'key_pair' ? 'key' : resourceType;
      const quantumStatus = quantum === 'vulnerable' ? 'weak,vulnerable' : quantum;
      const source = page(await client.getWorkspaceResource('observations', signal, {
        limit, offset, q: q && !normalizeAssetId(q) ? q : undefined,
        asset_id: q ? normalizeAssetId(q) : undefined, resource_type: observationType, application, quantum_status: quantumStatus,
      }), limit);
      return {
        total: source.total, rowKind: 'observation',
        items: source.items.map(item => ({
          id: assetId(item.asset_id), observation_id: text(item.id), name: text(item.resource),
          type: text(item.resource_type), state: 'active', application: optionalText(item.application) ?? 'unknown',
          environment: optionalText(item.environment), last_seen: text(item.last_seen),
          source: text(item.source),
          algorithms: [text(item.name)], quantum: optionalText(item.quantum_status),
          risk_score: item.risk_score == null ? undefined : riskScore(item.risk_score),
        })),
      };
    },
    asset: getAsset,
    async discovery(tab: LiveDiscoveryTab, { limit, offset, q }: AssetListQuery, signal: AbortSignal): Promise<AssetListPage> {
      const mapping = discovery[tab];
      const source = page(await client.getWorkspaceResource(mapping.resource, signal, { ...mapping.query, limit, offset, q }), limit);
      const type = tab === 'cloud-kms' ? 'cloud_kms' : tab;
      const observation = mapping.resource === 'observations';
      return {
        total: source.total,
        items: source.items.map(item => ({
          id: assetId(observation ? item.asset_id : item.id),
          name: text(observation ? item.resource : item.name),
          type,
          state: text(observation ? item.use_state : item.state),
          application: optionalText(item.application) ?? 'Unavailable',
          environment: optionalText(item.environment),
          quantum: optionalText(observation ? item.quantum_status : item.quantum_status),
          ...(observation && { observation_id: text(item.id) }),
          discovery: discoveryFields(tab, item),
        })),
      };
    },
    cbom: (signal: AbortSignal) => client.getWorkspaceResource('cbom', signal),
    async executiveReadiness(signal: AbortSignal) {
      const overview = await client.getWorkspaceResource('reports/overview', signal);
      try {
        const source = page(await client.getWorkspaceResource('risk/applications', signal, { limit: 5, offset: 0 }), 5);
        return { overview, applications: source.items.map(applicationRisk) };
      } catch (error) {
        if (signal.aborted) throw error;
        return { overview, applications: undefined };
      }
    },
    async applicationRiskReport(signal: AbortSignal): Promise<ApplicationRiskReportRow[]> {
      const limit = 100;
      const maxRows = 2000;
      const result: ApplicationRiskReportRow[] = [];
      const ids = new Set<string>();
      let total: number | undefined;
      do {
        const source = page(await client.getWorkspaceResource('risk/applications', signal, {
          limit, offset: result.length,
        }), limit);
        total ??= source.total;
        if (total > maxRows || total !== source.total ||
            source.items.length !== Math.min(limit, total - result.length)) throw new UpstreamResponseError();
        for (const raw of source.items) {
          const item = applicationRisk(raw);
          if (ids.has(item.id)) throw new UpstreamResponseError();
          ids.add(item.id);
          result.push(item);
        }
      } while (result.length < (total ?? 0));
      return result;
    },
    async certificates(signal: AbortSignal): Promise<CertificateRow[]> {
      const limit = 200;
      const maxRows = 2000;
      const result: CertificateRow[] = [];
      const ids = new Set<string>();
      let total: number | undefined;
      do {
        const source = page(await client.getWorkspaceResource('certificates', signal, {
          state: 'all', limit, offset: result.length,
        }), limit);
        total ??= source.total;
        if (total !== source.total || total > maxRows || source.items.length !== Math.min(limit, total - result.length)) {
          throw new UpstreamResponseError();
        }
        for (const item of source.items) {
          const id = assetId(item.id);
          if (ids.has(id)) throw new UpstreamResponseError();
          ids.add(id);
          const expiry = optionalText(item.not_after);
          const date = expiry === undefined ? undefined : new Date(expiry);
          if (expiry !== undefined && (!/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(expiry) || !Number.isFinite(date?.getTime()))) {
            throw new UpstreamResponseError();
          }
          result.push({
            asset_id: id, certificate_name: text(item.name), expires_at: date?.toISOString() ?? null,
            public_key_algorithm: optionalText(item.public_key_algorithm) ?? null,
            signature_algorithm: optionalText(item.signature_algorithm) ?? null,
            issuer: optionalText(item.issuer) ?? null,
            public_key_size: item.public_key_size == null ? null : riskKeySize(item.public_key_size),
            application: optionalText(item.application) ?? null,
            days_left: nullableInteger(item.days_left ?? null),
            quantum_status: optionalText(item.quantum_status) ?? null,
          });
        }
      } while (result.length < total);
      return result;
    },
    async risk(offset: number, limit: number, signal: AbortSignal) {
      const source = page(await client.getWorkspaceResource('risk/assets', signal, { limit, offset }), limit);
      return {
        total: source.total,
        items: source.items.map(item => {
          const topUse = item.top_use == null ? undefined : row(item.top_use);
          return {
            id: assetId(item.id), name: text(item.name), score: riskScore(item.risk_score), factors: [],
            application: optionalText(item.application) ?? null,
            severity: severity(item.severity),
            quantum_status: optionalText(item.quantum_status) ?? null,
            hndl: nullableBoolean(item.hndl ?? null),
            top_use: topUse ? { name: text(topUse.name), key_size: topUse.key_size == null ? null : riskKeySize(topUse.key_size) } : null,
          };
        }),
        has_more: source.total > offset + source.items.length,
      };
    },
    async riskApplications(offset: number, limit: number, signal: AbortSignal) {
      const source = page(await client.getWorkspaceResource('risk/applications', signal, { limit, offset }), limit);
      return { total: source.total, items: source.items.map(applicationRisk) };
    },
    async riskDetail(id: string, signal: AbortSignal) {
      try {
        const item = row(await client.getWorkspaceResource(`risk/assets/${assetId(id)}`, signal));
        if (assetId(item.id) !== id) throw new UpstreamResponseError();
        return {
          id, name: text(item.name), score: riskScore(item.risk_score),
          factors: rows(item.factors).map(factor => ({ name: text(factor.label), value: number(factor.points) })),
        };
      } catch (error) {
        if (error instanceof UpstreamResponseError && error.status === 404) return undefined;
        throw error;
      }
    },
  };
}

export type PlatformReadModels = ReturnType<typeof platformReadModels>;
