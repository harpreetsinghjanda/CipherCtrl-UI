import type { FastifyInstance } from 'fastify';
import { sendPublicError } from '../src/errors';
import type { PolicyDecision } from '../src/policy';
import fixture from '../test/fixtures/integrations.json';

export function registerIntegrations(
  app: FastifyInstance, authorize: (cookie: string | undefined) => Promise<PolicyDecision>,
  data: {
    connectors: readonly Pick<typeof fixture.connectors[number], 'type' | 'version' | 'display_name' | 'description' | 'surface'>[];
    sources: readonly (Pick<typeof fixture.sources[number], 'id' | 'name' | 'connector_name' | 'enabled'> & { last_run_at: string | null })[];
  } = fixture,
  read?: (cookie: string | undefined, signal: AbortSignal) => Promise<{ connectors: unknown; sources: unknown }>,
): void {
  app.get('/api/integrations/sources', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const decision = await authorize(request.headers.cookie);
    if (decision !== 'permit') {
      return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    }
    if (Object.keys(request.query ?? {}).length) return sendPublicError(reply, request.id, 400);
    let response: { connectors: unknown; sources: unknown } = data;
    if (read) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try { response = await read(request.headers.cookie, AbortSignal.any([request.signal, controller.signal])); }
      catch {
        if (request.signal.aborted) return reply;
        return sendPublicError(reply, request.id, controller.signal.aborted ? 504 : 502);
      }
      finally { clearTimeout(timer); }
    }
    if (!Array.isArray(response.connectors) || !Array.isArray(response.sources)) return sendPublicError(reply, request.id, 502);
    try {
      const connectors = response.connectors.map(row => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid connector response.');
        const item = row as Record<string, unknown>;
        if (typeof item['type'] !== 'string' || typeof item['version'] !== 'string' || typeof item['display_name'] !== 'string') {
          throw new Error('Invalid connector fields.');
        }
        return { type: item['type'], version: item['version'], display_name: item['display_name'],
          ...(typeof item['description'] === 'string' && { description: item['description'] }),
          ...(typeof item['surface'] === 'string' && { surface: item['surface'] }) };
      });
      const sources = response.sources.map(row => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid source response.');
        const item = row as Record<string, unknown>;
        if (typeof item['id'] !== 'string' || typeof item['name'] !== 'string' ||
            typeof item['connector_name'] !== 'string' || typeof item['enabled'] !== 'boolean') {
          throw new Error('Invalid source fields.');
        }
        return { id: item['id'], name: item['name'], connector_name: item['connector_name'], enabled: item['enabled'],
          last_run_at: typeof item['last_run_at'] === 'string' || item['last_run_at'] === null ? item['last_run_at'] : null };
      });
      return {
        connectors,
        sources,
        ...(!read && { demo: true }),
      };
    } catch { return sendPublicError(reply, request.id, 502); }
  });
}
