import type { FastifyReply } from 'fastify';

const publicErrors: Readonly<Record<number, { code: string; message: string }>> = {
  400: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
  401: { code: 'AUTHENTICATION_REQUIRED', message: 'Sign in to continue.' },
  403: { code: 'ACCESS_DENIED', message: 'Access is denied.' },
  404: { code: 'NOT_FOUND', message: 'The requested resource is unavailable.' },
  405: { code: 'METHOD_NOT_ALLOWED', message: 'This request method is not allowed.' },
  413: { code: 'PAYLOAD_TOO_LARGE', message: 'The request is too large.' },
  415: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'The request format is not supported.' },
  429: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' },
  500: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' },
  502: { code: 'UPSTREAM_ERROR', message: 'The upstream service could not complete the request.' },
  503: { code: 'SERVICE_UNAVAILABLE', message: 'The service is unavailable. Try again later.' },
  504: { code: 'UPSTREAM_TIMEOUT', message: 'The upstream service did not respond in time.' },
};

export function sendPublicError(
  reply: FastifyReply,
  correlationId: string,
  statusCode: number | undefined,
): void {
  const preservedStatus =
    statusCode !== undefined && Number.isInteger(statusCode) && statusCode >= 400 && statusCode < 600
      ? statusCode
      : 500;
  const error = publicErrors[preservedStatus] ?? (
    preservedStatus < 500
      ? { code: 'REQUEST_REJECTED', message: 'The request was rejected.' }
      : publicErrors[500]
  );

  reply.code(preservedStatus)
    .header('cache-control', 'no-store')
    .header('x-correlation-id', correlationId)
    .send({
      ...error,
      correlationId,
    });
}
