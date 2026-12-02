import { randomUUID } from 'node:crypto';
import type { Writable } from 'node:stream';
import fastify, { LogController, type FastifyInstance } from 'fastify';
import type { BffConfig } from './config';
import { sendPublicError } from './errors';
import { registerCognitoLogin, type CognitoLoginOptions } from './cognito-login';

export function buildBff(config: BffConfig, logStream?: Writable, login?: CognitoLoginOptions): FastifyInstance {
  const app = fastify({
    bodyLimit: config.bodyLimit,
    requestTimeout: config.requestTimeout,
    logController: new LogController({
      disableRequestLogging: true,
      requestIdLogLabel: 'correlationId',
    }),
    logger: {
      level: config.logLevel,
      stream: logStream,
      redact: [
        'req.headers',
        'res.headers',
        'req.body',
        'res.body',
        'headers',
        'body',
        'err',
      ],
    },
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    frameworkErrors: (error, request, reply) => {
      sendPublicError(reply, request.id, error.statusCode);
    },
  });

  app.addHook('onRequest', (request, reply, done) => {
    reply.header('x-correlation-id', request.id);
    done();
  });

  app.addHook('onResponse', (request, reply, done) => {
    const level = reply.statusCode >= 500 ? 'error' : 'info';
    request.log[level]({
      method: request.method,
      route: request.routeOptions.url,
      statusCode: reply.statusCode,
      durationMs: reply.elapsedTime,
    }, 'Request completed');
    done();
  });

  app.setNotFoundHandler((request, reply) => {
    sendPublicError(reply, request.id, 404);
  });

  app.setErrorHandler((error, request, reply) => {
    const statusCode = error instanceof Error && 'statusCode' in error
      && typeof error.statusCode === 'number'
      ? error.statusCode
      : undefined;
    sendPublicError(reply, request.id, statusCode);
  });

  app.get('/api/healthz', {
    schema: {
      response: {
        200: {
          type: 'object',
          required: ['status'],
          properties: { status: { type: 'string', const: 'ok' } },
          additionalProperties: false,
        },
      },
    },
  }, async () => ({ status: 'ok' }));

  if (login) registerCognitoLogin(app, login);
  return app;
}
