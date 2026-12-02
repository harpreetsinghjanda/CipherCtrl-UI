import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { pilotRequestHeaders } from '../fixture/hosted-pilot';

test('hosted pilot accepts only the configured origin secret and strips it before routing', () => {
  const headers: APIGatewayProxyEventV2['headers'] = {
    host: 'api.execute-api.eu-west-1.amazonaws.com', origin: 'https://pilot.cloudfront.net',
  };
  const expectedHost = 'pilot.cloudfront.net';
  assert.equal(pilotRequestHeaders(headers, 'test-origin-secret', expectedHost), undefined);
  headers['x-cc-pilot-origin'] = 'wrong-secret';
  assert.equal(pilotRequestHeaders(headers, 'test-origin-secret', expectedHost), undefined);
  headers['x-cc-pilot-origin'] = 'test-origin-secret';
  assert.deepEqual(pilotRequestHeaders(headers, 'test-origin-secret', expectedHost), {
    host: expectedHost, origin: 'https://pilot.cloudfront.net',
  });
  assert.equal(headers.host, 'api.execute-api.eu-west-1.amazonaws.com');
});
