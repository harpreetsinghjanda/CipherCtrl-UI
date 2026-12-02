'use client'

import { useContext } from 'react'
import { Boxes, CalendarClock, Gauge, ShieldAlert, Timer } from 'lucide-react'
import { KpiCard, PageHeader } from '@/components/shared/page-header'
import { Access, useRead } from '@/lib/analyst-api'
import { Demo, Panel, ReadStatus, linkClass, uuid } from './shared'

interface Summary {
  crypto_assets?: number | null
  quantum_filter_available?: boolean
  quantum_vulnerable_assets?: number | null
  certificates_expiring_within_90_days?: number | null
  pqc_readiness_score?: number | null
  hndl_exposed_assets?: number | null
  hndl_expiry_window_days?: number | null
  findings_by_severity?: Record<string, number> | null
  inventory_by_quantum_status?: { quantum_status: string; asset_count: number }[] | null
  algorithms_in_use?: { algorithm_name: string; asset_count: number | null; quantum_vulnerable: boolean | null }[] | null
  expiring_certificates?: { asset_id: string; name: string; expires_at: string | null }[] | null
  demo?: boolean
}

function Bars({ values }: { values?: { label: string; count: number | null; color?: string }[] | null }) {
  if (!values) return <p>Unavailable</p>
  if (!values.length) return <p>None reported.</p>
  const max = Math.max(1, ...values.map(value => value.count ?? 0))
  return <ul className="space-y-3">{values.map(({ label, count, color }) => <li key={label} className="space-y-1">
    <div className="flex justify-between gap-3 text-sm"><span>{label}</span><strong>{count ?? 'Unavailable'}</strong></div>
    {count !== null && <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
      <div className={color ?? 'h-full bg-primary'} style={{ width: (count / max * 100) + '%' }} />
    </div>}
  </li>)}</ul>
}

function expiry(value: string | null) {
  const day = Date.parse(value ?? '')
  if (!Number.isFinite(day)) return 'Expiry unavailable'
  const days = Math.floor(day / 86_400_000) - Math.floor(Date.now() / 86_400_000)
  return days < 0 ? 'Expired' : days === 0 ? 'Expires today' : days === 1 ? '1 day left' : days + ' days left'
}

const statusColors: Record<string, string> = {
  vulnerable: 'h-full bg-critical', resistant: 'h-full bg-success', review: 'h-full bg-warning',
  critical: 'h-full bg-critical', high: 'h-full bg-warning', medium: 'h-full bg-primary', low: 'h-full bg-success',
}

export function Overview() {
  const result = useRead<Summary>('overview')
  const { can } = useContext(Access)
  const data = result.data
  const inventory = can('cryptobom') ? '/cryptobom' : undefined
  const reports = can('reports') ? '/reports' : undefined
  const value = (metric: number | null | undefined) => metric ?? 'Unavailable'

  return <>
    <PageHeader title="Overview" description="Review cryptographic inventory and post-quantum readiness." />
    <ReadStatus {...result} />
    {data && <>
      <Demo enabled={data.demo} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard label="PQC Readiness" value={data.pqc_readiness_score == null ? 'Unavailable' : data.pqc_readiness_score + '%'} href={reports} icon={Gauge} />
        <KpiCard label="Cryptographic assets" value={value(data.crypto_assets)} href={inventory} icon={Boxes} />
        <KpiCard label="Quantum-vulnerable" value={value(data.quantum_vulnerable_assets)} href={inventory && data.quantum_filter_available === true ? inventory + '?quantum=vulnerable' : inventory} icon={ShieldAlert} tone="critical" />
        <KpiCard label="HNDL-exposed assets" value={value(data.hndl_exposed_assets)} hint={data.hndl_expiry_window_days == null ? undefined : data.hndl_expiry_window_days + ' day window'} href={reports} icon={Timer} />
        <KpiCard label="Certs expiring in 90 days" value={value(data.certificates_expiring_within_90_days)} href={inventory && inventory + '?type=certificate'} icon={CalendarClock} tone="warning" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid min-w-0 lg:col-span-2">
          <Panel title="Inventory by quantum status"><Bars values={data.inventory_by_quantum_status?.map(item => ({ label: item.quantum_status, count: item.asset_count, color: statusColors[item.quantum_status.toLowerCase()] }))} /></Panel>
        </div>
        <Panel title="Findings by severity"><Bars values={data.findings_by_severity && Object.entries(data.findings_by_severity).map(([label, count]) => ({ label, count, color: statusColors[label.toLowerCase()] }))} /></Panel>
        <Panel title="Algorithms in use"><Bars values={data.algorithms_in_use?.map(item => ({ label: item.algorithm_name, count: item.asset_count, color: item.quantum_vulnerable === true ? statusColors.vulnerable : item.quantum_vulnerable === false ? statusColors.resistant : undefined }))} /></Panel>
        <Panel title="Expiring certificates">{!data.expiring_certificates ? <p>Unavailable</p> : !data.expiring_certificates.length ? <p>None reported.</p> :
          <ul className="divide-y">{data.expiring_certificates.map(cert => <li key={cert.asset_id} className="flex justify-between gap-3 py-2 text-sm">
            {inventory && uuid.test(cert.asset_id) ? <a className={linkClass} href={inventory + '/' + cert.asset_id + '?type=certificate'}>{cert.name}</a> : <span>{cert.name}</span>}
            <span className="shrink-0">{expiry(cert.expires_at)}</span>
          </li>)}</ul>}
        </Panel>
      </div>
    </>}
  </>
}

