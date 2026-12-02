import {
  APPLICATIONS,
  ASSETS,
  CERTIFICATES,
  CLOUD_FINDINGS,
  CODE_FINDINGS,
  IAM_FINDINGS,
  NETWORK_FINDINGS,
  appById,
  daysAgo,
  daysAhead,
} from './data'
import { algo } from './algorithms'
import { assetRisk } from './risk'
import type {
  AppNotification,
  Connector,
  CorrelationRecord,
  MigrationProject,
  RemediationItem,
  RemediationStatus,
  ScanRun,
} from './types'

const firstAsset = (appId: string | null, pred: (a: (typeof ASSETS)[number]) => boolean) =>
  ASSETS.find((a) => a.appId === appId && pred(a))

function buildCorrelations(): CorrelationRecord[] {
  const out: CorrelationRecord[] = []
  const pay = 'APP-PAY'
  const payCode = firstAsset(pay, (a) => a.source === 'Code' && a.algorithm === 'RSA-2048' && a.environment === 'Production')!
  const payPki = firstAsset(pay, (a) => a.source === 'PKI')!
  const payNet = firstAsset(pay, (a) => a.type === 'Protocol')!
  const payIam = firstAsset(pay, (a) => a.source === 'IAM')!
  const payKms = firstAsset(pay, (a) => a.source === 'Cloud' && a.type === 'Key' && a.algorithm === 'RSA-2048')!
  const payCert = CERTIFICATES.find((c) => c.id === payPki.certificateIds[0])!

  out.push({
    id: 'COR-1001',
    title: 'pay.northwind-fg.com TLS certificate',
    appId: pay,
    matchType: 'exact',
    confidence: 99,
    status: 'Auto-matched',
    records: [
      { source: 'PKI', assetId: payPki.id, label: `Venafi inventory - ${payCert.id}` },
      { source: 'Network', assetId: payNet.id, label: 'TLS scan pay.northwind-fg.com:443' },
    ],
    evidence: [
      { type: 'Certificate fingerprint', value: payCert.fingerprint.slice(0, 23) + '...', matched: true, detail: 'Identical SHA-256 fingerprint in PKI inventory and live ServerHello' },
      { type: 'Certificate SAN', value: payCert.sans.join(', '), matched: true, detail: 'SAN matches resolved hostname' },
      { type: 'Serial & issuer', value: `${payCert.serial.slice(0, 10)}... / DigiCert`, matched: true, detail: 'Serial number and issuer DN identical' },
    ],
    conflicts: [],
    duplicates: [],
  })
  out.push({
    id: 'COR-1002',
    title: 'Payments token-signing RSA-2048 key',
    appId: pay,
    matchType: 'strong',
    confidence: 86,
    status: 'Needs review',
    records: [
      { source: 'Code', assetId: payCode.id, label: 'TokenSigner.java KeyPairGenerator RSA' },
      { source: 'Cloud', assetId: payKms.id, label: 'AWS KMS key payments-primary (RSA_2048)' },
    ],
    evidence: [
      { type: 'Application identifier', value: 'APP-PAY', matched: true, detail: 'Repository topic and KMS tag both reference APP-PAY' },
      { type: 'Key identifier', value: 'alias/payments-token-signing', matched: true, detail: 'KMS alias referenced in application.yaml' },
      { type: 'Public-key fingerprint', value: 'Not available from code', matched: false, detail: 'Code generates keys at runtime; fingerprint cannot be compared statically' },
    ],
    conflicts: ['Code generates keys locally while config references KMS - confirm which path is active in production'],
    duplicates: [],
  })
  out.push({
    id: 'COR-1003',
    title: 'Payments SAML signing certificate',
    appId: pay,
    matchType: 'weak',
    confidence: 54,
    status: 'Needs review',
    records: [
      { source: 'IAM', assetId: payIam.id, label: 'Entra ID enterprise app - Payments Gateway' },
      { source: 'Network', assetId: payNet.id, label: 'TLS scan pay.northwind-fg.com:443' },
    ],
    evidence: [
      { type: 'Hostname / DNS', value: 'pay.northwind-fg.com', matched: true, detail: 'SAML ACS URL uses the same hostname as TLS endpoint' },
      { type: 'Certificate fingerprint', value: 'Different', matched: false, detail: 'SAML signing cert and TLS cert are distinct keys' },
    ],
    conflicts: ['Shared hostname does not prove cryptographic asset identity - these are separate keys'],
    duplicates: [],
  })

  const others: [string, string][] = [
    ['APP-CIP', 'login.northwind-fg.com'],
    ['APP-TSE', 'settle.northwind-fg.com'],
    ['APP-CBL', 'ledger.int.northwind-fg.com'],
    ['APP-MBA', 'api.mobile.northwind-fg.com'],
    ['APP-DLA', 'lake.int.northwind-fg.com'],
  ]
  others.forEach(([appId, host], i) => {
    const pki = firstAsset(appId, (a) => a.source === 'PKI')!
    const net = firstAsset(appId, (a) => a.type === 'Protocol')!
    const cert = CERTIFICATES.find((c) => c.id === pki.certificateIds[0])!
    out.push({
      id: `COR-${1004 + i}`,
      title: `${host} TLS certificate`,
      appId,
      matchType: 'exact',
      confidence: 98 - i,
      status: i % 2 === 0 ? 'Confirmed' : 'Auto-matched',
      records: [
        { source: 'PKI', assetId: pki.id, label: `PKI inventory - ${cert.id}` },
        { source: 'Network', assetId: net.id, label: `TLS scan ${host}:443` },
      ],
      evidence: [
        { type: 'Certificate fingerprint', value: cert.fingerprint.slice(0, 23) + '...', matched: true, detail: 'Identical fingerprint' },
        { type: 'IP address & port', value: `${NETWORK_FINDINGS.find((n) => n.host === host)?.ip}:443`, matched: true, detail: 'CMDB load balancer record matches' },
      ],
      conflicts: [],
      duplicates: [],
    })
  })

  const dla = firstAsset('APP-DLA', (a) => a.source === 'Code' && a.algorithm === 'RSA-3072')!
  const dlaKms = firstAsset('APP-DLA', (a) => a.source === 'Cloud' && a.algorithm === 'RSA-3072')!
  out.push({
    id: 'COR-1009',
    title: 'Data lake export key-wrapping key',
    appId: 'APP-DLA',
    matchType: 'exact',
    confidence: 97,
    status: 'Auto-matched',
    records: [
      { source: 'Code', assetId: dla.id, label: 'wrap_keys.py kms.encrypt RSAES_OAEP_SHA_256' },
      { source: 'Cloud', assetId: dlaKms.id, label: 'AWS KMS key datalake-primary (RSA_3072)' },
    ],
    evidence: [
      { type: 'Cloud resource identifier', value: dlaKms.location.slice(0, 38) + '...', matched: true, detail: 'Key ARN hard-coded in pipeline config matches KMS inventory' },
      { type: 'Repository metadata', value: 'data/lakehouse-platform', matched: true, detail: 'IaC module provisions this KMS key' },
    ],
    conflicts: [],
    duplicates: [],
  })

  const unmappedNet = ASSETS.find((a) => !a.appId && a.name.startsWith('legacy-reports'))!
  out.push({
    id: 'COR-1010',
    title: 'legacy-reports.northwind-fg.com',
    appId: null,
    matchType: 'weak',
    confidence: 38,
    status: 'Needs review',
    records: [{ source: 'Network', assetId: unmappedNet.id, label: 'TLS scan legacy-reports.northwind-fg.com:443' }],
    evidence: [
      { type: 'Hostname / DNS', value: 'legacy-reports.*', matched: false, detail: 'Name resembles Data Lake reporting but no CMDB link' },
      { type: 'IP address & port', value: '10.21.4.17:443', matched: false, detail: 'Subnet owned by decommissioned BI cluster' },
    ],
    conflicts: ['Possible duplicate of Data Lake reporting endpoint - ownership unconfirmed'],
    duplicates: ['APP-DLA reporting endpoint'],
  })

  const dupCode = ASSETS.find((a) => a.appId === 'APP-PAY' && a.environment === 'Staging' && a.algorithm === 'RSA-2048')
  if (dupCode)
    out.push({
      id: 'COR-1011',
      title: 'Duplicate TokenSigner finding (staging branch)',
      appId: 'APP-PAY',
      matchType: 'strong',
      confidence: 81,
      status: 'Needs review',
      records: [
        { source: 'Code', assetId: payCode.id, label: 'main - TokenSigner.java' },
        { source: 'Code', assetId: dupCode.id, label: 'release/2026.11 - TokenSigner.java' },
      ],
      evidence: [
        { type: 'Repository metadata', value: 'northwind/payments-gateway', matched: true, detail: 'Same repository, different branch' },
        { type: 'File path', value: 'TokenSigner.java', matched: true, detail: 'Identical file path and API call' },
      ],
      conflicts: ['Environment differs (Production vs Staging)'],
      duplicates: [payCode.id],
    })
  return out
}

export const CORRELATIONS = buildCorrelations()

const STATUSES: RemediationStatus[] = ['Open', 'Assigned', 'In Progress', 'Pending Approval', 'Ready for Validation', 'Resolved', 'Accepted Risk']

function buildRemediation(): RemediationItem[] {
  const candidates = ASSETS.filter((a) => a.appId && a.environment === 'Production')
    .map((a) => ({ a, r: assetRisk(a) }))
    .filter(({ r }) => r.quantum === 'vulnerable' || r.quantum === 'weak' || r.quantum === 'review')
    .sort((x, y) => y.r.score - x.r.score)
  const seen = new Set<string>()
  const picked = candidates.filter(({ a }) => {
    const key = `${a.appId}-${a.algorithm}-${a.type}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, 18)
  const systems = ['Jira', 'ServiceNow', 'GitHub Issues'] as const
  return picked.map(({ a, r }, i) => {
    const app = appById(a.appId)!
    const code = CODE_FINDINGS.find((c) => c.assetId === a.id)
    const status = STATUSES[i % STATUSES.length]
    const meta = algo(a.algorithm)
    return {
      id: `REM-${2401 + i}`,
      title: `${meta.purpose === 'Key establishment' ? 'Replace key exchange' : meta.purpose === 'Digital signature' ? 'Migrate signatures' : a.type === 'Library' ? 'Upgrade library' : 'Replace algorithm'}: ${a.algorithm} in ${app.name}`,
      appId: app.id,
      assetId: a.id,
      currentAlgorithm: a.algorithm,
      targetApproach: meta.target,
      repo: code?.repo ?? a.repositories[0] ?? null,
      filePath: code?.file ?? null,
      line: code?.line ?? null,
      technicalOwner: app.technicalOwner,
      businessOwner: app.businessOwner,
      severity: r.severity,
      recommendedFix: r.recommendation,
      dependencies: app.dependencies.map((d) => appById(d)?.name ?? d),
      dueDate: daysAhead([14, 30, 45, 60, 90, 21, 120][i % 7] - (status === 'Resolved' ? 60 : 0)),
      status,
      validationEvidence:
        status === 'Resolved'
          ? ['Re-scan on ' + daysAgo(3).slice(0, 10) + ' confirms target algorithm', 'Interop tests passed (42/42)']
          : status === 'Ready for Validation'
            ? ['Change deployed to staging; awaiting production re-scan']
            : [],
      ticket: i % 3 !== 2 || status !== 'Open' ? { system: systems[i % 3], key: systems[i % 3] === 'Jira' ? `PQC-${310 + i}` : systems[i % 3] === 'ServiceNow' ? `CHG00${48120 + i}` : `#${880 + i}` } : undefined,
    }
  })
}

export const REMEDIATION: RemediationItem[] = buildRemediation()

export const MIGRATION_PROJECTS: MigrationProject[] = [
  { id: 'MIG-101', name: 'Payments TLS hybrid key exchange', programme: 'PQC Wave 1 - Crown Jewels', appId: 'APP-PAY', track: 'Key establishment', current: 'ECDH P-256 (TLS 1.2)', target: 'X25519MLKEM768 (TLS 1.3 hybrid)', phase: 3, owner: 'Marcus Chen', targetDate: daysAhead(120), approval: 'Approved', progress: 46, effortWeeks: 14, libraryCompatibility: 'Upgrade required', infraReadiness: 62 },
  { id: 'MIG-102', name: 'Payments token signing to ML-DSA', programme: 'PQC Wave 1 - Crown Jewels', appId: 'APP-PAY', track: 'Digital signatures', current: 'RSA-2048 (RS256)', target: 'ML-DSA-65 (hybrid composite during transition)', phase: 2, owner: 'Marcus Chen', targetDate: daysAhead(240), approval: 'Pending', progress: 18, effortWeeks: 22, libraryCompatibility: 'Upgrade required', infraReadiness: 40 },
  { id: 'MIG-103', name: 'Core ledger RSA key transport removal', programme: 'PQC Wave 1 - Crown Jewels', appId: 'APP-CBL', track: 'TLS & network protocols', current: 'TLS_RSA key transport', target: 'TLS 1.3 + X25519MLKEM768', phase: 2, owner: 'Aisha Bello', targetDate: daysAhead(300), approval: 'Approved', progress: 22, effortWeeks: 30, libraryCompatibility: 'Not supported', infraReadiness: 25 },
  { id: 'MIG-104', name: 'Mobile API hybrid PQC rollout', programme: 'PQC Wave 1 - Crown Jewels', appId: 'APP-MBA', track: 'Key establishment', current: 'X25519', target: 'X25519MLKEM768', phase: 5, owner: 'Ravi Shankar', targetDate: daysAhead(30), approval: 'Approved', progress: 88, effortWeeks: 8, libraryCompatibility: 'Compatible', infraReadiness: 95 },
  { id: 'MIG-105', name: 'Internal PKI crypto-agile profiles', programme: 'PQC Wave 2 - Platforms', appId: 'APP-TSE', track: 'Certificates & PKI', current: 'RSA-2048 certificates (397d)', target: 'ML-DSA-65 / composite certs when CA supports', phase: 1, owner: 'Mei Lin', targetDate: daysAhead(420), approval: 'Draft', progress: 8, effortWeeks: 26, libraryCompatibility: 'Upgrade required', infraReadiness: 30 },
  { id: 'MIG-106', name: 'OpenSSL 1.1.1 / 1.0.2 retirement', programme: 'PQC Wave 2 - Platforms', appId: 'APP-DLA', track: 'Cryptographic libraries', current: 'OpenSSL 1.1.1w / 1.0.2u', target: 'OpenSSL 3.5 LTS (ML-KEM, ML-DSA, SLH-DSA)', phase: 3, owner: 'Oliver Grant', targetDate: daysAhead(150), approval: 'Approved', progress: 54, effortWeeks: 12, libraryCompatibility: 'Compatible', infraReadiness: 70 },
  { id: 'MIG-107', name: 'Ledger archive re-encryption', programme: 'PQC Wave 2 - Platforms', appId: 'APP-CBL', track: 'Data-at-rest encryption', current: 'AES-128-CBC / 3DES batch files', target: 'AES-256-GCM with ML-KEM-1024 key wrapping', phase: 1, owner: 'Aisha Bello', targetDate: daysAhead(360), approval: 'Pending', progress: 5, effortWeeks: 18, libraryCompatibility: 'Upgrade required', infraReadiness: 35 },
]

export const PHASES = ['Discover & assess', 'Prioritize applications', 'Validate compatibility', 'Pilot migration', 'Enterprise rollout', 'Validate & monitor']

const C = (id: string, name: string, category: string, description: string, status: Connector['status'], lastSyncDays: number | null, assets: number, initials: string): Connector => ({
  id,
  name,
  category,
  description,
  status,
  lastSync: lastSyncDays === null ? null : daysAgo(lastSyncDays),
  assets,
  initials,
})

const count = (pred: (a: (typeof ASSETS)[number]) => boolean) => ASSETS.filter(pred).length

export const CONNECTORS: Connector[] = [
  C('github', 'GitHub Enterprise', 'Code repositories', 'Scan repositories, branches and dependency manifests for cryptographic API usage.', 'Connected', 0.1, count((a) => a.sourceSystem === 'GitHub'), 'GH'),
  C('gitlab', 'GitLab', 'Code repositories', 'Self-managed or SaaS GitLab groups and projects.', 'Connected', 0.3, count((a) => a.sourceSystem === 'GitLab'), 'GL'),
  C('bitbucket', 'Bitbucket Data Center', 'Code repositories', 'Bitbucket projects and repositories.', 'Connected', 1, count((a) => a.sourceSystem === 'Bitbucket'), 'BB'),
  C('azdo', 'Azure DevOps', 'Code repositories', 'Azure Repos across organisations and projects.', 'Error', 2, count((a) => a.sourceSystem === 'Azure DevOps'), 'AZ'),
  C('aws', 'Amazon Web Services', 'Cloud platforms', 'KMS, CloudHSM, ACM, ELB, API Gateway and S3 encryption across accounts.', 'Connected', 0.2, count((a) => a.source === 'Cloud' && a.sourceSystem.includes('AWS')), 'AWS'),
  C('azure', 'Microsoft Azure', 'Cloud platforms', 'Key Vault, Managed HSM, App Gateway and Storage encryption.', 'Connected', 0.4, count((a) => a.source === 'Cloud' && a.sourceSystem.includes('Azure')), 'AZ'),
  C('gcp', 'Google Cloud Platform', 'Cloud platforms', 'Cloud KMS, Cloud HSM, Certificate Manager and Load Balancing.', 'Syncing', 0.05, count((a) => a.source === 'Cloud' && (a.sourceSystem.includes('Cloud') && !a.sourceSystem.includes('AWS'))), 'GCP'),
  C('entra', 'Microsoft Entra ID', 'IAM platforms', 'Enterprise apps, SAML/OIDC token-signing certificates and federation metadata.', 'Connected', 0.5, count((a) => a.source === 'IAM'), 'EN'),
  C('ad', 'Active Directory', 'IAM platforms', 'Kerberos, LDAPS and AD CS certificate templates.', 'Connected', 1, 4, 'AD'),
  C('okta', 'Okta', 'IAM platforms', 'Okta apps, authorization servers and signing keys.', 'Connected', 0.6, 3, 'OK'),
  C('ping', 'Ping Identity', 'IAM platforms', 'PingFederate connections and signing certificates.', 'Connected', 3, 2, 'PI'),
  C('keycloak', 'Keycloak', 'IAM platforms', 'Realms, clients and realm signing keys.', 'Not connected', null, 0, 'KC'),
  C('tls-scanner', 'CipherCtrl Network Sensor', 'Network discovery', 'Active TLS/SSH handshake scanning across IP ranges and ports.', 'Connected', 0.1, count((a) => a.source === 'Network'), 'NS'),
  C('zeek', 'Zeek / Corelight', 'Network discovery', 'Passive TLS metadata from network taps.', 'Not connected', null, 0, 'ZK'),
  C('venafi', 'Venafi TLS Protect', 'PKI and certificate management', 'Machine identity and certificate inventory.', 'Connected', 0.3, count((a) => a.source === 'PKI'), 'VE'),
  C('digicert', 'DigiCert CertCentral', 'PKI and certificate management', 'Public certificate orders and inventory.', 'Connected', 1, 14, 'DC'),
  C('adcs', 'Microsoft AD CS', 'PKI and certificate management', 'Internal enterprise CA templates and issued certificates.', 'Not connected', null, 0, 'CS'),
  C('thales', 'Thales Luna HSM', 'KMS and HSM', 'Partition and key object metadata via PKCS#11.', 'Connected', 2, 6, 'TL'),
  C('vault', 'HashiCorp Vault', 'KMS and HSM', 'Transit engine keys and PKI secrets engine.', 'Not connected', null, 0, 'HV'),
  C('jira', 'Jira Software', 'ITSM', 'Create and sync remediation tickets.', 'Connected', 0.2, 0, 'JI'),
  C('servicenow', 'ServiceNow', 'ITSM', 'Change requests, CMDB application mapping.', 'Connected', 0.5, 0, 'SN'),
  C('gh-issues', 'GitHub Issues', 'ITSM', 'Developer-native remediation issues.', 'Connected', 0.2, 0, 'GI'),
  C('jenkins', 'Jenkins', 'DevOps and CI/CD', 'Pipeline gate for cryptographic policy violations.', 'Not connected', null, 0, 'JE'),
  C('gh-actions', 'GitHub Actions', 'DevOps and CI/CD', 'PR checks for quantum-vulnerable algorithm introduction.', 'Connected', 0.1, 0, 'GA'),
  C('k8s', 'Kubernetes Agent', 'DevOps and CI/CD', 'DaemonSet collecting runtime crypto library evidence.', 'Connected', 0.1, count((a) => a.source === 'Infrastructure'), 'K8'),
]

export const CONNECTOR_CATEGORIES = Array.from(new Set(CONNECTORS.map((c) => c.category)))

export const SCAN_HISTORY: ScanRun[] = [
  { id: 'SCN-7712', connectorId: 'github', source: 'Code', scope: 'northwind/* (412 repos)', startedAt: daysAgo(0.1), duration: '18m 42s', status: 'Completed', findings: CODE_FINDINGS.length, newAssets: 3, progress: 100 },
  { id: 'SCN-7711', connectorId: 'tls-scanner', source: 'Network', scope: '10.0.0.0/8, public ASN 64512', startedAt: daysAgo(0.2), duration: '41m 05s', status: 'Completed', findings: NETWORK_FINDINGS.length, newAssets: 1, progress: 100 },
  { id: 'SCN-7710', connectorId: 'azdo', source: 'Code', scope: 'core/* (88 repos)', startedAt: daysAgo(2), duration: '2m 11s', status: 'Failed', findings: 0, newAssets: 0, progress: 12, error: 'HTTP 401: Personal access token expired on 2026-11-18' },
  { id: 'SCN-7709', connectorId: 'entra', source: 'IAM', scope: 'Tenant northwindfg.onmicrosoft.com', startedAt: daysAgo(0.5), duration: '4m 30s', status: 'Completed', findings: IAM_FINDINGS.length, newAssets: 0, progress: 100 },
  { id: 'SCN-7708', connectorId: 'aws', source: 'Cloud', scope: '37 accounts, 6 regions', startedAt: daysAgo(0.2), duration: '12m 08s', status: 'Partial', findings: CLOUD_FINDINGS.length, newAssets: 2, progress: 100, error: '2 accounts denied kms:ListKeys (SCP restriction)' },
  { id: 'SCN-7707', connectorId: 'k8s', source: 'Infrastructure', scope: '14 clusters', startedAt: daysAgo(0.1), duration: '6m 51s', status: 'Completed', findings: 11, newAssets: 0, progress: 100 },
  { id: 'SCN-7706', connectorId: 'venafi', source: 'PKI', scope: 'All policy folders', startedAt: daysAgo(0.3), duration: '1m 47s', status: 'Completed', findings: CERTIFICATES.length, newAssets: 1, progress: 100 },
]

export const USERS = [
  { id: 'U1', name: 'Alex Morgan', email: 'alex.morgan@northwind-fg.com', role: 'Platform Admin', team: 'Cryptography CoE', status: 'Active', lastActive: daysAgo(0) },
  { id: 'U2', name: 'Priya Raman', email: 'priya.raman@northwind-fg.com', role: 'Business Owner', team: 'Retail Payments', status: 'Active', lastActive: daysAgo(1) },
  { id: 'U3', name: 'Marcus Chen', email: 'marcus.chen@northwind-fg.com', role: 'Application Owner', team: 'Retail Payments', status: 'Active', lastActive: daysAgo(0) },
  { id: 'U4', name: 'Aisha Bello', email: 'aisha.bello@northwind-fg.com', role: 'Application Owner', team: 'Core Banking', status: 'Active', lastActive: daysAgo(2) },
  { id: 'U5', name: 'Sam Okafor', email: 'sam.okafor@northwind-fg.com', role: 'Security Engineer', team: 'Digital Channels', status: 'Active', lastActive: daysAgo(0) },
  { id: 'U6', name: 'Mei Lin', email: 'mei.lin@northwind-fg.com', role: 'Application Owner', team: 'Capital Markets', status: 'Active', lastActive: daysAgo(4) },
  { id: 'U7', name: 'Dana Whitaker', email: 'dana.whitaker@northwind-fg.com', role: 'CISO (Read-only)', team: 'Office of the CISO', status: 'Active', lastActive: daysAgo(6) },
  { id: 'U8', name: 'Ravi Shankar', email: 'ravi.shankar@northwind-fg.com', role: 'Application Owner', team: 'Digital Channels', status: 'Active', lastActive: daysAgo(1) },
  { id: 'U9', name: 'Kofi Mensah', email: 'kofi.mensah@northwind-fg.com', role: 'Auditor', team: 'Internal Audit', status: 'Invited', lastActive: null },
  { id: 'U10', name: 'Oliver Grant', email: 'oliver.grant@northwind-fg.com', role: 'Application Owner', team: 'Data & AI', status: 'Active', lastActive: daysAgo(3) },
]

export const TEAMS = [
  { id: 'T1', name: 'Cryptography CoE', members: 6, apps: APPLICATIONS.length, lead: 'Alex Morgan' },
  { id: 'T2', name: 'Retail Payments', members: 14, apps: 1, lead: 'Priya Raman' },
  { id: 'T3', name: 'Digital Channels', members: 22, apps: 2, lead: 'Elena Novak' },
  { id: 'T4', name: 'Core Banking', members: 18, apps: 1, lead: 'David Whitfield' },
  { id: 'T5', name: 'Capital Markets', members: 9, apps: 1, lead: 'Jonathan Price' },
  { id: 'T6', name: 'Data & AI', members: 11, apps: 2, lead: 'Grace Kim' },
]

export const ROLES = [
  { role: 'Platform Admin', perms: ['All modules', 'Manage connectors', 'Manage users', 'Policies', 'API keys'] },
  { role: 'Security Engineer', perms: ['All inventory', 'Run discovery', 'Correlation review', 'Create remediation'] },
  { role: 'Application Owner', perms: ['Owned apps inventory', 'Remediation updates', 'Migration projects'] },
  { role: 'Business Owner', perms: ['Owned apps (read)', 'Approve migrations', 'Accept risk'] },
  { role: 'CISO (Read-only)', perms: ['Dashboards', 'Reports', 'All inventory (read)'] },
  { role: 'Auditor', perms: ['Reports', 'Audit logs', 'Evidence export'] },
]

export const AUDIT_LOG = [
  { id: 'AL-9921', time: daysAgo(0.02), actor: 'Alex Morgan', action: 'Started discovery scan', target: 'SCN-7712 GitHub Enterprise', ip: '10.8.1.22' },
  { id: 'AL-9920', time: daysAgo(0.1), actor: 'Sam Okafor', action: 'Confirmed correlation', target: 'COR-1004', ip: '10.8.3.14' },
  { id: 'AL-9919', time: daysAgo(0.3), actor: 'Marcus Chen', action: 'Updated remediation status', target: 'REM-2403 -> In Progress', ip: '10.9.0.41' },
  { id: 'AL-9918', time: daysAgo(0.8), actor: 'Priya Raman', action: 'Approved migration project', target: 'MIG-101', ip: '10.9.0.12' },
  { id: 'AL-9917', time: daysAgo(1.2), actor: 'system', action: 'Policy violation detected', target: 'SHA-1 in northwind/payments-gateway', ip: '-' },
  { id: 'AL-9916', time: daysAgo(1.6), actor: 'Alex Morgan', action: 'Rotated API key', target: 'ci-pipeline-gate', ip: '10.8.1.22' },
  { id: 'AL-9915', time: daysAgo(2), actor: 'system', action: 'Connector error', target: 'Azure DevOps - token expired', ip: '-' },
  { id: 'AL-9914', time: daysAgo(2.4), actor: 'Dana Whitaker', action: 'Exported report', target: 'Executive PQC readiness (PDF)', ip: '10.8.7.3' },
  { id: 'AL-9913', time: daysAgo(3), actor: 'Aisha Bello', action: 'Accepted risk', target: 'REM-2407 (12 months)', ip: '10.9.2.8' },
  { id: 'AL-9912', time: daysAgo(4), actor: 'Alex Morgan', action: 'Updated algorithm policy', target: 'RSA < 3072 -> prohibited for new builds', ip: '10.8.1.22' },
]

export const NOTIFICATIONS: AppNotification[] = [
  { id: 'N1', title: 'Certificate expiring in 18 days', body: 'sftp.partners.northwind-fg.com (RSA-2048) - Partner B2B Exchange', time: daysAgo(0.05), severity: 'critical', read: false, href: '/cryptobom?tab=certificates' },
  { id: 'N2', title: 'Azure DevOps connector failing', body: 'Personal access token expired. 88 repositories not scanned.', time: daysAgo(0.3), severity: 'high', read: false, href: '/integrations' },
  { id: 'N3', title: '3 new quantum-vulnerable assets', body: 'GitHub scan SCN-7712 found new RSA-2048 usage.', time: daysAgo(0.1), severity: 'high', read: false, href: '/discovery' },
  { id: 'N4', title: 'Correlation needs review', body: 'COR-1002 Payments token-signing key - conflicting metadata.', time: daysAgo(0.6), severity: 'medium', read: false, href: '/discovery?tab=correlation' },
  { id: 'N5', title: 'Migration MIG-101 approved', body: 'Payments TLS hybrid key exchange approved by Priya Raman.', time: daysAgo(0.8), severity: 'info', read: true, href: '/migration' },
  { id: 'N6', title: 'Remediation validated', body: 'REM-2406 resolved after re-scan confirmed AES-256-GCM.', time: daysAgo(2), severity: 'low', read: true, href: '/remediation' },
]

export const TRENDS = [
  { month: 'Dec', vulnerable: 64, resistant: 6, readiness: 14 },
  { month: 'Jan', vulnerable: 71, resistant: 7, readiness: 16 },
  { month: 'Feb', vulnerable: 82, resistant: 9, readiness: 18 },
  { month: 'Mar', vulnerable: 94, resistant: 11, readiness: 21 },
  { month: 'Apr', vulnerable: 108, resistant: 13, readiness: 24 },
  { month: 'May', vulnerable: 117, resistant: 15, readiness: 27 },
  { month: 'Jun', vulnerable: 121, resistant: 17, readiness: 29 },
  { month: 'Jul', vulnerable: 119, resistant: 19, readiness: 31 },
  { month: 'Aug', vulnerable: 116, resistant: 20, readiness: 33 },
  { month: 'Sep', vulnerable: 112, resistant: 22, readiness: 36 },
  { month: 'Oct', vulnerable: 108, resistant: 24, readiness: 38 },
  { month: 'Nov', vulnerable: 105, resistant: 25, readiness: 40 },
]
