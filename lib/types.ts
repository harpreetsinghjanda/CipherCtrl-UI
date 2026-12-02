export type Severity = 'critical' | 'high' | 'medium' | 'low'
export type QuantumStatus = 'vulnerable' | 'hybrid' | 'resistant' | 'review' | 'weak'
export type Source = 'Code' | 'Network' | 'IAM' | 'Cloud' | 'Infrastructure' | 'PKI'
export type AssetType =
  | 'Certificate'
  | 'Key'
  | 'Algorithm Usage'
  | 'Library'
  | 'Protocol'
  | 'Endpoint'
  | 'Third-party'
export type Environment = 'Production' | 'Staging' | 'Development' | 'DR'
export type Purpose =
  | 'Key establishment'
  | 'Digital signature'
  | 'Encryption'
  | 'Hashing'
  | 'Authentication'
export type DataSensitivity = 'Restricted' | 'Confidential' | 'Internal' | 'Public'

export interface AlgorithmMeta {
  name: string
  family: string
  purpose: Purpose
  quantum: QuantumStatus
  strength: number
  target: string
  note: string
}

export interface Application {
  id: string
  name: string
  businessUnit: string
  criticality: Severity
  dataSensitivity: DataSensitivity
  confidentialityYears: number
  internetFacing: boolean
  businessOwner: string
  technicalOwner: string
  description: string
  migrationComplexity: 'High' | 'Medium' | 'Low'
  compensatingControls: string[]
  dependencies: string[]
}

export interface CryptoAsset {
  id: string
  name: string
  type: AssetType
  appId: string | null
  environment: Environment
  algorithm: string
  keySize: number | null
  purpose: Purpose
  source: Source
  sourceSystem: string
  location: string
  firstDiscovered: string
  lastObserved: string
  certificateIds: string[]
  endpoints: string[]
  repositories: string[]
  infrastructure: string[]
  confidence: number
  evidence: string[]
  internetFacing: boolean
  thirdParty?: string
  keyFingerprint?: string
}

export interface Certificate {
  id: string
  commonName: string
  issuer: string
  subject: string
  serial: string
  fingerprint: string
  publicKeyAlg: string
  keySize: number
  signatureAlg: string
  validFrom: string
  validTo: string
  sans: string[]
  chain: string[]
  appId: string | null
  endpoints: string[]
  source: Source
}

export interface CodeFinding {
  id: string
  repo: string
  provider: 'GitHub' | 'GitLab' | 'Bitbucket' | 'Azure DevOps'
  branch: string
  language: string
  api: string
  algorithm: string
  library: string
  file: string
  line: number
  lastScan: string
  confidence: number
  appId: string | null
  assetId: string
}

export interface NetworkFinding {
  id: string
  host: string
  ip: string
  port: number
  protocol: string
  tlsVersion: string
  cipherSuite: string
  kex: string
  sigAlg: string
  keyAlg: string
  keySize: number
  certId: string | null
  environment: Environment
  appId: string | null
  assetId: string
}

export interface IamFinding {
  id: string
  provider: string
  integration: string
  protocol: 'SAML 2.0' | 'OIDC' | 'Kerberos' | 'LDAPS'
  signingAlg: string
  keySize: number
  certId: string | null
  federation: string
  tokenLifetime: string
  appId: string | null
  assetId: string
}

export interface CloudFinding {
  id: string
  provider: 'AWS' | 'Azure' | 'GCP'
  service: string
  resource: string
  keySpec: string
  region: string
  rotation: string
  hsmBacked: boolean
  appId: string | null
  assetId: string
}

export interface InfraFinding {
  id: string
  host: string
  kind: string
  os: string
  library: string
  version: string
  protocols: string[]
  supported: boolean
  runtimeEvidence: string
  appId: string | null
  assetId: string
}

export type RemediationStatus =
  | 'Open'
  | 'Assigned'
  | 'In Progress'
  | 'Pending Approval'
  | 'Ready for Validation'
  | 'Resolved'
  | 'Accepted Risk'

export interface RemediationItem {
  id: string
  title: string
  appId: string
  assetId: string
  currentAlgorithm: string
  targetApproach: string
  repo: string | null
  filePath: string | null
  line: number | null
  technicalOwner: string
  businessOwner: string
  severity: Severity
  recommendedFix: string
  dependencies: string[]
  dueDate: string
  status: RemediationStatus
  validationEvidence: string[]
  ticket?: { system: 'Jira' | 'ServiceNow' | 'GitHub Issues'; key: string }
}

export type MigrationTrack =
  | 'Key establishment'
  | 'Digital signatures'
  | 'Certificates & PKI'
  | 'TLS & network protocols'
  | 'Cryptographic libraries'
  | 'Data-at-rest encryption'

export interface MigrationProject {
  id: string
  name: string
  programme: string
  appId: string
  track: MigrationTrack
  current: string
  target: string
  phase: number
  owner: string
  targetDate: string
  approval: 'Draft' | 'Pending' | 'Approved' | 'Rejected'
  progress: number
  effortWeeks: number
  libraryCompatibility: 'Compatible' | 'Upgrade required' | 'Not supported'
  infraReadiness: number
}

export interface Connector {
  id: string
  name: string
  category: string
  description: string
  status: 'Connected' | 'Not connected' | 'Error' | 'Syncing'
  lastSync: string | null
  assets: number
  initials: string
}

export interface ScanRun {
  id: string
  connectorId: string
  source: Source
  scope: string
  startedAt: string
  duration: string
  status: 'Completed' | 'Failed' | 'Running' | 'Partial'
  findings: number
  newAssets: number
  progress: number
  error?: string
}

export interface CorrelationRecord {
  id: string
  title: string
  appId: string | null
  matchType: 'exact' | 'strong' | 'weak'
  confidence: number
  status: 'Auto-matched' | 'Needs review' | 'Confirmed' | 'Rejected'
  records: { source: Source; assetId: string; label: string }[]
  evidence: { type: string; value: string; matched: boolean; detail: string }[]
  conflicts: string[]
  duplicates: string[]
}

export interface AppNotification {
  id: string
  title: string
  body: string
  time: string
  severity: Severity | 'info'
  read: boolean
  href: string
}
