import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import { buildBff } from '../src/app';
import { loadBffConfig } from '../src/config';
import { createLambdaHandler } from '../src/lambda';

const quietConfig = loadBffConfig({ BFF_LOG_LEVEL: 'silent' });

test('loads safe runtime defaults and validates environment overrides', () => {
  assert.deepEqual(loadBffConfig({}), {
    port: 3000,
    logLevel: 'info',
    bodyLimit: 65536,
    requestTimeout: 10000,
  });
  assert.deepEqual(loadBffConfig({
    BFF_PORT: '4000',
    BFF_LOG_LEVEL: 'warn',
    BFF_BODY_LIMIT_BYTES: '1024',
    BFF_REQUEST_TIMEOUT_MS: '5000',
  }), { port: 4000, logLevel: 'warn', bodyLimit: 1024, requestTimeout: 5000 });

  for (const [key, value] of [
    ['BFF_PORT', '65536'],
    ['BFF_PORT', '1e3'],
    ['BFF_PORT', ''],
    ['BFF_LOG_LEVEL', 'unrecognized'],
    ['BFF_BODY_LIMIT_BYTES', '0'],
    ['BFF_REQUEST_TIMEOUT_MS', '30001'],
  ]) {
    assert.throws(() => loadBffConfig({ [key]: value }), new RegExp(key));
  }
});

test('returns readiness with a server-generated correlation ID per request', async (t) => {
  const app = buildBff(quietConfig);
  t.after(() => app.close());

  const first = await app.inject({
    url: '/api/healthz',
    headers: { 'request-id': 'client-value', 'x-correlation-id': 'client-value' },
  });
  const second = await app.inject('/api/healthz');

  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.json(), { status: 'ok' });
  assert.match(String(first.headers['x-correlation-id']), /^[0-9a-f-]{36}$/);
  assert.notEqual(first.headers['x-correlation-id'], second.headers['x-correlation-id']);
});

test('normalizes validation, parse, size and missing-route errors', async (t) => {
  const app = buildBff({ ...quietConfig, bodyLimit: 32 });
  t.after(() => app.close());

  app.post('/test/validation', {
    schema: {
      body: {
        type: 'object',
        required: ['quantity'],
        properties: { quantity: { type: 'integer' } },
      },
    },
  }, async () => ({ ok: true }));

  for (const [payload, code, status] of [
    ['{}', 'INVALID_REQUEST', 400],
    ['{', 'INVALID_REQUEST', 400],
    ['{"quantity":"' + 'x'.repeat(32) + '"}', 'PAYLOAD_TOO_LARGE', 413],
  ] as const) {
    const response = await app.inject({
      method: 'POST',
      url: '/test/validation',
      headers: { 'content-type': 'application/json' },
      payload,
    });
    assert.equal(response.statusCode, status);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.deepEqual(Object.keys(response.json()).sort(), ['code', 'correlationId', 'message']);
    assert.equal(response.json().code, code);
    assert.equal(response.json().correlationId, response.headers['x-correlation-id']);
    assert.doesNotMatch(response.body, /quantity|FST_ERR|stack/);
  }

  const malformed = await app.inject('/api/%invalid');
  assert.equal(malformed.statusCode, 400);
  assert.equal(malformed.json().code, 'INVALID_REQUEST');
  assert.equal(malformed.json().correlationId, malformed.headers['x-correlation-id']);
  assert.doesNotMatch(malformed.body, /%invalid/);

  const missing = await app.inject('/api/unknown');
  assert.equal(missing.statusCode, 404);
  assert.deepEqual(missing.json(), {
    code: 'NOT_FOUND',
    message: 'The requested resource is unavailable.',
    correlationId: missing.headers['x-correlation-id'],
  });
});

test('keeps credentials, payloads and internal errors out of responses and logs', async (t) => {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const app = buildBff(loadBffConfig({}), stream);
  t.after(() => app.close());

  app.post('/test/failure', async () => {
    throw new Error('sentinel-stack-detail');
  });

  const response = await app.inject({
    method: 'POST',
    url: '/test/failure?value=sentinel-query',
    headers: { authorization: 'Bearer sentinel-token', cookie: 'test=sentinel-cookie' },
    payload: { private: 'sentinel-body' },
  });
  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.json(), {
    code: 'INTERNAL_ERROR',
    message: 'The request could not be completed.',
    correlationId: response.headers['x-correlation-id'],
  });

  const logs = lines.join('');
  assert.doesNotMatch(response.body + logs, /sentinel-/);
  const completed = logs.trim().split('\n').map(line => JSON.parse(line))
    .find(entry => entry.msg === 'Request completed');
  assert.equal(completed?.correlationId, response.headers['x-correlation-id']);
  assert.equal(completed?.route, '/test/failure');
  assert.equal(completed?.statusCode, 500);
  assert.ok(completed.durationMs >= 0);
});

type LambdaProxy = ReturnType<typeof createLambdaHandler>;
type GatewayEvent = Parameters<LambdaProxy>[0];
type LambdaContext = NonNullable<Parameters<LambdaProxy>[1]>;

const context: LambdaContext = {
  callbackWaitsForEmptyEventLoop: false,
  functionName: 'local-bff',
  functionVersion: '$LATEST',
  invokedFunctionArn: 'arn:aws:lambda:eu-west-2:000000000000:function:local-bff',
  memoryLimitInMB: '128',
  awsRequestId: 'local-aws-request',
  logGroupName: 'local',
  logStreamName: 'local',
  getRemainingTimeInMillis: () => 10000,
  done: () => undefined,
  fail: () => undefined,
  succeed: () => undefined,
};

function gatewayEvent(rawPath: string, cookies?: string[]): GatewayEvent {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath,
    rawQueryString: '',
    headers: { host: 'example.invalid' },
    cookies,
    requestContext: {
      accountId: '000000000000',
      apiId: 'local',
      domainName: 'example.invalid',
      domainPrefix: 'local',
      http: {
        method: 'GET',
        path: rawPath,
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'local-test',
      },
      requestId: 'local-gateway-request',
      routeKey: '$default',
      stage: '$default',
      time: '24/Nov/2026:00:00:00 +0000',
      timeEpoch: 1795478400000,
    },
    isBase64Encoded: false,
  };
}

test('translates HTTP API v2 request cookies, redirects and response headers locally', async (t) => {
  const app = buildBff(quietConfig);
  t.after(() => app.close());

  app.get<{ Querystring: { q: string } }>('/test/transport', async (request, reply) => {
    assert.equal(request.query.q, 'one,two');
    assert.equal(request.headers['x-apigateway-event'], undefined);
    assert.match(String(request.headers.cookie), /first=one/);
    assert.match(String(request.headers.cookie), /second=two/);

    return reply.header('set-cookie', [
      'first=cleared; Path=/; HttpOnly',
      'second=cleared; Path=/; HttpOnly',
    ]).redirect('/api/healthz', 303);
  });

  const proxy = createLambdaHandler(app);
  const event = {
    ...gatewayEvent('/test/transport', ['first=one', 'second=two']),
    rawQueryString: 'q=one%2Ctwo',
    queryStringParameters: { q: 'one,two' },
  };
  const result = await proxy(event, context);
  assert.equal(result.statusCode, 303);
  assert.equal(result.headers?.location, '/api/healthz');
  assert.match(String(result.headers?.['x-correlation-id']), /^[0-9a-f-]{36}$/);
  assert.deepEqual(result.cookies, [
    'first=cleared; Path=/; HttpOnly',
    'second=cleared; Path=/; HttpOnly',
  ]);
});

test('preserves the public error envelope through the HTTP API v2 adapter', async (t) => {
  const app = buildBff(quietConfig);
  t.after(() => app.close());
  const proxy = createLambdaHandler(app);

  const result = await proxy(gatewayEvent('/api/unknown'), context);
  assert.equal(result.statusCode, 404);
  assert.equal(result.headers?.['cache-control'], 'no-store');
  assert.deepEqual(JSON.parse(result.body), {
    code: 'NOT_FOUND',
    message: 'The requested resource is unavailable.',
    correlationId: result.headers?.['x-correlation-id'],
  });
});
