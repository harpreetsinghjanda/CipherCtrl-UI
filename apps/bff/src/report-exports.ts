import type { FastifyInstance } from 'fastify';
import type { ApplicationRiskReportRow } from './platform-read-models';
import { sendPublicError } from './errors';
import type { PolicyDecision } from './policy';
import { registerReportAttachment } from './report-attachment';

interface ReportExportOptions {
  authorize(cookie: string | undefined): Promise<PolicyDecision>;
  demo?: boolean;
  executiveRead?: (signal: AbortSignal) => Promise<{ overview: unknown; applications?: readonly ApplicationRiskReportRow[] }>;
  applicationRiskRead?: (signal: AbortSignal) => Promise<readonly ApplicationRiskReportRow[]>;
  overviewRead?: (signal: AbortSignal) => Promise<unknown>;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function markdownCell(value: string): string {
  return value.replace(/[\\`*_{}[\]()#+.!|><-]/g, '\\$&').replace(/[\r\n]+/g, '<br>');
}

function csvCell(value: string | number | boolean | null): string {
  if (value === null) return '';
  const raw = String(value);
  const safe = /^[\t\r\n]/.test(raw) || /^[=+\-@＝＋－＠]/u.test(raw.trimStart()) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function score(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

function date(value: unknown): string | null {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

function display(value: number | null): string {
  return value === null ? 'Unavailable' : String(value);
}

function executiveMarkdown(input: { overview: unknown; applications?: readonly ApplicationRiskReportRow[] }): string {
  const overview = record(input.overview);
  if (!overview) throw new Error('Invalid overview response.');
  const workspace = typeof overview.workspace === 'string' && overview.workspace.trim() ? overview.workspace : 'Unavailable';
  const evidenceDate = date(overview.last_scan_at) ?? date(overview.history_started_on);
  const readiness = score(overview.pqc_readiness_score);
  const metrics: [string, string][] = [
    ['PQC readiness score (%)', display(readiness)],
    ['Cryptographic assets', display(count(overview.crypto_assets))],
    ['Quantum-vulnerable assets', display(count(overview.quantum_vulnerable_assets))],
    ['Critical applications', display(count(overview.critical_applications))],
    ['HNDL-exposed assets', display(count(overview.hndl_exposed_assets))],
    ['Certificates expiring within 90 days', display(count(overview.certificates_expiring_within_90_days))],
  ];
  const ranked = input.applications;
  const appSection = ranked === undefined
    ? 'Ranked applications are unavailable because the risk applications source could not be read.'
    : ranked.length
      ? ['| Rank | Application | Business unit | Risk score | Severity | Assessed assets | Vulnerable assets | HNDL | Readiness (%) |',
        '| ---: | --- | --- | ---: | --- | ---: | ---: | --- | ---: |',
        ...ranked.slice(0, 5).map((app, index) => `| ${index + 1} | ${markdownCell(app.name)} | ${app.business_unit ? markdownCell(app.business_unit) : 'Unavailable'} | ${display(app.risk_score)} | ${app.severity ?? 'Unavailable'} | ${display(app.assessed_assets)} | ${display(app.vulnerable_assets)} | ${app.hndl === null ? 'Unavailable' : app.hndl ? 'Yes' : 'No'} | ${display(app.readiness)} |`)].join('\n')
      : 'No ranked application rows were returned.';
  return [
    '# Executive PQC readiness', '',
    `- Workspace: ${markdownCell(workspace)}`,
    `- Generated: ${new Date().toISOString()}`,
    `- Evidence date: ${evidenceDate ?? 'Unavailable'}`,
    '- Scope: workspace-level API snapshot; metrics retain their source units.', '',
    '## Readiness snapshot', '',
    '| Metric | Value |', '| --- | ---: |',
    ...metrics.map(([label, value]) => `| ${label} | ${value} |`), '',
    '## Highest-risk applications', '', appSection, '',
    '## Coverage limitations', '',
    '- Discovery coverage percentage and migration progress are unavailable because the API does not provide approved definitions and source fields.',
    '- Asset, application, and certificate counts have different units and are not combined.',
    '- This report is an operational snapshot, not an audit or compliance assessment.', '',
  ].join('\n');
}

function applicationRiskCsv(rows: readonly ApplicationRiskReportRow[]): string {
  const columns = ['application_id', 'application', 'business_unit', 'risk_score', 'severity', 'assessed_assets', 'vulnerable_assets', 'hndl_exposed', 'readiness_percent'];
  const data = rows.map(app => [app.id, app.name, app.business_unit, app.risk_score, app.severity,
    app.assessed_assets, app.vulnerable_assets, app.hndl, app.readiness].map(csvCell).join(','));
  return [columns.join(','), ...data].join('\r\n') + '\r\n';
}

function evidenceMarkdown(value: unknown): string {
  const overview = record(value);
  if (!overview) throw new Error('Invalid overview response.');
  const workspace = typeof overview.workspace === 'string' && overview.workspace.trim() ? overview.workspace : 'Unavailable';
  return [
    '# Evidence inventory', '',
    `- Workspace: ${markdownCell(workspace)}`,
    `- Inventory generated: ${new Date().toISOString()}`,
    `- Evidence date: ${date(overview.last_scan_at) ?? date(overview.history_started_on) ?? 'Unavailable'}`,
    '- Scope: report artifacts available to the authenticated workspace reader.', '',
    '| Artifact | Format | Source and scope |', '| --- | --- | --- |',
    '| CycloneDX CBOM | JSON | Workspace CBOM export; source API contract |',
    '| Executive PQC readiness | Markdown | Workspace overview and ranked application risk rows |',
    '| Application risk register | CSV | All application rows returned by the paged risk API, up to the export limit |',
    '| Certificate expiry and algorithm | CSV | Certificate rows returned by the certificate API; includes enriched fields when supplied |',
    '| Remediation status | Unavailable | No approved bounded all-status report contract is available |', '',
    '## Limitations', '',
    '- This inventory lists available data artifacts; it does not map evidence to regulations or claim control completion.',
    '- Data reflects the source API response at generation time. Missing source fields remain unavailable.',
    '- Migration progress, regulatory mappings, and evidence ownership are unavailable pending reviewed contracts.', '',
  ].join('\n');
}

export function registerReportExports(app: FastifyInstance, options: ReportExportOptions): void {
  app.get('/api/reports/status', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const decision = await options.authorize(request.headers.cookie);
    if (decision !== 'permit') return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    if (Object.keys(request.query ?? {}).length) return sendPublicError(reply, request.id, 400);
    return { demo: options.demo === true, remediation_available: false };
  });

  if (options.executiveRead) registerReportAttachment(app, {
    path: '/api/reports/executive-readiness', filename: 'executive-pqc-readiness.md',
    contentType: 'text/markdown; charset=utf-8', authorize: options.authorize,
    serialize: async signal => executiveMarkdown(await options.executiveRead!(signal)),
  });
  if (options.applicationRiskRead) registerReportAttachment(app, {
    path: '/api/reports/application-risk', filename: 'application-risk-register.csv',
    contentType: 'text/csv; charset=utf-8', authorize: options.authorize,
    serialize: async signal => applicationRiskCsv(await options.applicationRiskRead!(signal)),
  });
  if (options.overviewRead) registerReportAttachment(app, {
    path: '/api/reports/evidence-inventory', filename: 'evidence-inventory.md',
    contentType: 'text/markdown; charset=utf-8', authorize: options.authorize,
    serialize: async signal => evidenceMarkdown(await options.overviewRead!(signal)),
  });
}
