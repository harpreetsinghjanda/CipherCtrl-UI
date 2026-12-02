import type { FastifyInstance } from 'fastify';
import { sendPublicError } from './errors';
import type { PolicyDecision } from './policy';

interface AttachmentOptions {
  path: string;
  filename: string;
  contentType: string;
  authorize(cookie: string | undefined): Promise<PolicyDecision>;
  serialize(): string;
}

export function registerReportAttachment(app: FastifyInstance, options: AttachmentOptions): void {
  app.get(options.path, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const decision = await options.authorize(request.headers.cookie);
    if (decision !== 'permit') {
      return sendPublicError(reply, request.id, decision === 'unauthenticated' ? 401 : decision === 'unavailable' ? 503 : 403);
    }
    if (Object.keys(request.query ?? {}).length > 0) return sendPublicError(reply, request.id, 400);
    try {
      const data = options.serialize();
      if (Buffer.byteLength(data) > 1024 * 1024) return sendPublicError(reply, request.id, 502);
      return reply
        .header('content-disposition', `attachment; filename="${options.filename}"`)
        .header('x-content-type-options', 'nosniff')
        .type(options.contentType)
        .send(data);
    } catch {
      return sendPublicError(reply, request.id, 502);
    }
  });
}
