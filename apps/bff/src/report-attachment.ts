import type { FastifyInstance } from 'fastify';
import { sendPublicError } from './errors';
import type { PolicyDecision } from './policy';

interface AttachmentOptions {
  path: string;
  filename: string;
  contentType: string;
  maxBytes?: number;
  authorize(cookie: string | undefined): Promise<PolicyDecision>;
  serialize(signal: AbortSignal): string | Promise<string>;
}

export function registerReportAttachment(app: FastifyInstance, options: AttachmentOptions): void {
  app.get(options.path, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const decision = await options.authorize(request.headers.cookie);
    if (decision !== 'permit') {
      return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    }
    if (Object.keys(request.query ?? {}).length > 0) return sendPublicError(reply, request.id, 400);
    const timeout = AbortSignal.timeout(7000);
    try {
      const data = await options.serialize(AbortSignal.any([request.signal, timeout]));
      if (Buffer.byteLength(data) > (options.maxBytes ?? 1024 * 1024)) return sendPublicError(reply, request.id, 502);
      return reply
        .header('content-disposition', `attachment; filename="${options.filename}"`)
        .header('x-content-type-options', 'nosniff')
        .type(options.contentType)
        .send(data);
    } catch {
      if (request.signal.aborted) return reply;
      return sendPublicError(reply, request.id, timeout.aborted ? 504 : 502);
    }
  });
}
