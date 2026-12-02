import type { FastifyInstance } from 'fastify';
import { assetIdPattern } from './asset-id';
import type { PolicyDecision } from './policy';
import { registerReportAttachment } from './report-attachment';

interface CertificateRow {
  asset_id: string;
  certificate_name: string;
  expires_at: string | null;
  public_key_algorithm: string | null;
  signature_algorithm: string | null;
}

const columns = ['asset_id', 'certificate_name', 'expires_at', 'public_key_algorithm', 'signature_algorithm'];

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
  read: () => readonly CertificateRow[],
): void {
  registerReportAttachment(app, {
    path: '/api/reports/certificates',
    filename: 'cipherctrl-certificate-expiry-algorithm.csv',
    contentType: 'text/csv; charset=utf-8',
    authorize,
    serialize: () => {
      const rows = read().map(row => {
        if (!assetIdPattern.test(row.asset_id) || typeof row.certificate_name !== 'string' || !row.certificate_name.trim()) {
          throw new Error('Invalid certificate identity.');
        }
        return [row.asset_id, row.certificate_name, utcExpiry(row.expires_at),
          row.public_key_algorithm, row.signature_algorithm].map(csvCell).join(',');
      });
      return [columns.join(','), ...rows].join('\r\n') + '\r\n';
    },
  });
}
