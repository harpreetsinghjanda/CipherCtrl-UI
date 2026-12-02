import { algo, isQuantumExposed } from './algorithms'
import { APPLICATIONS, ASSETS, CERTIFICATES, NOW, appById } from './data'
import type { Application, CryptoAsset, QuantumStatus, Severity } from './types'

export interface RiskFactor {
  label: string
  value: number
  max: number
  detail: string
}

export interface RiskResult {
  score: number
  severity: Severity
  quantum: QuantumStatus
  hndl: boolean
  factors: RiskFactor[]
  recommendation: string
}

const CRIT_POINTS: Record<Severity, number> = { critical: 15, high: 11, medium: 6, low: 2 }
const SENS_POINTS = { Restricted: 10, Confidential: 7, Internal: 3, Public: 0 } as const

export function severityFromScore(score: number): Severity {
  if (score >= 80) return 'critical'
  if (score >= 62) return 'high'
  if (score >= 38) return 'medium'
  return 'low'
}

function recommendationFor(asset: CryptoAsset, quantum: QuantumStatus) {
  const meta = algo(asset.algorithm)
  if (quantum === 'resistant') return 'No action required. Continue monitoring for policy changes.'
  if (quantum === 'hybrid') return 'Hybrid PQC in place. Track ML-KEM-only readiness and peer compatibility.'
  if (asset.type === 'Library') return `Upgrade to a PQC-capable release (e.g. OpenSSL 3.5+ with ML-KEM/ML-DSA) and rebuild dependents.`
  if (asset.type === 'Certificate') return `Re-issue with crypto-agile profile; plan ${meta.target} once CA and clients support it.`
  if (meta.purpose === 'Key establishment') return `Replace ${asset.algorithm} key exchange with ${meta.target}.`
  if (meta.purpose === 'Digital signature') return `Migrate signatures from ${asset.algorithm} to ${meta.target}.`
  return `Replace ${asset.algorithm} with ${meta.target}.`
}

const cache = new Map<string, RiskResult>()

export function assetRisk(asset: CryptoAsset): RiskResult {
  const hit = cache.get(asset.id)
  if (hit) return hit
  const meta = algo(asset.algorithm)
  const app = appById(asset.appId)
  const quantum = meta.quantum
  const exposed = isQuantumExposed(quantum)
  const longLived = (app?.confidentialityYears ?? 3) >= 7
  const hndl = exposed && meta.purpose === 'Key establishment' && longLived
  const factors: RiskFactor[] = [
    { label: 'Algorithm & key strength', value: meta.strength, max: 34, detail: meta.note },
    {
      label: 'Exposure & accessibility',
      value: asset.internetFacing ? 12 : asset.source === 'Cloud' ? 4 : 6,
      max: 12,
      detail: asset.internetFacing ? 'Internet-facing endpoint' : 'Internal network only',
    },
    {
      label: 'Business criticality',
      value: app ? CRIT_POINTS[app.criticality] * (exposed ? 1 : 0.3) : 6,
      max: 15,
      detail: app ? `${app.name} is ${app.criticality}-tier` : 'Unknown owner - assumed medium criticality',
    },
    {
      label: 'Data sensitivity',
      value: app ? SENS_POINTS[app.dataSensitivity] * (exposed ? 1 : 0.3) : 5,
      max: 10,
      detail: app ? `${app.dataSensitivity} data` : 'Data classification unknown',
    },
    {
      label: 'Confidentiality lifetime',
      value: exposed ? Math.min(10, Math.round((app?.confidentialityYears ?? 3) / 2.5)) : 0,
      max: 10,
      detail: `${app?.confidentialityYears ?? 'Unknown'} year confidentiality requirement`,
    },
    {
      label: 'HNDL relevance',
      value: hndl ? 10 : 0,
      max: 10,
      detail: hndl ? 'Recorded traffic could be decrypted later' : 'Not a key-establishment HNDL vector',
    },
    {
      label: 'Application dependency',
      value: app ? Math.min(5, app.dependencies.length * 2) : 2,
      max: 5,
      detail: app ? `${app.dependencies.length} downstream application dependencies` : 'Dependencies unknown',
    },
    {
      label: 'Migration complexity',
      value: app ? { High: 5, Medium: 3, Low: 1 }[app.migrationComplexity] : 3,
      max: 5,
      detail: app ? `${app.migrationComplexity} complexity` : 'Not assessed',
    },
    {
      label: 'Compensating controls',
      value: app ? -Math.min(8, app.compensatingControls.length * 3) : 0,
      max: 0,
      detail: app?.compensatingControls.join(', ') || 'None recorded',
    },
  ]
  const raw = factors.reduce((s, f) => s + f.value, 0)
  const score = Math.max(3, Math.min(98, Math.round(raw)))
  const result: RiskResult = {
    score,
    severity: severityFromScore(score),
    quantum,
    hndl,
    factors,
    recommendation: recommendationFor(asset, quantum),
  }
  cache.set(asset.id, result)
  return result
}

export interface AppRisk {
  app: Application
  score: number
  severity: Severity
  assets: CryptoAsset[]
  vulnerable: number
  critical: number
  hndl: boolean
  readiness: number
  certificates: number
}

export function appRisk(app: Application): AppRisk {
  const assets = ASSETS.filter((a) => a.appId === app.id)
  const risks = assets.map(assetRisk)
  const vulnerable = risks.filter((r) => isQuantumExposed(r.quantum)).length
  const top = risks.map((r) => r.score).sort((a, b) => b - a)
  const score = Math.round((top[0] ?? 0) * 0.6 + (top.slice(0, 5).reduce((s, v) => s + v, 0) / Math.max(1, Math.min(5, top.length))) * 0.4)
  return {
    app,
    score,
    severity: severityFromScore(score),
    assets,
    vulnerable,
    critical: risks.filter((r) => r.severity === 'critical').length,
    hndl: risks.some((r) => r.hndl),
    readiness: Math.round(((assets.length - vulnerable) / Math.max(1, assets.length)) * 100),
    certificates: assets.filter((a) => a.type === 'Certificate').length,
  }
}

export const APP_RISKS = APPLICATIONS.map(appRisk).sort((a, b) => b.score - a.score)

export function daysUntil(iso: string) {
  return Math.round((new Date(iso).getTime() - NOW.getTime()) / 86400000)
}

export function summary() {
  const risks = ASSETS.map(assetRisk)
  const vulnerable = risks.filter((r) => isQuantumExposed(r.quantum)).length
  const resistant = risks.filter((r) => r.quantum === 'resistant' || r.quantum === 'hybrid').length
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 } as Record<Severity, number>
  risks.forEach((r) => (bySeverity[r.severity] += 1))
  return {
    total: ASSETS.length,
    vulnerable,
    resistant,
    review: risks.length - vulnerable - resistant,
    applications: APPLICATIONS.length,
    criticalApps: APP_RISKS.filter((a) => a.severity === 'critical').length,
    certificates: CERTIFICATES.length,
    expiring90: CERTIFICATES.filter((c) => daysUntil(c.validTo) <= 90).length,
    unmapped: ASSETS.filter((a) => !a.appId).length,
    hndl: risks.filter((r) => r.hndl).length,
    bySeverity,
    readiness: Math.round((((resistant + (risks.length - vulnerable - resistant) * 0.5) / ASSETS.length) * 0.7 + 0.87 * 0.3) * 100),
    coverage: 87,
  }
}
