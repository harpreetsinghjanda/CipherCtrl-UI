import type { FastifyInstance } from 'fastify';
import type { PolicyDecision } from './policy';
import { registerReportAttachment } from './report-attachment';

interface CbomReportOptions {
  authorize(cookie: string | undefined): Promise<PolicyDecision>;
  read(): unknown;
}

export const cbomFilename = 'cipherctrl-cbom.json';

function isCbom(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const bom = value as Record<string, unknown>;
  return bom['bomFormat'] === 'CycloneDX' && bom['specVersion'] === '1.6' &&
    typeof bom['version'] === 'number' && Number.isSafeInteger(bom['version']) && bom['version'] > 0 &&
    Array.isArray(bom['components']);
}

export function registerCbomReport(app: FastifyInstance, options: CbomReportOptions): void {
  registerReportAttachment(app, {
    path: '/api/reports/cbom',
    filename: cbomFilename,
    contentType: 'application/json',
    authorize: options.authorize,
    serialize: () => {
      const artifact = options.read();
      if (!isCbom(artifact)) throw new Error('Invalid CBOM artifact.');
      return JSON.stringify(artifact);
    },
  });
}
