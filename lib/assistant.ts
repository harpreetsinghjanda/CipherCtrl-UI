import { ASSETS, CERTIFICATES, appName } from './data'
import { APP_RISKS, assetRisk, daysUntil, summary } from './risk'
import { REMEDIATION } from './ops'
import { algo } from './algorithms'

export interface AssistantReply {
  text: string
  bullets?: string[]
  links?: { label: string; href: string }[]
}

export const SUGGESTED_PROMPTS = [
  'Which applications are most exposed to quantum risk?',
  'Show all RSA-2048 assets in production.',
  'What should we migrate first?',
  'Which certificates expire in the next 90 days?',
  'Explain why Payments Gateway is critical.',
  'Generate an executive summary.',
]

export function answer(q: string): AssistantReply {
  const s = q.toLowerCase()
  const sum = summary()

  if (s.includes('expire') || s.includes('certificate')) {
    const soon = CERTIFICATES.filter((c) => daysUntil(c.validTo) <= 90).sort((a, b) => daysUntil(a.validTo) - daysUntil(b.validTo))
    return {
      text: `${soon.length} certificates expire within 90 days. Renewal is a good point to re-issue them with a crypto-agile profile.`,
      bullets: soon.slice(0, 6).map((c) => `${c.commonName} - ${c.publicKeyAlg}, ${daysUntil(c.validTo)} days left (${appName(c.appId)})`),
      links: [{ label: 'Open certificate inventory', href: '/cryptobom?tab=certificates' }],
    }
  }

  const rsaMatch = s.match(/(rsa-\d{4}|ecdh p-\d{3}|ecdsa p-\d{3}|3des|sha-1|x25519)/)
  if (rsaMatch) {
    const alg = Object.keys({ ...Object.fromEntries(ASSETS.map((a) => [a.algorithm, 1])) }).find((a) => a.toLowerCase() === rsaMatch[1])
    const prodOnly = s.includes('production') || s.includes('prod')
    const hits = ASSETS.filter((a) => a.algorithm === alg && (!prodOnly || a.environment === 'Production'))
    return {
      text: `Found ${hits.length} ${alg} assets${prodOnly ? ' in production' : ''} across ${new Set(hits.map((h) => h.appId)).size} applications. ${alg ? algo(alg).note : ''}`,
      bullets: hits.slice(0, 6).map((h) => `${h.id} - ${h.name} (${appName(h.appId)}, ${h.source})`),
      links: [{ label: `Filter CryptoBOM for ${alg}`, href: `/cryptobom?q=${encodeURIComponent(alg ?? '')}` }],
    }
  }

  if (s.includes('payments') || s.includes('why') || s.includes('explain')) {
    const ar = APP_RISKS.find((a) => a.app.id === 'APP-PAY')!
    const top = ar.assets.map((a) => ({ a, r: assetRisk(a) })).sort((x, y) => y.r.score - x.r.score)[0]
    return {
      text: `Payments Gateway scores ${ar.score}/100 (${ar.severity}). It is internet-facing, handles Restricted cardholder data with a 10-year confidentiality requirement, and ${ar.vulnerable} of its ${ar.assets.length} cryptographic assets are quantum-vulnerable.`,
      bullets: [
        `Highest-risk asset: ${top.a.name} (${top.r.score}/100)`,
        'TLS 1.2 with ECDH P-256 key exchange is exposed to harvest-now-decrypt-later collection',
        'RSA-2048 token signing and SAML certificates need ML-DSA migration',
        'OpenSSL 1.1.1w on EKS nodes is end-of-life and cannot support ML-KEM',
        'Downstream dependencies: Customer Identity Portal, Core Banking Ledger, Fraud Detection ML',
      ],
      links: [
        { label: 'Open risk breakdown', href: '/risk?app=APP-PAY' },
        { label: 'View in Crypto Graph', href: '/graph?app=APP-PAY' },
      ],
    }
  }

  if (s.includes('first') || s.includes('migrate') || s.includes('priorit')) {
    return {
      text: 'Recommended migration order, based on risk score, HNDL exposure and migration complexity:',
      bullets: APP_RISKS.slice(0, 5).map((a, i) => `${i + 1}. ${a.app.name} - score ${a.score}${a.hndl ? ', HNDL-relevant' : ''}, ${a.app.migrationComplexity.toLowerCase()} complexity`),
      links: [
        { label: 'Open risk prioritization', href: '/risk' },
        { label: 'Open migration planner', href: '/migration' },
      ],
    }
  }

  if (s.includes('summary') || s.includes('executive') || s.includes('board')) {
    return {
      text: `Executive summary: ${sum.vulnerable} of ${sum.total} discovered cryptographic assets (${Math.round((sum.vulnerable / sum.total) * 100)}%) are quantum-vulnerable. Enterprise PQC readiness is ${sum.readiness}%. ${sum.criticalApps} applications are rated critical, and ${sum.hndl} assets are exposed to harvest-now-decrypt-later risk.`,
      bullets: [
        `${REMEDIATION.filter((r) => r.status !== 'Resolved').length} remediation items open, ${REMEDIATION.filter((r) => r.status === 'Resolved').length} resolved`,
        `${sum.expiring90} certificates expire within 90 days`,
        `${sum.unmapped} assets have no confirmed application owner`,
        'Mobile Banking API hybrid PQC pilot (X25519MLKEM768) is 88% rolled out',
      ],
      links: [{ label: 'Generate executive report', href: '/reports' }],
    }
  }

  if (s.includes('exposed') || s.includes('risk') || s.includes('application')) {
    return {
      text: 'Applications ranked by quantum risk exposure:',
      bullets: APP_RISKS.slice(0, 6).map((a) => `${a.app.name} - ${a.score}/100 (${a.severity}), ${a.vulnerable}/${a.assets.length} vulnerable assets`),
      links: [{ label: 'Open risk prioritization', href: '/risk' }],
    }
  }

  return {
    text: 'I can answer questions about the CryptoBOM, risk scores, certificates, migration priorities and remediation status. Try one of the suggested prompts.',
  }
}
