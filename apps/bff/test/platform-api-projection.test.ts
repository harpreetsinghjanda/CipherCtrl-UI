import assert from 'node:assert/strict';
import { test } from 'node:test';
import fastify from 'fastify';
import { registerDiscoveryRuns, projectPlatformRunRows } from '../src/discovery-runs';
import { registerOverview } from '../src/overview';
import { buildFixtureBff } from '../fixture/app';
import { buildBff } from '../src/app';
import { loadBffConfig } from '../src/config';
import { platformReadModels } from '../src/platform-read-models';
import { PlatformApiClient, UpstreamResponseError } from '../src/platform-api';

test('Overview maps API aggregate names and shapes into the current UI fields', async t => {
  const app = fastify();
  t.after(() => app.close());
  const client = new PlatformApiClient({
    origin: 'https://platform.example', workspace: 'default', secretId: 'test-secret', region: 'eu-west-1',
  });
  t.after(() => client.close());
  t.mock.method(client, 'getWorkspaceResource', async () => ({
      workspace: 'Default Workspace', crypto_assets: 8, findings_by_severity: { high: 2, low: 0 },
      assets_by_risk: { critical: 1, high: 3, medium: 0, low: 4, extra: 99 },
      quantum_vulnerable_assets: 3, certificates_expiring_within_90_days: 1, pqc_readiness_score: 67,
      hndl_exposed_assets: 2, inventory_by_quantum_status: { vulnerable: 3, resistant: 5 },
      algorithms_in_use: [
        { name: 'RSA-2048', assets: 4, quantum_status: 'weak' },
        { name: 'ML-KEM-768', assets: 2, quantum_status: 'hybrid' },
      ],
      expiring_certificates: [{ asset_id: 'AST-1002', name: 'payments.example', not_after: '2026-12-20T00:00:00Z' }],
  }));
  registerOverview(app, {
    authorize: async () => 'permit',
    read: (_cookie, signal) => client.getOverview(signal),
  });
  const response = await app.inject('/api/overview');
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    crypto_assets: 8, findings_by_severity: { high: 2, low: 0 }, quantum_vulnerable_assets: 3,
    assets_by_risk: { critical: 1, high: 3, medium: 0, low: 4 },
    certificates_expiring_within_90_days: 1, pqc_readiness_score: 67, hndl_exposed_assets: 2,
    inventory_by_quantum_status: [
      { quantum_status: 'vulnerable', asset_count: 3 }, { quantum_status: 'resistant', asset_count: 5 },
    ],
    algorithms_in_use: [
      { algorithm_name: 'RSA-2048', asset_count: 4, quantum_vulnerable: true },
      { algorithm_name: 'ML-KEM-768', asset_count: 2, quantum_vulnerable: false },
    ],
    expiring_certificates: [{ asset_id: 'AST-1002', name: 'payments.example', expires_at: '2026-12-20T00:00:00Z' }],
  });
});

test('Discovery runs bounds the upstream page and preserves nullable finish time', async t => {
  const app = fastify();
  t.after(() => app.close());
  registerDiscoveryRuns(app, {
    authorize: async () => 'permit',
    read: async (_cookie, offset, limit) => {
      assert.equal(offset, 10);
      assert.equal(limit, 3);
      return projectPlatformRunRows([
        { id: 'run-1', status: 'running', trigger: 'manual', source_name: 'probe', surface: 'Network traffic',
          started_at: '2026-11-30T10:00:00Z', finished_at: null, record_count: 0, quarantined_count: 0, error_count: 0 },
        { id: 'run-2', status: 'complete', trigger: 'scheduled', source_name: 'repo', started_at: '2026-11-29T10:00:00Z',
          finished_at: '2026-11-29T10:01:00Z', record_count: 4, quarantined_count: 1, error_count: 0 },
        { id: 'run-3', status: 'complete', trigger: 'scheduled', source_name: 'repo', started_at: '2026-11-28T10:00:00Z',
          finished_at: '2026-11-28T10:01:00Z', record_count: 2, quarantined_count: 0, error_count: 0 },
      ]);
    },
  });
  const response = await app.inject('/api/discovery/runs?limit=2&offset=10');
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    items: [
      { id: 'run-1', status: 'running', trigger: 'manual', source_name: 'probe', surface: 'Network traffic',
        started_at: '2026-11-30T10:00:00Z', finished_at: null, record_count: 0, quarantined_count: 0, error_count: 0 },
      { id: 'run-2', status: 'complete', trigger: 'scheduled', source_name: 'repo',
        started_at: '2026-11-29T10:00:00Z', finished_at: '2026-11-29T10:01:00Z', record_count: 4, quarantined_count: 1, error_count: 0 },
    ], has_next: true,
  });
});

test('live pilot routes share the workspace reader and preserve authorization and detail contracts', async t => {
  const id = 'AST-1014';
  const missing = 'AST-9999';
  const asset = {
    id, name: 'TLS gateway', type: 'tls_endpoint', state: 'active', application: 'Gateway',
    environment: 'test', owner: 'Platform', data_class: 'public', first_seen: '2026-12-01T10:00:00Z',
    last_seen: '2026-12-01T10:00:00Z', quantum_status: 'weak', risk_score: 0,
    algorithms: [], links: [], findings: [],
  };
  const env = {
    BFF_LOG_LEVEL: 'silent', BFF_PLATFORM_API_MODE: 'live', BFF_FLAG_NAV_CRYPTOBOM: 'true',
    BFF_FLAG_NAV_DISCOVERY: 'true', BFF_FLAG_NAV_RISK: 'true', BFF_FLAG_NAV_REPORTS: 'true',
  };
  const app = buildBff(loadBffConfig(env));
  const client = new PlatformApiClient({
    origin: 'https://platform.example', workspace: 'default', secretId: 'test-secret', region: 'eu-west-1',
  });
  t.after(() => app.close());
  t.after(() => client.close());
  const readUpstream: PlatformApiClient['getWorkspaceResource'] = async (resource, _signal, query) => {
    switch (resource) {
      case 'assets':
        if (query?.type !== 'key_pair') throw new UpstreamResponseError(404);
        return { total: 1, items: [{ ...asset, type: 'key_pair' }] };
      case 'crypto-assets':
        return { total: 1, items: [{ id: 'CA-1234ABCD', name: 'AES', use_state: 'Active', last_seen: asset.last_seen }] };
      case 'observations':
        if (!query?.surface) {
          assert.equal(query?.asset_id, id);
          return { total: 2, items: ['OB-1001', 'OB-1002'].map(observationId => ({
            id: observationId, asset_id: id, name: 'AES', resource: 'Example repo',
            resource_type: 'repository', last_seen: asset.last_seen,
          })) };
        }
        if (query.surface === 'IAM' || query.surface === 'Infrastructure') {
          return { total: 1, items: [{
            id: 'OB-1003', asset_id: id, resource: 'Example system', use_state: 'Configured / present',
            role: 'signature', name: 'RSA', key_size: 2048, algorithm_quantum: 'vulnerable',
            evidence: { provider: 'Example provider', protocol: 'SAML 2.0', token_lifetime: '1 hour',
              library: 'OpenSSL', version: '3.5', supported: true, protocols: ['TLS 1.3'], internal: 'exclude' },
          }] };
        }
        assert.deepEqual(query, { surface: 'Code', limit: 50, offset: 0 });
        return { total: 1, items: [{
          id: 'OB-1001', asset_id: id, resource: 'Example repo', use_state: 'used', name: 'AES',
          location: 'src/crypto.ts', confidence: 'high', evidence: { internal: 'exclude' },
        }] };
      case `assets/${id}`: return asset;
      case `assets/${missing}`: throw new UpstreamResponseError(404);
      case 'certificates': return { total: 1, items: [{
        id, name: '=Formula', not_after: '2026-12-01T12:00:00+02:00',
        public_key_algorithm: 'RSA', signature_algorithm: null,
      }] };
      case 'risk/assets': return { total: 51, items: [asset] };
      case `risk/assets/${id}`: return { ...asset, factors: [{ label: 'Compensating controls', points: -2 }] };
      default: throw new Error('Unexpected upstream resource');
    }
  };
  const upstream = t.mock.method(client, 'getWorkspaceResource', readUpstream);
  buildFixtureBff(env, Date.now, {
    app, permitsFixture: async cookie => cookie === 'test=session', live: platformReadModels(client),
  });
  const headers = { host: 'localhost:4200', cookie: 'test=session' };
  const get = (url: string) => app.inject({ url, headers });
  assert.equal((await app.inject({ url: '/api/assets', headers: { host: headers.host } })).statusCode, 401);
  for (const tab of ['iam', 'infrastructure']) {
    const url = '/api/discovery/' + tab;
    assert.equal((await app.inject({ url, headers: { host: headers.host } })).statusCode, 401);
  }
  assert.equal(upstream.mock.callCount(), 0);
  const iam = await get('/api/discovery/iam');
  assert.equal(iam.statusCode, 200);
  assert.deepEqual(iam.json().items[0].discovery, {
    Provider: 'Example provider', Protocol: 'SAML 2.0', Signing: 'RSA 2048-bit',
    'Token lifetime': '1 hour', Quantum: 'vulnerable',
  });
  const infrastructure = await get('/api/discovery/infrastructure');
  assert.equal(infrastructure.statusCode, 200);
  assert.deepEqual(infrastructure.json().items[0].discovery, {
    Library: 'OpenSSL 3.5', Support: 'Supported', Protocols: 'TLS 1.3',
  });
  assert.equal(infrastructure.json().items[0].observation_id, 'OB-1003');


  const list = (await get('/api/assets?type=key')).json();
  assert.equal(list.items[0].risk_score, 0);
  assert.equal(list.items[0].quantum, 'weak');
  assert.equal(list.demo, undefined);
  const currentInventory = (await get('/api/assets?q=ast-1014')).json();
  assert.equal(currentInventory.rowKind, 'observation');
  assert.deepEqual(currentInventory.items.map((item: { observation_id: string }) => item.observation_id), ['OB-1001', 'OB-1002']);
  const algorithms = (await get('/api/assets?type=ALGO')).json();
  assert.equal(algorithms.rowKind, 'algorithm');
  assert.equal(algorithms.items[0].id, 'CA-1234ABCD');
  const observations = (await get('/api/discovery/code')).json();
  assert.deepEqual(observations.items[0].discovery, { Location: 'src/crypto.ts', Algorithm: 'AES', Confidence: 'high' });
  assert.equal(observations.items[0].observation_id, 'OB-1001');
  assert.equal(observations.items[0].id, id);

  const assetResponse = await get('/api/assets/' + id.toLowerCase());
  assert.equal(assetResponse.statusCode, 200);
  assert.equal(assetResponse.json().owner, 'Platform');
  assert.equal((await get('/api/assets/' + missing)).statusCode, 404);
  assert.equal((await get('/api/risk')).json().has_more, true);
  assert.deepEqual((await get('/api/risk?asset=' + id)).json().factors, [{ name: 'Compensating controls', value: -2 }]);
  assert.match((await get('/api/reports/certificates')).body, /"'=Formula","2026-12-01T10:00:00.000Z"/);
});
