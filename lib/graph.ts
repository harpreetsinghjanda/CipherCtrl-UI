import { algo, isQuantumExposed } from './algorithms'
import {
  APPLICATIONS,
  ASSETS,
  CERTIFICATES,
  CLOUD_FINDINGS,
  CODE_FINDINGS,
  IAM_FINDINGS,
  INFRA_FINDINGS,
  NETWORK_FINDINGS,
} from './data'
import { APP_RISKS, assetRisk } from './risk'
import type { Severity, Source } from './types'

export type NodeKind =
  | 'Application'
  | 'API / Endpoint'
  | 'Repository'
  | 'IAM System'
  | 'Cloud Service'
  | 'Server / Container'
  | 'Certificate'
  | 'Key'
  | 'Library'
  | 'Algorithm'

export const NODE_LAYER: Record<NodeKind, number> = {
  Application: 0,
  'API / Endpoint': 1,
  Repository: 1,
  'IAM System': 1,
  'Cloud Service': 1,
  'Server / Container': 1,
  Certificate: 2,
  Key: 2,
  Library: 2,
  Algorithm: 3,
}

export interface GraphNode {
  id: string
  label: string
  kind: NodeKind
  severity: Severity
  vulnerable: boolean
  algorithm?: string
  assetId?: string
  appIds: string[]
  orphan?: boolean
  detail: string
}

export interface GraphEdge {
  from: string
  to: string
  relation: string
  source: Source
  evidence: string
}

const nodes = new Map<string, GraphNode>()
const edges: GraphEdge[] = []
const edgeKeys = new Set<string>()

function node(n: Omit<GraphNode, 'appIds'> & { appId?: string | null }) {
  const existing = nodes.get(n.id)
  const { appId, ...rest } = n
  if (existing) {
    if (appId && !existing.appIds.includes(appId)) existing.appIds.push(appId)
    return existing
  }
  const created: GraphNode = { ...rest, appIds: appId ? [appId] : [] }
  nodes.set(n.id, created)
  return created
}

function edge(e: GraphEdge) {
  const key = `${e.from}>${e.to}`
  if (edgeKeys.has(key)) return
  edgeKeys.add(key)
  edges.push(e)
}

const SEV_ORDER: Severity[] = ['low', 'medium', 'high', 'critical']
const maxSev = (a: Severity, b: Severity) => (SEV_ORDER.indexOf(a) > SEV_ORDER.indexOf(b) ? a : b)

function algNode(name: string, appId: string | null) {
  const meta = algo(name)
  const exposed = isQuantumExposed(meta.quantum)
  return node({
    id: `alg:${name}`,
    label: name,
    kind: 'Algorithm',
    severity: exposed ? (meta.quantum === 'weak' ? 'critical' : 'high') : meta.quantum === 'review' ? 'medium' : 'low',
    vulnerable: exposed,
    algorithm: name,
    detail: `${meta.family} - ${meta.purpose}. ${meta.note}`,
    appId,
  })
}

function assetNode(id: string, label: string, kind: NodeKind, assetId: string, appId: string | null) {
  const a = ASSETS.find((x) => x.id === assetId)!
  const r = assetRisk(a)
  return node({
    id,
    label,
    kind,
    severity: r.severity,
    vulnerable: r.quantum === 'vulnerable' || r.quantum === 'weak',
    algorithm: a.algorithm,
    assetId,
    detail: `${a.algorithm}${a.keySize ? ` (${a.keySize}-bit)` : ''} - ${a.purpose}`,
    appId,
  })
}

APPLICATIONS.forEach((app) => {
  const ar = APP_RISKS.find((r) => r.app.id === app.id)!
  node({
    id: `app:${app.id}`,
    label: app.name,
    kind: 'Application',
    severity: ar.severity,
    vulnerable: ar.vulnerable > 0,
    detail: `${app.businessUnit} - ${app.criticality} criticality - ${ar.assets.length} crypto assets`,
    appId: app.id,
  })
})

NETWORK_FINDINGS.forEach((n) => {
  const epId = `ep:${n.host}:${n.port}`
  const ep = assetNode(epId, `${n.host}:${n.port}`, 'API / Endpoint', n.assetId, n.appId)
  ep.detail = `${n.protocol} ${n.tlsVersion} - ${n.cipherSuite}`
  if (n.appId) edge({ from: `app:${n.appId}`, to: epId, relation: 'exposes', source: 'Network', evidence: `CMDB maps ${n.host} to ${n.appId}; DNS A record ${n.ip}` })
  else ep.orphan = true
  if (n.certId) {
    const cert = CERTIFICATES.find((c) => c.id === n.certId)!
    const certAsset = ASSETS.find((a) => a.certificateIds.includes(cert.id) && a.type === 'Certificate')!
    assetNode(`cert:${cert.id}`, `${cert.commonName}`, 'Certificate', certAsset.id, n.appId)
    edge({ from: epId, to: `cert:${cert.id}`, relation: 'presents', source: 'Network', evidence: `ServerHello presented certificate ${cert.fingerprint.slice(0, 17)}...` })
    algNode(cert.publicKeyAlg, n.appId)
    edge({ from: `cert:${cert.id}`, to: `alg:${cert.publicKeyAlg}`, relation: 'public key', source: 'PKI', evidence: `SubjectPublicKeyInfo ${cert.publicKeyAlg} ${cert.keySize}-bit` })
  }
  algNode(n.kex, n.appId)
  edge({ from: epId, to: `alg:${n.kex}`, relation: 'key exchange', source: 'Network', evidence: `Negotiated key share ${n.kex}` })
})

CODE_FINDINGS.forEach((c) => {
  const repoId = `repo:${c.repo}`
  node({ id: repoId, label: c.repo, kind: 'Repository', severity: 'low', vulnerable: false, detail: `${c.provider} - ${c.language}`, appId: c.appId })
  if (c.appId) edge({ from: `app:${c.appId}`, to: repoId, relation: 'built from', source: 'Code', evidence: `Repository topic app-id:${c.appId}; CODEOWNERS` })
  const libId = `lib:${c.library}`
  node({ id: libId, label: c.library, kind: 'Library', severity: 'low', vulnerable: false, detail: `Crypto library referenced in ${c.repo}`, appId: c.appId })
  edge({ from: repoId, to: libId, relation: 'depends on', source: 'Code', evidence: `Dependency manifest in ${c.repo}` })
  const alg = algNode(c.algorithm, c.appId)
  edge({ from: libId, to: alg.id, relation: 'implements', source: 'Code', evidence: `${c.api} at ${c.file}:${c.line}` })
  const repo = nodes.get(repoId)!
  const lib = nodes.get(libId)!
  if (alg.vulnerable) {
    repo.vulnerable = true
    lib.vulnerable = true
    repo.severity = maxSev(repo.severity, assetRisk(ASSETS.find((a) => a.id === c.assetId)!).severity)
    lib.severity = maxSev(lib.severity, repo.severity)
  }
})

IAM_FINDINGS.forEach((f) => {
  const iamId = `iam:${f.provider}`
  node({ id: iamId, label: f.provider, kind: 'IAM System', severity: 'medium', vulnerable: true, detail: `Identity provider - ${f.protocol}`, appId: f.appId })
  if (f.appId) edge({ from: `app:${f.appId}`, to: iamId, relation: 'authenticates via', source: 'IAM', evidence: `${f.integration} (${f.protocol})` })
  if (f.certId) {
    const cert = CERTIFICATES.find((c) => c.id === f.certId)!
    assetNode(`cert:${cert.id}`, cert.commonName, 'Certificate', f.assetId, f.appId)
    edge({ from: iamId, to: `cert:${cert.id}`, relation: 'signs with', source: 'IAM', evidence: `Federation metadata ${f.federation}` })
    algNode(cert.publicKeyAlg, f.appId)
    edge({ from: `cert:${cert.id}`, to: `alg:${cert.publicKeyAlg}`, relation: 'public key', source: 'IAM', evidence: `${f.signingAlg} token signing` })
  }
})

CLOUD_FINDINGS.forEach((f) => {
  const svcId = `cloud:${f.provider}:${f.service}`
  node({ id: svcId, label: `${f.service}`, kind: 'Cloud Service', severity: 'low', vulnerable: false, detail: `${f.provider} ${f.region}`, appId: f.appId })
  if (f.appId) edge({ from: `app:${f.appId}`, to: svcId, relation: 'uses', source: 'Cloud', evidence: `Resource tag application=${f.appId}` })
  const keyId = `key:${f.assetId}`
  const k = assetNode(keyId, `${f.resource.split('/').pop()}`, 'Key', f.assetId, f.appId)
  edge({ from: svcId, to: keyId, relation: 'stores', source: 'Cloud', evidence: `${f.keySpec} ${f.hsmBacked ? '(HSM-backed)' : ''}` })
  const a = ASSETS.find((x) => x.id === f.assetId)!
  algNode(a.algorithm, f.appId)
  edge({ from: keyId, to: `alg:${a.algorithm}`, relation: 'key type', source: 'Cloud', evidence: `KeySpec ${f.keySpec}` })
  if (k.vulnerable) {
    const svc = nodes.get(svcId)!
    svc.vulnerable = true
    svc.severity = maxSev(svc.severity, k.severity)
  }
})

INFRA_FINDINGS.forEach((f) => {
  const srvId = `srv:${f.host}`
  node({ id: srvId, label: f.host, kind: 'Server / Container', severity: f.supported ? 'low' : 'high', vulnerable: !f.supported, detail: `${f.kind} - ${f.os}`, appId: f.appId })
  if (f.appId) edge({ from: `app:${f.appId}`, to: srvId, relation: 'runs on', source: 'Infrastructure', evidence: `Runtime agent label app=${f.appId}` })
  const libId = `lib:${f.library} ${f.version}`
  node({ id: libId, label: `${f.library} ${f.version}`, kind: 'Library', severity: f.supported ? 'medium' : 'critical', vulnerable: !f.supported, detail: f.supported ? 'Supported release' : 'End-of-life - no PQC support', appId: f.appId })
  edge({ from: srvId, to: libId, relation: 'loads', source: 'Infrastructure', evidence: f.runtimeEvidence })
  const ep = NETWORK_FINDINGS.find((n) => n.appId === f.appId && n.port === 443)
  if (ep) {
    algNode(ep.kex, f.appId)
    edge({ from: libId, to: `alg:${ep.kex}`, relation: 'negotiates', source: 'Infrastructure', evidence: `TLS stack for ${ep.host}` })
  }
})

ASSETS.filter((a) => !a.appId && a.type !== 'Third-party').forEach((a) => {
  const n = assetNode(`orphan:${a.id}`, a.name, a.type === 'Key' ? 'Key' : a.type === 'Certificate' ? 'Certificate' : a.type === 'Algorithm Usage' ? 'Repository' : 'API / Endpoint', a.id, null)
  n.orphan = true
  algNode(a.algorithm, null)
  edge({ from: n.id, to: `alg:${a.algorithm}`, relation: 'uses', source: a.source, evidence: a.evidence[0] })
})

export const GRAPH_NODES = Array.from(nodes.values())
export const GRAPH_EDGES = edges

export function downstream(id: string, allowed?: Set<string>) {
  const out = new Set<string>()
  const stack = [id]
  while (stack.length) {
    const cur = stack.pop()!
    for (const e of GRAPH_EDGES) {
      if (e.from === cur && !out.has(e.to) && (!allowed || allowed.has(e.to))) {
        out.add(e.to)
        stack.push(e.to)
      }
    }
  }
  return out
}

export function upstream(id: string) {
  const out = new Set<string>()
  const stack = [id]
  while (stack.length) {
    const cur = stack.pop()!
    for (const e of GRAPH_EDGES) {
      if (e.to === cur && !out.has(e.from)) {
        out.add(e.from)
        stack.push(e.from)
      }
    }
  }
  return out
}
