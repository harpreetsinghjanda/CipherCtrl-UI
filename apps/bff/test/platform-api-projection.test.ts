import assert from 'node:assert/strict';
import { test } from 'node:test';
import fastify from 'fastify';
import { registerDiscoveryRuns, projectPlatformRunRows } from '../src/discovery-runs';
import { registerOverview } from '../src/overview';

test('Overview maps API aggregate names and shapes into the current UI fields', async t => {
  const app = fastify();
  t.after(() => app.close());
  registerOverview(app, {
    authorize: async () => 'permit',
    read: async () => ({
      workspace: 'api-workspace', crypto_assets: 8, findings_by_severity: { high: 2, low: 0 },
      quantum_vulnerable_assets: 3, certificates_expiring_within_90_days: 1, pqc_readiness_score: 67,
      hndl_exposed_assets: 2, inventory_by_quantum_status: { vulnerable: 3, resistant: 5 },
      algorithms_in_use: [
        { name: 'RSA-2048', assets: 4, quantum_status: 'vulnerable' },
        { name: 'ML-KEM-768', assets: 2, quantum_status: 'resistant' },
      ],
      expiring_certificates: [{ asset_id: 'AST-1002', name: 'payments.example', not_after: '2026-12-20T00:00:00Z' }],
    }),
  });
  const response = await app.inject('/api/overview');
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    crypto_assets: 8, findings_by_severity: { high: 2, low: 0 }, quantum_vulnerable_assets: 3,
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
