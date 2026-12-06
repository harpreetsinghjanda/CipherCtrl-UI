import type { FastifyInstance } from 'fastify';
import { normalizeAssetId } from './asset-id';
import type { PolicyDecision } from './policy';
import { registerReportAttachment } from './report-attachment';

export interface CertificateRow {
  asset_id: string;
  certificate_name: string;
  expires_at: string | null;
  public_key_algorithm: string | null;
  signature_algorithm: string | null;
  issuer?: string | null;
  public_key_size?: number | null;
  application?: string | null;
  days_left?: number | null;
  quantum_status?: string | null;
}

const columns = ['asset_id', 'certificate_name', 'expires_at', 'public_key_algorithm', 'signature_algorithm'];
const enrichedColumns = [...columns, 'issuer', 'public_key_size', 'application', 'days_left', 'quantum_status'];

function csvCell(value: string | null): string {
  if (value === null) return '';
  if (typeof value !== 'string') throw new Error('Invalid certificate cell.');
  // Quote each cell and neutralize text spreadsheets could interpret as a formula.
  const safe = /^[\t\r\n]/.test(value) || /^[=+\-@＝＋－＠]/u.test(value.trimStart()) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function utcExpiry(value: string | null): string | null {
  if (value === null) return null;
  const parsed = new Date(value);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) || !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 19) !== value.slice(0, 19)) {
    throw new Error('Invalid UTC certificate expiry.');
  }
  return parsed.toISOString();
}

export function registerCertificateReport(
  app: FastifyInstance,
  authorize: (cookie: string | undefined) => Promise<PolicyDecision>,
  read: (signal: AbortSignal) => readonly CertificateRow[] | Promise<readonly CertificateRow[]>,
  enriched = false,
): void {
  registerReportAttachment(app, {
    path: enriched ? '/api/reports/certificates-v2' : '/api/reports/certificates',
    filename: enriched ? 'cipherctrl-certificate-expiry-algorithm-v2.csv' : 'cipherctrl-certificate-expiry-algorithm.csv',
    contentType: 'text/csv; charset=utf-8',
    authorize,
    serialize: async signal => {
      const rows = (await read(signal)).map(row => {
        if (!normalizeAssetId(row.asset_id) || typeof row.certificate_name !== 'string' || !row.certificate_name.trim()) {
          throw new Error('Invalid certificate identity.');
        }
        const base = [row.asset_id, row.certificate_name, utcExpiry(row.expires_at),
          row.public_key_algorithm, row.signature_algorithm];
        if (!enriched) return base.map(csvCell).join(',');
        if ((row.public_key_size != null && (!Number.isSafeInteger(row.public_key_size) || row.public_key_size <= 0)) ||
            (row.days_left != null && !Number.isSafeInteger(row.days_left)) ||
            [row.issuer, row.application, row.quantum_status].some(value => value != null && typeof value !== 'string')) {
          throw new Error('Invalid certificate enrichment.');
        }
        return [...base, row.issuer ?? null, row.public_key_size == null ? null : String(row.public_key_size),
          row.application ?? null, row.days_left == null ? null : String(row.days_left), row.quantum_status ?? null]
          .map(csvCell).join(',');
      });
      return [(enriched ? enrichedColumns : columns).join(','), ...rows].join('\r\n') + '\r\n';
    },
  });
}
