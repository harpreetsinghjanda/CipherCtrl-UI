import type {
  Application,
  Certificate,
  CloudFinding,
  CodeFinding,
  CryptoAsset,
  Environment,
  IamFinding,
  InfraFinding,
  NetworkFinding,
} from './types'
import { algo } from './algorithms'

export const ORG = { name: 'Northwind Financial Group', domain: 'northwind-fg.com' }
export const NOW = new Date('2026-11-20T09:00:00Z')

export function daysAgo(n: number) {
  return new Date(NOW.getTime() - n * 86400000).toISOString()
}
export function daysAhead(n: number) {
  return new Date(NOW.getTime() + n * 86400000).toISOString()
}

function rng(seed: number) {
  let t = seed
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), t | 1)
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}
const rand = rng(42)
const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)]
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1))
const hex = (len: number) =>
  Array.from({ length: len }, () => '0123456789ABCDEF'[int(0, 15)]).join('')
const fingerprint = () =>
  Array.from({ length: 16 }, () => hex(2)).join(':')

export const APPLICATIONS: Application[] = [
  {
    id: 'APP-PAY',
    name: 'Payments Gateway',
    businessUnit: 'Retail Payments',
    criticality: 'critical',
    dataSensitivity: 'Restricted',
    confidentialityYears: 10,
    internetFacing: true,
    businessOwner: 'Priya Raman',
    technicalOwner: 'Marcus Chen',
    description: 'Card and real-time payment authorisation for retail and SME customers.',
    migrationComplexity: 'High',
    compensatingControls: ['WAF', 'HSM-backed signing'],
    dependencies: ['APP-CIP', 'APP-CBL', 'APP-FRD'],
  },
  {
    id: 'APP-CIP',
    name: 'Customer Identity Portal',
    businessUnit: 'Digital Channels',
    criticality: 'critical',
    dataSensitivity: 'Confidential',
    confidentialityYears: 7,
    internetFacing: true,
    businessOwner: 'Elena Novak',
    technicalOwner: 'Sam Okafor',
    description: 'Customer login, MFA and consent management for web and mobile.',
    migrationComplexity: 'Medium',
    compensatingControls: ['MFA', 'Short-lived tokens'],
    dependencies: ['APP-MBA'],
  },
  {
    id: 'APP-CBL',
    name: 'Core Banking Ledger',
    businessUnit: 'Core Banking',
    criticality: 'critical',
    dataSensitivity: 'Restricted',
    confidentialityYears: 25,
    internetFacing: false,
    businessOwner: 'David Whitfield',
    technicalOwner: 'Aisha Bello',
    description: 'System of record for deposits, loans and general ledger postings.',
    migrationComplexity: 'High',
    compensatingControls: ['Network segmentation'],
    dependencies: ['APP-TSE', 'APP-DLA'],
  },
  {
    id: 'APP-TSE',
    name: 'Trade Settlement Engine',
    businessUnit: 'Capital Markets',
    criticality: 'critical',
    dataSensitivity: 'Restricted',
    confidentialityYears: 15,
    internetFacing: true,
    businessOwner: 'Jonathan Price',
    technicalOwner: 'Mei Lin',
    description: 'Post-trade settlement and SWIFT messaging with clearing partners.',
    migrationComplexity: 'High',
    compensatingControls: ['Private connectivity', 'mTLS'],
    dependencies: ['APP-CBL', 'APP-B2B'],
  },
  {
    id: 'APP-MBA',
    name: 'Mobile Banking API',
    businessUnit: 'Digital Channels',
    criticality: 'high',
    dataSensitivity: 'Confidential',
    confidentialityYears: 7,
    internetFacing: true,
    businessOwner: 'Elena Novak',
    technicalOwner: 'Ravi Shankar',
    description: 'BFF and public APIs powering the iOS and Android banking apps.',
    migrationComplexity: 'Low',
    compensatingControls: ['Certificate pinning', 'Hybrid PQC pilot'],
    dependencies: ['APP-CIP', 'APP-PAY'],
  },
  {
    id: 'APP-HRW',
    name: 'HR Workday Integration',
    businessUnit: 'Corporate Functions',
    criticality: 'medium',
    dataSensitivity: 'Confidential',
    confidentialityYears: 10,
    internetFacing: false,
    businessOwner: 'Laura Bennett',
    technicalOwner: 'Tom Hargreaves',
    description: 'Employee data sync between Workday, Active Directory and payroll.',
    migrationComplexity: 'Low',
    compensatingControls: ['SaaS vendor controls'],
    dependencies: [],
  },
  {
    id: 'APP-DLA',
    name: 'Data Lake Analytics',
    businessUnit: 'Data & AI',
    criticality: 'high',
    dataSensitivity: 'Restricted',
    confidentialityYears: 20,
    internetFacing: false,
    businessOwner: 'Grace Kim',
    technicalOwner: 'Oliver Grant',
    description: 'Enterprise analytics platform holding historical customer and transaction data.',
    migrationComplexity: 'Medium',
    compensatingControls: ['KMS envelope encryption'],
    dependencies: ['APP-CBL', 'APP-FRD'],
  },
  {
    id: 'APP-B2B',
    name: 'Partner B2B Exchange',
    businessUnit: 'Operations',
    criticality: 'high',
    dataSensitivity: 'Confidential',
    confidentialityYears: 10,
    internetFacing: true,
    businessOwner: 'Hassan Ali',
    technicalOwner: 'Nina Petrova',
    description: 'SFTP and AS2 file exchange with 140+ external partners.',
    migrationComplexity: 'High',
    compensatingControls: ['IP allow-listing'],
    dependencies: [],
  },
  {
    id: 'APP-WIK',
    name: 'Internal Knowledge Wiki',
    businessUnit: 'Corporate Functions',
    criticality: 'low',
    dataSensitivity: 'Internal',
    confidentialityYears: 2,
    internetFacing: false,
    businessOwner: 'Laura Bennett',
    technicalOwner: 'Chris Doyle',
    description: 'Confluence-based internal documentation portal.',
    migrationComplexity: 'Low',
    compensatingControls: ['SSO'],
    dependencies: [],
  },
  {
    id: 'APP-FRD',
    name: 'Fraud Detection ML',
    businessUnit: 'Enterprise Risk',
    criticality: 'high',
    dataSensitivity: 'Confidential',
    confidentialityYears: 7,
    internetFacing: false,
    businessOwner: 'Grace Kim',
    technicalOwner: 'Yusuf Demir',
    description: 'Real-time transaction scoring using streaming features from Kafka.',
    migrationComplexity: 'Medium',
    compensatingControls: ['mTLS service mesh'],
    dependencies: ['APP-DLA'],
  },
]

interface Profile {
  appId: string
  slug: string
  host: string
  repo: string
  provider: CodeFinding['provider']
  language: string
  codeAlgs: { api: string; alg: string; lib: string; file: string }[]
  tls: { version: string; suite: string; kex: string; certAlg: string; keySize: number }
  extraHosts: number
  idp: string
  idpProtocol: IamFinding['protocol']
  idpAlg: string
  cloud: CloudFinding['provider']
  kms: { service: string; spec: string; alg: string; size: number }
  dataAtRest: string
  infra: { kind: string; os: string; library: string; version: string; supported: boolean }[]
}

const PROFILES: Profile[] = [
  {
    appId: 'APP-PAY',
    slug: 'payments',
    host: 'pay.northwind-fg.com',
    repo: 'northwind/payments-gateway',
    provider: 'GitHub',
    language: 'Java',
    codeAlgs: [
      { api: 'KeyPairGenerator.getInstance("RSA")', alg: 'RSA-2048', lib: 'BouncyCastle 1.70', file: 'src/main/java/com/nw/pay/crypto/TokenSigner.java' },
      { api: 'KeyAgreement.getInstance("ECDH")', alg: 'ECDH P-256', lib: 'BouncyCastle 1.70', file: 'src/main/java/com/nw/pay/crypto/SessionKeys.java' },
      { api: 'Cipher.getInstance("AES/GCM/NoPadding")', alg: 'AES-256-GCM', lib: 'Java JCE 17', file: 'src/main/java/com/nw/pay/vault/PanEncryptor.java' },
      { api: 'MessageDigest.getInstance("SHA-1")', alg: 'SHA-1', lib: 'Java JCE 17', file: 'src/main/java/com/nw/pay/legacy/Checksum.java' },
    ],
    tls: { version: 'TLS 1.2', suite: 'TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384', kex: 'ECDH P-256', certAlg: 'RSA-2048', keySize: 2048 },
    extraHosts: 2,
    idp: 'Microsoft Entra ID',
    idpProtocol: 'SAML 2.0',
    idpAlg: 'RSA-2048',
    cloud: 'AWS',
    kms: { service: 'AWS KMS', spec: 'RSA_2048', alg: 'RSA-2048', size: 2048 },
    dataAtRest: 'AES-256-GCM',
    infra: [
      { kind: 'Kubernetes', os: 'EKS 1.29 / Bottlerocket', library: 'OpenSSL', version: '1.1.1w', supported: false },
      { kind: 'Container', os: 'eclipse-temurin:17-jre', library: 'BouncyCastle', version: '1.70', supported: true },
    ],
  },
  {
    appId: 'APP-CIP',
    slug: 'identity',
    host: 'login.northwind-fg.com',
    repo: 'northwind/customer-identity',
    provider: 'GitHub',
    language: 'TypeScript',
    codeAlgs: [
      { api: "jose.SignJWT().setProtectedHeader({ alg: 'ES256' })", alg: 'ECDSA P-256', lib: 'jose 5.2', file: 'src/auth/tokens.ts' },
      { api: "crypto.createCipheriv('aes-256-gcm')", alg: 'AES-256-GCM', lib: 'Node.js crypto (OpenSSL 3.0.13)', file: 'src/consent/vault.ts' },
      { api: "crypto.createHash('sha256')", alg: 'SHA-256', lib: 'Node.js crypto (OpenSSL 3.0.13)', file: 'src/mfa/otp.ts' },
    ],
    tls: { version: 'TLS 1.3', suite: 'TLS_AES_256_GCM_SHA384', kex: 'X25519', certAlg: 'ECDSA P-256', keySize: 256 },
    extraHosts: 1,
    idp: 'Okta',
    idpProtocol: 'OIDC',
    idpAlg: 'RSA-2048',
    cloud: 'Azure',
    kms: { service: 'Azure Key Vault', spec: 'EC P-256', alg: 'ECDSA P-256', size: 256 },
    dataAtRest: 'AES-256-GCM',
    infra: [{ kind: 'Kubernetes', os: 'AKS 1.29 / Ubuntu 22.04', library: 'OpenSSL', version: '3.0.13', supported: true }],
  },
  {
    appId: 'APP-CBL',
    slug: 'ledger',
    host: 'ledger.int.northwind-fg.com',
    repo: 'core/ledger-services',
    provider: 'Azure DevOps',
    language: 'Java',
    codeAlgs: [
      { api: 'Cipher.getInstance("RSA/ECB/PKCS1Padding")', alg: 'RSA-4096', lib: 'IBM JCE 8', file: 'ledger-core/src/main/java/nw/ledger/KeyWrap.java' },
      { api: 'Cipher.getInstance("DESede/CBC/PKCS5Padding")', alg: '3DES', lib: 'IBM JCE 8', file: 'ledger-batch/src/main/java/nw/ledger/batch/FileCrypt.java' },
      { api: 'Cipher.getInstance("AES/CBC/PKCS5Padding")', alg: 'AES-128-CBC', lib: 'IBM JCE 8', file: 'ledger-core/src/main/java/nw/ledger/ArchiveCipher.java' },
    ],
    tls: { version: 'TLS 1.2', suite: 'TLS_RSA_WITH_AES_256_GCM_SHA384', kex: 'RSA key transport', certAlg: 'RSA-4096', keySize: 4096 },
    extraHosts: 2,
    idp: 'Active Directory',
    idpProtocol: 'Kerberos',
    idpAlg: 'RSA-2048',
    cloud: 'AWS',
    kms: { service: 'AWS CloudHSM', spec: 'RSA_3072', alg: 'RSA-3072', size: 3072 },
    dataAtRest: 'AES-256-GCM',
    infra: [
      { kind: 'Linux server', os: 'RHEL 7.9', library: 'OpenSSL', version: '1.0.2u', supported: false },
      { kind: 'Database', os: 'Oracle 19c TDE', library: 'Oracle Crypto', version: '19.21', supported: true },
    ],
  },
  {
    appId: 'APP-TSE',
    slug: 'settlement',
    host: 'settle.northwind-fg.com',
    repo: 'markets/trade-settlement',
    provider: 'GitLab',
    language: 'C++',
    codeAlgs: [
      { api: 'EVP_PKEY_CTX_new_id(EVP_PKEY_RSA)', alg: 'RSA-2048', lib: 'OpenSSL 3.0.13', file: 'src/swift/signer.cpp' },
      { api: 'EVP_PKEY_derive (ECDH secp384r1)', alg: 'ECDH P-384', lib: 'OpenSSL 3.0.13', file: 'src/net/handshake.cpp' },
    ],
    tls: { version: 'TLS 1.2', suite: 'TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384', kex: 'ECDH P-384', certAlg: 'RSA-2048', keySize: 2048 },
    extraHosts: 1,
    idp: 'Ping Identity',
    idpProtocol: 'SAML 2.0',
    idpAlg: 'RSA-2048',
    cloud: 'AWS',
    kms: { service: 'AWS KMS', spec: 'RSA_2048', alg: 'RSA-2048', size: 2048 },
    dataAtRest: 'AES-256-GCM',
    infra: [{ kind: 'Virtual machine', os: 'RHEL 8.8', library: 'OpenSSL', version: '3.0.13', supported: true }],
  },
  {
    appId: 'APP-MBA',
    slug: 'mobile',
    host: 'api.mobile.northwind-fg.com',
    repo: 'digital/mobile-bff',
    provider: 'GitHub',
    language: 'Go',
    codeAlgs: [
      { api: 'tls.Config{CurvePreferences: [X25519MLKEM768]}', alg: 'X25519MLKEM768', lib: 'Go crypto/tls 1.24', file: 'internal/server/tls.go' },
      { api: 'ecdsa.SignASN1(rand.Reader, key, digest)', alg: 'ECDSA P-256', lib: 'Go crypto 1.24', file: 'internal/push/signing.go' },
    ],
    tls: { version: 'TLS 1.3', suite: 'TLS_AES_128_GCM_SHA256', kex: 'X25519MLKEM768', certAlg: 'ECDSA P-256', keySize: 256 },
    extraHosts: 1,
    idp: 'Okta',
    idpProtocol: 'OIDC',
    idpAlg: 'RSA-2048',
    cloud: 'Azure',
    kms: { service: 'Azure Key Vault', spec: 'RSA 2048', alg: 'RSA-2048', size: 2048 },
    dataAtRest: 'AES-256-GCM',
    infra: [{ kind: 'Container', os: 'distroless/static', library: 'Go crypto', version: '1.24', supported: true }],
  },
  {
    appId: 'APP-HRW',
    slug: 'hr',
    host: 'hr-sync.int.northwind-fg.com',
    repo: 'corp/workday-connector',
    provider: 'Bitbucket',
    language: 'Python',
    codeAlgs: [
      { api: 'rsa.generate_private_key(key_size=2048)', alg: 'RSA-2048', lib: 'pyca/cryptography 41.0', file: 'connector/saml/sp_keys.py' },
    ],
    tls: { version: 'TLS 1.2', suite: 'TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256', kex: 'ECDH P-256', certAlg: 'RSA-2048', keySize: 2048 },
    extraHosts: 0,
    idp: 'Microsoft Entra ID',
    idpProtocol: 'SAML 2.0',
    idpAlg: 'RSA-2048',
    cloud: 'Azure',
    kms: { service: 'Azure Key Vault', spec: 'RSA 2048', alg: 'RSA-2048', size: 2048 },
    dataAtRest: 'AES-256-GCM',
    infra: [{ kind: 'Windows server', os: 'Windows Server 2019', library: 'SChannel', version: '10.0.17763', supported: true }],
  },
  {
    appId: 'APP-DLA',
    slug: 'datalake',
    host: 'lake.int.northwind-fg.com',
    repo: 'data/lakehouse-platform',
    provider: 'GitHub',
    language: 'Python',
    codeAlgs: [
      { api: "boto3.client('kms').encrypt(KeyId=..., EncryptionAlgorithm='RSAES_OAEP_SHA_256')", alg: 'RSA-3072', lib: 'boto3 1.34', file: 'pipelines/export/wrap_keys.py' },
      { api: 'Fernet(key)', alg: 'AES-128-CBC', lib: 'pyca/cryptography 41.0', file: 'pipelines/pii/tokenise.py' },
      { api: 'hashlib.sha256()', alg: 'SHA-256', lib: 'Python hashlib', file: 'pipelines/common/dedupe.py' },
    ],
    tls: { version: 'TLS 1.2', suite: 'TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384', kex: 'ECDH P-256', certAlg: 'RSA-2048', keySize: 2048 },
    extraHosts: 1,
    idp: 'Microsoft Entra ID',
    idpProtocol: 'OIDC',
    idpAlg: 'RSA-2048',
    cloud: 'AWS',
    kms: { service: 'AWS KMS', spec: 'RSA_3072', alg: 'RSA-3072', size: 3072 },
    dataAtRest: 'AES-256-GCM',
    infra: [{ kind: 'Kubernetes', os: 'EKS 1.28 / Amazon Linux 2', library: 'OpenSSL', version: '1.1.1w', supported: false }],
  },
  {
    appId: 'APP-B2B',
    slug: 'b2b',
    host: 'sftp.partners.northwind-fg.com',
    repo: 'ops/partner-exchange',
    provider: 'GitLab',
    language: 'Java',
    codeAlgs: [
      { api: 'JSch.addIdentity("ssh-rsa")', alg: 'ssh-rsa', lib: 'JSch 0.1.55', file: 'src/main/java/nw/b2b/SftpClient.java' },
      { api: 'Cipher.getInstance("DESede")', alg: '3DES', lib: 'Java JCE 11', file: 'src/main/java/nw/b2b/as2/LegacyPayload.java' },
    ],
    tls: { version: 'TLS 1.2', suite: 'TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA', kex: 'ECDH P-256', certAlg: 'RSA-2048', keySize: 2048 },
    extraHosts: 1,
    idp: 'Keycloak',
    idpProtocol: 'OIDC',
    idpAlg: 'RSA-2048',
    cloud: 'GCP',
    kms: { service: 'Cloud KMS', spec: 'RSA_DECRYPT_OAEP_2048_SHA256', alg: 'RSA-2048', size: 2048 },
    dataAtRest: 'AES-256-GCM',
    infra: [{ kind: 'Linux server', os: 'Ubuntu 18.04', library: 'OpenSSH', version: '7.6p1', supported: false }],
  },
  {
    appId: 'APP-WIK',
    slug: 'wiki',
    host: 'wiki.int.northwind-fg.com',
    repo: 'corp/wiki-config',
    provider: 'Bitbucket',
    language: 'YAML',
    codeAlgs: [{ api: 'ssl_protocols TLSv1.2 TLSv1.3', alg: 'X25519', lib: 'nginx 1.25 / OpenSSL 3.2', file: 'nginx/conf.d/wiki.conf' }],
    tls: { version: 'TLS 1.3', suite: 'TLS_AES_256_GCM_SHA384', kex: 'X25519', certAlg: 'RSA-2048', keySize: 2048 },
    extraHosts: 0,
    idp: 'Microsoft Entra ID',
    idpProtocol: 'SAML 2.0',
    idpAlg: 'RSA-2048',
    cloud: 'Azure',
    kms: { service: 'Azure Key Vault', spec: 'RSA 2048', alg: 'RSA-2048', size: 2048 },
    dataAtRest: 'AES-256-GCM',
    infra: [{ kind: 'Web server', os: 'nginx 1.25 / Debian 12', library: 'OpenSSL', version: '3.2.1', supported: true }],
  },
  {
    appId: 'APP-FRD',
    slug: 'fraud',
    host: 'kafka.fraud.int.northwind-fg.com',
    repo: 'risk/fraud-scoring',
    provider: 'GitHub',
    language: 'Scala',
    codeAlgs: [
      { api: 'Signature.getInstance("SHA256withECDSA")', alg: 'ECDSA P-256', lib: 'Java JCE 17', file: 'scoring/src/main/scala/nw/fraud/EventSigner.scala' },
      { api: 'Cipher.getInstance("AES/GCM/NoPadding")', alg: 'AES-256-GCM', lib: 'Java JCE 17', file: 'features/src/main/scala/nw/fraud/FeatureStore.scala' },
    ],
    tls: { version: 'TLS 1.3', suite: 'TLS_AES_256_GCM_SHA384', kex: 'ECDH P-256', certAlg: 'ECDSA P-256', keySize: 256 },
    extraHosts: 1,
    idp: 'Keycloak',
    idpProtocol: 'OIDC',
    idpAlg: 'RSA-2048',
    cloud: 'GCP',
    kms: { service: 'Cloud KMS', spec: 'EC_SIGN_P256_SHA256', alg: 'ECDSA P-256', size: 256 },
    dataAtRest: 'AES-256-GCM',
    infra: [{ kind: 'Kubernetes', os: 'GKE 1.29 / COS', library: 'OpenSSL', version: '3.0.13', supported: true }],
  },
]

export const ASSETS: CryptoAsset[] = []
export const CERTIFICATES: Certificate[] = []
export const CODE_FINDINGS: CodeFinding[] = []
export const NETWORK_FINDINGS: NetworkFinding[] = []
export const IAM_FINDINGS: IamFinding[] = []
export const CLOUD_FINDINGS: CloudFinding[] = []
export const INFRA_FINDINGS: InfraFinding[] = []

let assetSeq = 1000
const nextAssetId = () => `CBOM-${++assetSeq}`
let certSeq = 200
const ISSUERS = ['DigiCert Global G2 TLS RSA SHA256 2020 CA1', 'Northwind Internal Issuing CA 02', 'Sectigo RSA Organization Validation CA', 'Entrust Certification Authority - L1K']

function sigFor(certAlg: string) {
  if (certAlg.startsWith('RSA')) return 'sha256WithRSAEncryption'
  if (certAlg.includes('P-384')) return 'ecdsa-with-SHA384'
  return 'ecdsa-with-SHA256'
}

function owners(appId: string | null) {
  const app = APPLICATIONS.find((a) => a.id === appId)
  return app ? { internetFacing: app.internetFacing } : { internetFacing: false }
}

function addAsset(a: Omit<CryptoAsset, 'id' | 'firstDiscovered' | 'lastObserved'> & { first?: number }) {
  const id = nextAssetId()
  const first = a.first ?? int(60, 420)
  const { first: _f, ...rest } = a
  ASSETS.push({ ...rest, id, firstDiscovered: daysAgo(first), lastObserved: daysAgo(int(0, 3)) })
  return id
}

function addCert(opts: {
  appId: string | null
  cn: string
  alg: string
  size: number
  endpoints: string[]
  source: 'Network' | 'IAM' | 'PKI'
  issuer?: string
  validDays?: number
  expiresIn?: number
  env: Environment
  purpose?: CryptoAsset['purpose']
  fp?: string
}) {
  const fp = opts.fp ?? fingerprint()
  const certId = `CERT-${++certSeq}`
  const issuer = opts.issuer ?? pick(ISSUERS)
  const expiresIn = opts.expiresIn ?? int(20, 700)
  const validDays = opts.validDays ?? 397
  CERTIFICATES.push({
    id: certId,
    commonName: opts.cn,
    issuer,
    subject: `CN=${opts.cn}, O=${ORG.name}, C=GB`,
    serial: hex(16),
    fingerprint: fp,
    publicKeyAlg: opts.alg,
    keySize: opts.size,
    signatureAlg: sigFor(opts.alg),
    validFrom: daysAgo(validDays - expiresIn),
    validTo: daysAhead(expiresIn),
    sans: [opts.cn, ...(opts.cn.startsWith('*') ? [] : [`www.${opts.cn}`])].slice(0, 2),
    chain: [opts.cn, issuer, issuer.includes('Northwind') ? 'Northwind Root CA G1' : 'DigiCert Global Root G2'],
    appId: opts.appId,
    endpoints: opts.endpoints,
    source: opts.source,
  })
  const assetId = addAsset({
    name: `${opts.cn} (${opts.source === 'IAM' ? 'signing' : 'TLS'} certificate)`,
    type: 'Certificate',
    appId: opts.appId,
    environment: opts.env,
    algorithm: opts.alg,
    keySize: opts.size,
    purpose: opts.purpose ?? 'Digital signature',
    source: opts.source,
    sourceSystem: opts.source === 'IAM' ? 'IdP federation metadata' : opts.source === 'PKI' ? 'Venafi TLS Protect' : 'Network TLS scanner',
    location: opts.endpoints[0] ?? opts.cn,
    certificateIds: [certId],
    endpoints: opts.endpoints,
    repositories: [],
    infrastructure: [],
    confidence: opts.source === 'PKI' ? 99 : int(92, 99),
    evidence: [`Certificate fingerprint SHA-256 ${fp}`, `Issuer: ${issuer}`, `Observed on ${opts.endpoints.join(', ') || 'federation metadata'}`],
    ...owners(opts.appId),
    keyFingerprint: fp,
  })
  return { certId, assetId, fp }
}

for (const p of PROFILES) {
  const app = APPLICATIONS.find((a) => a.id === p.appId)!
  const prodHosts = [p.host, ...Array.from({ length: p.extraHosts }, (_, i) => p.host.replace(/^([^.]+)/, `$1-${['eu', 'us', 'dr'][i]}`))]

  // Code findings
  p.codeAlgs.forEach((c) => {
    const meta = algo(c.alg)
    const line = int(18, 340)
    const assetId = addAsset({
      name: `${c.alg} usage in ${p.repo.split('/')[1]}`,
      type: 'Algorithm Usage',
      appId: p.appId,
      environment: 'Production',
      algorithm: c.alg,
      keySize: meta.family === 'RSA' ? Number(c.alg.split('-')[1]) || 2048 : meta.family === 'ECC' || meta.family === 'ECDH' ? 256 : null,
      purpose: meta.purpose,
      source: 'Code',
      sourceSystem: p.provider,
      location: `${c.file}:${line}`,
      certificateIds: [],
      endpoints: [],
      repositories: [p.repo],
      infrastructure: [],
      confidence: int(84, 98),
      evidence: [`${c.api} at ${c.file}:${line}`, `Dependency ${c.lib} resolved from build manifest`, `CODEOWNERS maps to ${app.technicalOwner}`],
      internetFacing: app.internetFacing,
    })
    CODE_FINDINGS.push({
      id: `CF-${CODE_FINDINGS.length + 3101}`,
      repo: p.repo,
      provider: p.provider,
      branch: pick(['main', 'main', 'release/2026.11', 'develop']),
      language: p.language,
      api: c.api,
      algorithm: c.alg,
      library: c.lib,
      file: c.file,
      line,
      lastScan: daysAgo(int(0, 4)),
      confidence: ASSETS[ASSETS.length - 1].confidence,
      appId: p.appId,
      assetId,
    })
  })

  // Library asset
  const libName = p.infra[0].library + ' ' + p.infra[0].version
  const libAsset = addAsset({
    name: libName,
    type: 'Library',
    appId: p.appId,
    environment: 'Production',
    algorithm: p.tls.kex,
    keySize: null,
    purpose: 'Key establishment',
    source: 'Infrastructure',
    sourceSystem: 'CipherCtrl runtime agent',
    location: `${p.infra[0].os}`,
    certificateIds: [],
    endpoints: [],
    repositories: [p.repo],
    infrastructure: [`${p.slug}-node-01`],
    confidence: int(88, 99),
    evidence: [`Loaded shared object observed in process memory map`, `Package manifest lists ${libName}`, p.infra[0].supported ? 'Vendor-supported release' : 'End-of-life release - no security patches'],
    internetFacing: app.internetFacing,
  })

  // Network + PKI certs
  prodHosts.forEach((host, i) => {
    const env: Environment = i === 2 ? 'DR' : 'Production'
    const cert = addCert({
      appId: p.appId,
      cn: host,
      alg: p.tls.certAlg,
      size: p.tls.keySize,
      endpoints: [`${host}:443`],
      source: i === 0 ? 'PKI' : 'Network',
      env,
      expiresIn: p.appId === 'APP-PAY' && i === 0 ? 41 : p.appId === 'APP-B2B' && i === 0 ? 18 : p.appId === 'APP-TSE' ? 74 : undefined,
      validDays: p.appId === 'APP-CBL' ? 1825 : undefined,
    })
    const ip = `10.${int(10, 60)}.${int(0, 255)}.${int(2, 250)}`
    const kexAsset = addAsset({
      name: `${host}:443 key exchange`,
      type: 'Protocol',
      appId: p.appId,
      environment: env,
      algorithm: p.tls.kex,
      keySize: p.tls.kex.includes('384') ? 384 : p.tls.kex.startsWith('RSA') ? p.tls.keySize : 256,
      purpose: 'Key establishment',
      source: 'Network',
      sourceSystem: 'Network TLS scanner',
      location: `${host}:443`,
      certificateIds: [cert.certId],
      endpoints: [`${host}:443`],
      repositories: [p.repo],
      infrastructure: [`${p.slug}-lb-0${i + 1}`],
      confidence: 99,
      evidence: [`ServerHello negotiated ${p.tls.version} ${p.tls.suite}`, `Key share group: ${p.tls.kex}`, `Endpoint resolves to ${ip}`],
      internetFacing: app.internetFacing,
    })
    NETWORK_FINDINGS.push({
      id: `NF-${NETWORK_FINDINGS.length + 5101}`,
      host,
      ip,
      port: 443,
      protocol: app.dependencies.length > 1 && i === 1 ? 'mTLS' : 'HTTPS',
      tlsVersion: p.tls.version,
      cipherSuite: p.tls.suite,
      kex: p.tls.kex,
      sigAlg: sigFor(p.tls.certAlg),
      keyAlg: p.tls.certAlg,
      keySize: p.tls.keySize,
      certId: cert.certId,
      environment: env,
      appId: p.appId,
      assetId: kexAsset,
    })
  })

  if (p.appId === 'APP-B2B') {
    const ssh = addAsset({
      name: 'sftp.partners SSH host key',
      type: 'Key',
      appId: p.appId,
      environment: 'Production',
      algorithm: 'ssh-rsa',
      keySize: 2048,
      purpose: 'Authentication',
      source: 'Network',
      sourceSystem: 'SSH scanner',
      location: 'sftp.partners.northwind-fg.com:22',
      certificateIds: [],
      endpoints: ['sftp.partners.northwind-fg.com:22'],
      repositories: [p.repo],
      infrastructure: ['b2b-sftp-01'],
      confidence: 99,
      evidence: ['SSH-2.0-OpenSSH_7.6p1 Ubuntu-4ubuntu0.7', 'Host key algorithms: ssh-rsa, rsa-sha2-256', 'KEX: diffie-hellman-group14-sha1, ecdh-sha2-nistp256'],
      internetFacing: true,
    })
    NETWORK_FINDINGS.push({
      id: `NF-${NETWORK_FINDINGS.length + 5101}`,
      host: 'sftp.partners.northwind-fg.com',
      ip: '203.0.113.24',
      port: 22,
      protocol: 'SSH',
      tlsVersion: 'SSH-2.0',
      cipherSuite: 'aes128-ctr / hmac-sha1',
      kex: 'ECDH P-256',
      sigAlg: 'ssh-rsa',
      keyAlg: 'RSA-2048',
      keySize: 2048,
      certId: null,
      environment: 'Production',
      appId: p.appId,
      assetId: ssh,
    })
  }

  // IAM
  const iamCert = addCert({
    appId: p.appId,
    cn: `${p.slug}-sso-signing.${ORG.domain}`,
    alg: p.idpAlg,
    size: 2048,
    endpoints: [],
    source: 'IAM',
    env: 'Production',
    issuer: `${p.idp} self-signed`,
    validDays: 1095,
    expiresIn: p.appId === 'APP-HRW' ? 63 : int(120, 900),
  })
  IAM_FINDINGS.push({
    id: `IF-${IAM_FINDINGS.length + 7101}`,
    provider: p.idp,
    integration: `${app.name} ${p.idpProtocol === 'OIDC' ? 'OIDC client' : p.idpProtocol === 'Kerberos' ? 'service principal' : 'enterprise app'}`,
    protocol: p.idpProtocol,
    signingAlg: p.idpProtocol === 'OIDC' ? 'RS256' : p.idpProtocol === 'Kerberos' ? 'AES256-CTS / PKINIT RSA' : 'RSA-SHA256',
    keySize: 2048,
    certId: CERTIFICATES[CERTIFICATES.length - 1].id,
    federation: p.idpProtocol === 'SAML 2.0' ? `https://${p.slug}.${ORG.domain}/saml/metadata` : `https://idp.${ORG.domain}/.well-known/openid-configuration`,
    tokenLifetime: p.idpProtocol === 'OIDC' ? '60 min' : '8 h',
    appId: p.appId,
    assetId: iamCert.assetId,
  })

  // Cloud KMS
  const arn =
    p.cloud === 'AWS'
      ? `arn:aws:kms:eu-west-2:4821903377:key/${hex(8).toLowerCase()}-${hex(4).toLowerCase()}`
      : p.cloud === 'Azure'
        ? `https://kv-${p.slug}-prod.vault.azure.net/keys/${p.slug}-signing`
        : `projects/nw-${p.slug}/locations/europe-west2/keyRings/${p.slug}/cryptoKeys/primary`
  const kmsAsset = addAsset({
    name: `${p.kms.service} key ${p.slug}-primary`,
    type: 'Key',
    appId: p.appId,
    environment: 'Production',
    algorithm: p.kms.alg,
    keySize: p.kms.size,
    purpose: algo(p.kms.alg).purpose,
    source: 'Cloud',
    sourceSystem: p.kms.service,
    location: arn,
    certificateIds: [],
    endpoints: [],
    repositories: [],
    infrastructure: [arn],
    confidence: 99,
    evidence: [`KeySpec ${p.kms.spec}`, `Tag application=${p.appId}`, `Key policy grants role ${p.slug}-runtime`],
    internetFacing: false,
  })
  CLOUD_FINDINGS.push({
    id: `CL-${CLOUD_FINDINGS.length + 8101}`,
    provider: p.cloud,
    service: p.kms.service,
    resource: arn,
    keySpec: p.kms.spec,
    region: p.cloud === 'AWS' ? 'eu-west-2' : p.cloud === 'Azure' ? 'uksouth' : 'europe-west2',
    rotation: p.kms.service.includes('HSM') ? 'Manual' : pick(['365 days', 'Disabled', '365 days', '90 days']),
    hsmBacked: p.kms.service.includes('HSM') || p.cloud === 'Azure',
    appId: p.appId,
    assetId: kmsAsset,
  })
  const storage = addAsset({
    name: `${p.cloud === 'AWS' ? 'S3 SSE-KMS' : p.cloud === 'Azure' ? 'Storage account encryption' : 'GCS CMEK'} ${p.slug}-data`,
    type: 'Key',
    appId: p.appId,
    environment: 'Production',
    algorithm: p.dataAtRest,
    keySize: 256,
    purpose: 'Encryption',
    source: 'Cloud',
    sourceSystem: p.cloud === 'AWS' ? 'AWS S3' : p.cloud === 'Azure' ? 'Azure Storage' : 'Google Cloud Storage',
    location: `${p.slug}-data-prod`,
    certificateIds: [],
    endpoints: [],
    repositories: [],
    infrastructure: [`${p.slug}-data-prod`],
    confidence: 97,
    evidence: ['Default bucket encryption enabled', `Wrapped by ${p.kms.service} key ${p.slug}-primary`],
    internetFacing: false,
  })
  CLOUD_FINDINGS.push({
    id: `CL-${CLOUD_FINDINGS.length + 8101}`,
    provider: p.cloud,
    service: p.cloud === 'AWS' ? 'Amazon S3' : p.cloud === 'Azure' ? 'Azure Storage' : 'Cloud Storage',
    resource: `${p.slug}-data-prod`,
    keySpec: 'AES-256-GCM (SSE)',
    region: p.cloud === 'AWS' ? 'eu-west-2' : p.cloud === 'Azure' ? 'uksouth' : 'europe-west2',
    rotation: 'Automatic',
    hsmBacked: false,
    appId: p.appId,
    assetId: storage,
  })

  // Infra
  p.infra.forEach((inf, i) => {
    const assetId = i === 0 ? libAsset : addAsset({
      name: `${inf.library} ${inf.version}`,
      type: 'Library',
      appId: p.appId,
      environment: 'Production',
      algorithm: inf.library.includes('Oracle') ? 'AES-256-GCM' : p.tls.certAlg,
      keySize: null,
      purpose: inf.library.includes('Oracle') ? 'Encryption' : 'Digital signature',
      source: 'Infrastructure',
      sourceSystem: 'CipherCtrl runtime agent',
      location: inf.os,
      certificateIds: [],
      endpoints: [],
      repositories: [p.repo],
      infrastructure: [`${p.slug}-node-0${i + 1}`],
      confidence: 93,
      evidence: [`Package manifest lists ${inf.library} ${inf.version}`],
      internetFacing: false,
    })
    INFRA_FINDINGS.push({
      id: `IN-${INFRA_FINDINGS.length + 9101}`,
      host: `${p.slug}-node-0${i + 1}`,
      kind: inf.kind,
      os: inf.os,
      library: inf.library,
      version: inf.version,
      protocols: [p.tls.version, ...(p.appId === 'APP-B2B' ? ['SSH-2.0'] : [])],
      supported: inf.supported,
      runtimeEvidence: inf.supported ? 'Loaded by 3 processes' : 'Loaded by 5 processes; EOL',
      appId: p.appId,
      assetId,
    })
  })
}

// Third-party and unmapped assets
const THIRD_PARTY: { name: string; vendor: string; alg: string; size: number | null; source: CryptoAsset['source']; appId: string | null }[] = [
  { name: 'Stripe Connect webhook signing', vendor: 'Stripe', alg: 'SHA-256', size: null, source: 'Code', appId: 'APP-PAY' },
  { name: 'SWIFT Alliance Lite2 PKI', vendor: 'SWIFT', alg: 'RSA-2048', size: 2048, source: 'PKI', appId: 'APP-TSE' },
  { name: 'Workday SAML IdP certificate', vendor: 'Workday', alg: 'RSA-2048', size: 2048, source: 'IAM', appId: 'APP-HRW' },
  { name: 'Twilio Verify API mTLS', vendor: 'Twilio', alg: 'ECDSA P-256', size: 256, source: 'Network', appId: 'APP-CIP' },
  { name: 'Experian credit bureau VPN', vendor: 'Experian', alg: 'ECDH P-384', size: 384, source: 'Network', appId: 'APP-FRD' },
  { name: 'Salesforce Marketing Cloud SFTP', vendor: 'Salesforce', alg: 'ssh-rsa', size: 2048, source: 'Network', appId: null },
]
THIRD_PARTY.forEach((t) =>
  addAsset({
    name: t.name,
    type: 'Third-party',
    appId: t.appId,
    environment: 'Production',
    algorithm: t.alg,
    keySize: t.size,
    purpose: algo(t.alg).purpose,
    source: t.source,
    sourceSystem: `${t.vendor} integration`,
    location: `${t.vendor.toLowerCase()}.partner-integration`,
    certificateIds: [],
    endpoints: [],
    repositories: [],
    infrastructure: [],
    confidence: int(70, 92),
    evidence: [`Vendor-managed cryptography (${t.vendor})`, 'Contractual PQC roadmap not yet confirmed'],
    internetFacing: true,
    thirdParty: t.vendor,
  }),
)

const UNMAPPED: { name: string; alg: string; size: number | null; source: CryptoAsset['source']; loc: string; type: CryptoAsset['type'] }[] = [
  { name: 'legacy-reports.northwind-fg.com', alg: 'RSA-2048', size: 2048, source: 'Network', loc: 'legacy-reports.northwind-fg.com:443', type: 'Endpoint' },
  { name: 'Orphaned AWS KMS key (no tags)', alg: 'RSA-4096', size: 4096, source: 'Cloud', loc: 'arn:aws:kms:us-east-1:4821903377:key/9f1c2e77', type: 'Key' },
  { name: 'jenkins-legacy SSH deploy key', alg: 'ssh-rsa', size: 2048, source: 'Infrastructure', loc: 'jenkins-legacy-02:/var/lib/jenkins/.ssh/id_rsa', type: 'Key' },
  { name: 'Unknown wildcard *.svc.northwind-fg.com', alg: 'RSA-2048', size: 2048, source: 'Network', loc: '10.44.12.9:8443', type: 'Certificate' },
  { name: 'scripts/backup-encrypt.sh openssl enc', alg: '3DES', size: null, source: 'Code', loc: 'ops/misc-scripts:backup-encrypt.sh:14', type: 'Algorithm Usage' },
  { name: 'printer-fleet management TLS', alg: 'RSA-2048', size: 1024, source: 'Network', loc: '10.12.0.0/24:9443', type: 'Endpoint' },
  { name: 'SHA-1 code-signing cert (test)', alg: 'SHA-1', size: null, source: 'PKI', loc: 'Northwind Internal Issuing CA 01', type: 'Certificate' },
]
UNMAPPED.forEach((u) =>
  addAsset({
    name: u.name,
    type: u.type,
    appId: null,
    environment: pick(['Production', 'Staging', 'Development'] as Environment[]),
    algorithm: u.alg,
    keySize: u.size,
    purpose: algo(u.alg).purpose,
    source: u.source,
    sourceSystem: u.source === 'Cloud' ? 'AWS KMS' : u.source === 'Code' ? 'GitLab' : 'Network TLS scanner',
    location: u.loc,
    certificateIds: [],
    endpoints: u.source === 'Network' ? [u.loc] : [],
    repositories: [],
    infrastructure: [],
    confidence: int(55, 80),
    evidence: ['No application tag, CMDB record or CODEOWNERS mapping found', 'Requires manual ownership assignment'],
    internetFacing: u.name.includes('legacy-reports'),
  }),
)

// Development / staging copies of select code assets for scale
const devCopies = ASSETS.filter((a) => a.source === 'Code' && a.appId).slice(0, 14)
devCopies.forEach((a) =>
  addAsset({
    ...a,
    name: a.name.replace('usage in', 'usage (staging) in'),
    environment: 'Staging',
    confidence: Math.max(60, a.confidence - 8),
    first: 90,
  }),
)

export const appById = (id: string | null | undefined) => APPLICATIONS.find((a) => a.id === id)
export const assetById = (id: string) => ASSETS.find((a) => a.id === id)
export const certById = (id: string) => CERTIFICATES.find((c) => c.id === id)
export const appName = (id: string | null | undefined) => appById(id)?.name ?? 'Unmapped'

export const PAY_CERT = CERTIFICATES.find((c) => c.commonName === 'pay.northwind-fg.com')!
