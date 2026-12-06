import inventory from '../test/fixtures/inventory.json';
import certificateReport from '../test/fixtures/certificate-report.json';
import cbomFixture from '../test/fixtures/cbom.json';
import integrations from '../test/fixtures/integrations.json';
import overview from '../test/fixtures/overview.json';
import runs from '../test/fixtures/runs.json';

const surfaces = [
  { type: 'code', label: 'Code', asset: 'library', name: 'Crypto library' },
  { type: 'network', label: 'Network', asset: 'tls_endpoint', name: 'TLS listener' },
  { type: 'iam', label: 'IAM', asset: 'certificate', name: 'Identity certificate' },
  { type: 'cloud_kms', label: 'Cloud & KMS', asset: 'key', name: 'Managed encryption key' },
  { type: 'infrastructure', label: 'Infrastructure', asset: 'certificate', name: 'Workload certificate' },
] as const;
const applications = ['Payments', 'Claims', 'Identity', 'Analytics', 'Customer Portal', 'Messaging',
  'Treasury', 'Operations', 'Data Exchange', 'Device Management', 'Accounts', 'Provisioning'];
const algorithms = [
  { name: 'RSA', kind: 'classical', size: 2048, vulnerable: true, primitive: 'pke' },
  { name: 'ECDSA', kind: 'classical', size: 256, vulnerable: true, primitive: 'signature' },
  { name: 'AES-256-GCM', kind: 'classical', size: 256, vulnerable: false, primitive: 'ae' },
  { name: 'ML-KEM-768', kind: 'pqc', size: null, vulnerable: false, primitive: 'kem' },
  { name: 'ML-DSA-65', kind: 'pqc', size: null, vulnerable: false, primitive: 'signature' },
] as const;
const day = 86_400_000;

function id(group: number, index: number): string {
  return `cbf10000-1000-4100-a100-${String(group * 1000 + index).padStart(12, '0')}`;
}

export function expandedFixtureData(now: number) {
  const date = (days: number) => new Date(now + days * day).toISOString();
  const added = applications.flatMap((application, applicationIndex) => surfaces.map((surface, surfaceIndex) => {
    const index = applicationIndex * surfaces.length + surfaceIndex;
    const algorithm = algorithms[surface.asset === 'certificate'
      ? (applicationIndex % 3 === 2 ? 4 : applicationIndex % 3)
      : (applicationIndex + surfaceIndex) % algorithms.length];
    const severity = algorithm.vulnerable ? (['critical', 'high', 'medium', 'low'] as const)[index % 4] : null;
    const expiresIn = surface.asset === 'certificate' ? 12 + applicationIndex * 17 + surfaceIndex : null;
    const row = {
      id: id(1, index), name: surfaceIndex === 0 && applicationIndex % 2 === 1 ? `${algorithm.name} · ${application}` : `${application} · ${surface.name}`, canonical_key: `fixture:asset:${index}`,
      type: surfaceIndex === 0 && applicationIndex % 2 === 1 ? 'ALGO' : surface.asset, state: index % 7 === 0 ? 'stale' : 'active', application,
      owner: `${application} Engineering`, environment: index % 3 === 0 ? 'test' : 'staging',
      data_class: index % 4 === 0 ? 'restricted' : 'internal', last_seen: date(-index % 8),
      quantum: algorithm.vulnerable ? 'vulnerable' as const : 'resistant' as const,
      stub: false, open_findings: Number(severity !== null), max_severity: severity, algorithms: [algorithm.name],
    };
    const role = surface.asset === 'certificate' ? 'signature' : 'encryption';
    const detail = {
      ...row, first_seen: date(-45 - index), attributes: expiresIn === null ? {} : { not_after: date(expiresIn) },
      algorithms: [{
        role, raw_name: algorithm.name, algorithm: algorithm.name, kind: algorithm.kind,
        key_size: algorithm.size, source: 'Fixture scanner', evidence: {},
      }],
      links: [],
      findings: severity === null ? [] : [{
        id: id(2, index), role, algorithm_name: algorithm.name, key_size: algorithm.size,
        severity, state: 'open', message: 'Synthetic fixture finding.', policy: 'Fixture policy',
      }],
    };
    return { row, detail, surface, algorithm, severity, expiresIn, score: severity ? 48 + index % 51 : index % 22 };
  }));
  const connectors = surfaces.map(surface => ({
    type: `fixture_${surface.type}_scanner`, display_name: `Fixture ${surface.label} Scanner`, version: '1.0',
    description: `Read-only sample inventory from ${surface.label}.`, surface: surface.label,
  }));
  const sources = connectors.flatMap((connector, index) => ['Primary', 'Secondary'].map((label, slot) => ({
    id: id(3, 2 * index + slot), name: `${connector.surface} · ${label}`, connector_name: connector.display_name,
    connector_type: connector.type, role: 'discovery', cron: slot === 0 ? '0 2 * * *' : null,
    next_run_at: slot === 0 ? date(index + 1) : null, created_at: date(-30 - index),
    enabled: slot === 0 || index % 2 === 0, last_run_at: slot === 0 ? date(-index) : null,
    surface: connector.surface,
  })));
  const extraRuns = Array.from({ length: 20 }, (_, index) => {
    const source = sources[index % sources.length];
    const status = (['completed', 'failed', 'running'] as const)[index % 3];
    return {
      id: id(4, index), source_id: source.id, source_name: source.name, surface: source.surface, status,
      trigger: index % 2 ? 'manual' : 'scheduled', started_at: date(-index / 4),
      finished_at: status === 'running' ? null : date(-index / 4 + 1 / 144),
      record_count: status === 'completed' ? 8 + index * 4 : 0,
      quarantined_count: status === 'failed' ? 1 : 0, error_count: status === 'failed' ? 1 : 0,
    };
  });
  const summarizedSources = sources.map(source => {
    const latest = extraRuns.filter(run => run.source_id === source.id)
      .sort((left, right) => Date.parse(right.started_at) - Date.parse(left.started_at))[0];
    return { ...source, last_run: latest ? {
      id: latest.id, status: latest.status, trigger: latest.trigger, started_at: latest.started_at,
      finished_at: latest.finished_at, record_count: latest.record_count, quarantined_count: latest.quarantined_count,
    } : null };
  });
  const certificates = added.flatMap(asset => asset.expiresIn === null ? [] : [{
    asset_id: asset.row.id, certificate_name: asset.row.name, expires_at: date(asset.expiresIn),
    public_key_algorithm: asset.algorithm.name,
    signature_algorithm: { RSA: 'SHA256withRSA', ECDSA: 'ECDSA-SHA256', 'ML-DSA-65': 'ML-DSA-65' }[asset.algorithm.name as 'RSA' | 'ECDSA' | 'ML-DSA-65'],
    issuer: 'Fixture Intermediate CA', public_key_size: asset.algorithm.size, application: asset.row.application,
    days_left: asset.expiresIn, quantum_status: asset.row.quantum,
  }]);
  const expiring = certificates.filter(certificate => Date.parse(certificate.expires_at) <= now + 90 * day)
    .sort((left, right) => left.expires_at.localeCompare(right.expires_at));
  const applicationDetails = applications.map((name, index) => {
    const records = added.filter(asset => asset.row.application === name);
    const assessed = records.length;
    const vulnerableAssets = records.filter(asset => asset.algorithm.vulnerable).length;
    return {
      id: `fixture-app-${index + 1}`, name, business_unit: ['Commerce', 'Operations', 'Corporate'][index % 3],
      assessed_assets: assessed, vulnerable_assets: vulnerableAssets,
      hndl: records.some(asset => asset.expiresIn !== null && asset.expiresIn <= 365),
      readiness: assessed ? Math.round((assessed - vulnerableAssets) / assessed * 100) : null,
      risk_score: assessed ? Math.round(records.reduce((sum, asset) => sum + asset.score, 0) / assessed) : null,
      severity: records.some(asset => asset.severity === 'critical') ? 'critical' :
        records.some(asset => asset.severity === 'high') ? 'high' : 'medium',
    };
  }).sort((left, right) => (right.risk_score ?? -1) - (left.risk_score ?? -1));
  const assetDetails = added.slice().sort((left, right) => right.score - left.score).slice(0, 5).map(asset => ({
    id: asset.row.id, name: asset.row.name, application: asset.row.application, severity: asset.severity ?? 'low',
    risk_score: asset.score,
    top_use: { name: asset.algorithm.name, key_size: asset.algorithm.size },
  }));
  const vulnerable = 2 + added.filter(asset => asset.algorithm.vulnerable).length;
  const total = added.length + inventory.details.length;
  const historyPoints = [
    { date: new Date(now - 180 * day).toISOString().slice(0, 10), readiness: 48, quantum_vulnerable: Math.round(vulnerable * 1.15), quantum_safe: total - Math.round(vulnerable * 1.15) },
    { date: new Date(now).toISOString().slice(0, 10), readiness: 64, quantum_vulnerable: vulnerable, quantum_safe: total - vulnerable },
  ];
  const correlations = {
    total: 3,
    counts: { needs_review: 1, auto_matched: 1, confirmed: 1, rejected: 0 },
    items: [
      {
        id: id(5, 1), ref: 'COR-1001', kind: 'host', title: 'Payments endpoint matches a CMDB host', application: 'Payments',
        match_type: 'weak', confidence: 58, status: 'needs_review', can_reject: true,
        records: [
          { source: 'fixture_cmdb', asset_id: id(1, 0), label: 'payments-api' },
          { source: 'fixture_network', asset_id: id(1, 1), label: 'payments.example.test:443' },
        ],
        evidence: [
          { type: 'hostname', value: 'payments.example.test', matched: true, detail: 'Host name matches the endpoint record.' },
          { type: 'environment', value: 'production / staging', matched: false, detail: 'Environment values differ.' },
        ],
        conflicts: ['Environment differs between the source records.'], duplicates: [], last_seen: date(-1), decided_at: null,
      },
      {
        id: id(5, 2), ref: 'COR-1002', kind: 'identity', title: 'Repository records share an asset identity', application: 'Identity',
        match_type: 'exact', confidence: 100, status: 'auto_matched', can_reject: false,
        records: [{ source: 'fixture_repository', asset_id: id(1, 2), label: 'identity-service' }],
        evidence: [{ type: 'fingerprint', value: 'sha256:fixture', matched: true, detail: 'Source records share a stable fingerprint.' }],
        conflicts: [], duplicates: [], last_seen: date(-2), decided_at: null,
      },
      {
        id: id(5, 3), ref: 'COR-1003', kind: 'application', title: 'Certificate is associated with Payments', application: 'Payments',
        match_type: 'strong', confidence: 84, status: 'confirmed', can_reject: true,
        records: [{ source: 'fixture_certificate', asset_id: id(1, 3), label: 'payments.example.test certificate' }],
        evidence: [{ type: 'subject', value: 'CN=payments.example.test', matched: true, detail: 'Certificate name matches the application endpoint.' }],
        conflicts: [], duplicates: [], last_seen: date(-3), decided_at: date(-2),
      },
    ],
  };
  const findings = { ...overview.findings_by_severity };
  const assetsByRisk = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const { score } of added) {
    assetsByRisk[score >= 80 ? 'critical' : score >= 62 ? 'high' : score >= 38 ? 'medium' : 'low']++;
  }
  for (const { severity } of added) if (severity) findings[severity]++;

  return {
    assetIds: new Set(added.map(asset => asset.row.id)),
    detail: added.map(asset => asset.detail),
    rows: added.map(asset => asset.row),
    discovery: added.map(asset => ({ ...asset.row, type: asset.surface.type })),
    runs: [...extraRuns, ...runs],
    correlations,
    applicationRisks: applicationDetails,
    overviewDetails: {
      history: { status: 'available', data: historyPoints },
      applications: { status: 'available', data: applicationDetails.slice(0, 6) },
      assets: { status: 'available', data: assetDetails },
      runs: { status: 'available', data: extraRuns.slice().sort((left, right) => Date.parse(right.started_at) - Date.parse(left.started_at)).slice(0, 4).map(run => ({
        id: run.id, source_name: run.source_name, status: run.status, scope: null,
        started_at: run.started_at, resources_succeeded: run.record_count, assets_created: null,
      })) },
    },
    integrations: { connectors: [...integrations.connectors, ...connectors], sources: [...integrations.sources, ...summarizedSources] },
    scores: new Map(added.map(asset => [asset.row.id, {
      score: asset.score,
      factors: asset.severity ? [{ name: 'Fixture algorithm exposure', value: asset.score }] : [],
    }])),
    overview: {
      ...overview, workspace: 'Demo workspace', crypto_assets: total, assessed_assets: total,
      applications: applications.length, critical_applications: applicationDetails.filter(application => (application.risk_score ?? 0) >= 80).length,
      open_findings: Object.values(findings).reduce((sum, count) => sum + count, 0), orphans: 0,
      findings_by_severity: findings,
    },
    demo: {
      pqc_readiness_score: 64,
      assets_by_risk: assetsByRisk,
      quantum_filter_available: true,
      quantum_vulnerable_assets: vulnerable,
      certificates_expiring_within_90_days: expiring.length,
      hndl_exposed_assets: certificates.filter(certificate => Date.parse(certificate.expires_at) <= now + 365 * day).length,
      hndl_expiry_window_days: 365,
      inventory_by_quantum_status: [
        { quantum_status: 'Vulnerable', asset_count: vulnerable },
        { quantum_status: 'Resistant', asset_count: total - vulnerable - 1 },
        { quantum_status: 'Review', asset_count: 1 },
      ],
      algorithms_in_use: algorithms.map(algorithm => ({
        algorithm_name: algorithm.name, quantum_vulnerable: algorithm.vulnerable,
        asset_count: added.filter(asset => asset.algorithm.name === algorithm.name).length +
          inventory.details.filter(asset => asset.algorithms.some(use => use.algorithm === algorithm.name)).length,
      })),
      expiring_certificates: expiring.map(certificate => ({
        asset_id: certificate.asset_id, name: certificate.certificate_name, expires_at: certificate.expires_at,
      })),
    },
    certificates: [...certificateReport, ...certificates],
    cbom: {
      ...cbomFixture,
      components: [...cbomFixture.components, ...algorithms.map(algorithm => ({
        'bom-ref': `fixture:algorithm:${algorithm.name}`,
        type: 'cryptographic-asset', name: algorithm.name,
        cryptoProperties: { assetType: 'algorithm', algorithmProperties: { primitive: algorithm.primitive } },
      }))],
    },
  };
}
