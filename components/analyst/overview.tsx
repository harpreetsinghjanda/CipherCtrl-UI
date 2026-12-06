'use client'

import { useContext, useState } from 'react'
import Link from 'next/link'
import { Boxes, CalendarClock, Gauge, ShieldAlert, Timer, TriangleAlert } from 'lucide-react'
import { KpiCard, Meter, PageHeader } from '@/components/shared/page-header'
import { SeverityBadge, StatusBadge } from '@/components/shared/badges'
import { normalizeAssetId } from '@/apps/bff/src/asset-id'
import { Access, useRead } from '@/lib/analyst-api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Demo, Panel, ReadStatus, linkClass } from './shared'
import { InventoryTrend, RankedAlgorithms, ReadinessTrend, RiskDistribution, type OverviewHistoryPoint } from './overview-charts'

interface RankedApplication {
  id: string
  name: string
  business_unit: string | null
  assessed_assets: number | null
  vulnerable_assets: number | null
  hndl: boolean | null
  readiness: number | null
  risk_score: number | null
  severity: string | null
}

interface RiskAsset {
  id: string
  name: string
  application: string | null
  severity: string | null
  risk_score: number | null
  top_use: { name: string; key_size: number | null } | null
}

interface RecentRun {
  id: string
  source_name: string
  status: string
  scope: string | null
  started_at: string
  resources_succeeded: number | null
  assets_created: number | null
}

interface OptionalRows<T> {
  status: 'available' | 'unavailable'
  data?: T[]
}

interface Summary {
  workspace?: string
  environment?: string
  crypto_assets?: number | null
  assessed_assets?: number | null
  quantum_filter_available?: boolean
  quantum_vulnerable_assets?: number | null
  certificates_expiring_within_90_days?: number | null
  pqc_readiness_score?: number | null
  hndl_exposed_assets?: number | null
  hndl_expiry_window_days?: number | null
  applications?: number | null
  critical_applications?: number | null
  orphans?: number | null
  open_findings?: number | null
  assets_by_risk?: Record<string, number> | null
  findings_by_severity?: Record<string, number> | null
  inventory_by_quantum_status?: { quantum_status: string; asset_count: number }[] | null
  algorithms_in_use?: { algorithm_name: string; asset_count: number | null; quantum_vulnerable: boolean | null }[] | null
  expiring_certificates?: { asset_id: string; name: string; expires_at: string | null; key_algorithm?: string | null; application?: string | null; days_left?: number | null }[] | null
  details?: {
    history?: OptionalRows<OverviewHistoryPoint>
    applications?: OptionalRows<RankedApplication>
    assets?: OptionalRows<RiskAsset>
    runs?: OptionalRows<RecentRun>
  }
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

const statusColors: Record<string, string> = {
  vulnerable: 'h-full bg-critical', resistant: 'h-full bg-success', review: 'h-full bg-warning',
  critical: 'h-full bg-critical', high: 'h-full bg-warning', medium: 'h-full bg-primary', low: 'h-full bg-success',
}

function relativeTime(value: string) {
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return undefined
  const delta = timestamp - Date.now()
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86_400_000], ['hour', 3_600_000], ['minute', 60_000]]
  const [unit, scale] = units.find(([, size]) => Math.abs(delta) >= size) ?? (['minute', 60_000] as const)
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(Math.round(delta / scale), unit)
}

function ChangeHint({ points }: { points?: OverviewHistoryPoint[] }) {
  const valid = (points ?? []).filter(point => point.readiness !== null)
  if (valid.length < 2) return <span>Change unavailable</span>
  const first = valid[0]
  const last = valid[valid.length - 1]
  const days = (Date.parse(last.date) - Date.parse(first.date)) / 86_400_000
  if (!Number.isFinite(days) || days < 60) return <span>Change unavailable</span>
  const change = last.readiness! - first.readiness!
  return <span>{change > 0 ? '+' : ''}{change} points over {Math.round(days)} days</span>
}

function RankedApplications({ applications, inventoryHref }: { applications?: OptionalRows<RankedApplication>; inventoryHref?: string }) {
  if (applications?.status !== 'available' || !applications.data) return <p role="status">Application risk data unavailable.</p>
  if (!applications.data.length) return <p role="status">No application risk data reported.</p>
  return <ol className="divide-y">{applications.data.map(application => {
    const severity = (['critical', 'high', 'medium', 'low'] as const).find(value => value === application.severity) ?? 'low'
    const body = (
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:gap-3">
        <div className="flex min-w-0 flex-col break-words">
          <span className="font-medium">{application.name}</span>
          <span className="break-words text-xs text-muted-foreground">{application.business_unit ?? 'Business unit unavailable'} · {application.vulnerable_assets ?? '—'} / {application.assessed_assets ?? '—'} vulnerable / assessed · {application.hndl === null ? 'HNDL unavailable' : application.hndl ? 'HNDL exposed' : 'No HNDL exposure reported'} · {application.readiness == null ? 'Readiness unavailable' : `${application.readiness}% readiness`}</span>
        </div>
        {application.readiness != null && <div className="flex w-12 flex-col gap-1 sm:w-20">
          <span className="text-[11px] text-muted-foreground">{application.readiness}%</span>
          <Meter value={application.readiness} tone="success" />
        </div>}
        <span className="col-start-3"><SeverityBadge severity={severity} score={application.risk_score ?? undefined} /></span>
      </div>
    )
    const href = inventoryHref ? `${inventoryHref}?application=${encodeURIComponent(application.name)}` : undefined
    return <li key={application.id} className="text-sm">
      {href ? <Link className="block rounded-md py-3 text-left hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring" href={href}>{body}</Link> : <div className="py-3">{body}</div>}
    </li>
  })}</ol>
}

function TopRiskAssets({ section, assets }: { section?: string; assets?: OptionalRows<RiskAsset> }) {
  if (assets?.status !== 'available' || !assets.data) return <p role="status">Top-risk assets unavailable.</p>
  if (!assets.data.length) return <p role="status">No top-risk assets reported.</p>
  return <ol className="divide-y">{assets.data.map(asset => {
        const severity = (['critical', 'high', 'medium', 'low'] as const).find(value => value === asset.severity) ?? 'low'

    const name = section && normalizeAssetId(asset.id)
      ? <Link className={linkClass} href={`${section}/${asset.id}`}>{asset.name}</Link> : asset.name
    return <li key={asset.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
      <div className="min-w-0"><p className="break-words font-medium">{name}</p><p className="text-xs text-muted-foreground">{asset.application ?? 'Application unavailable'} · {asset.top_use ? `${asset.top_use.name}${asset.top_use.key_size ? ` · ${asset.top_use.key_size}-bit` : ''}` : 'Algorithm use unavailable'}</p></div>
      <SeverityBadge severity={severity} score={asset.risk_score ?? undefined} />
    </li>
  })}</ol>
}

function RecentActivity({ runs, scansHref }: { runs?: OptionalRows<RecentRun>; scansHref?: string }) {
  if (runs?.status !== 'available' || !runs.data) return <p role="status">Recent discovery activity unavailable.</p>
  if (!runs.data.length) return <p role="status">No recent discovery activity reported.</p>
  return <><ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{runs.data.map(run => <li key={run.id} className="flex flex-col gap-1 rounded-lg border p-3">
    <div className="fflex items-center justify-between gap-2">
      <span className="text-sm font-medium">{run.source_name}</span>
      <span className=" justify-right" > <StatusBadge status={run.status} /></span>
    </div>
    <span className="truncate text-xs text-muted-foreground">{run.scope ?? 'Scope unavailable'} · {run.resources_succeeded == null ? 'Processed records unavailable' : `${run.resources_succeeded} processed records`}{run.assets_created === null ? '' : ` · ${run.assets_created} new assets`}</span>
    <time className="text-xs text-muted-foreground" dateTime={run.started_at}
      aria-label={Number.isFinite(Date.parse(run.started_at)) ? `Started ${new Date(run.started_at).toISOString()}` : 'Start time unavailable'}
      title={Number.isFinite(Date.parse(run.started_at)) ? new Date(run.started_at).toISOString() : undefined}>{relativeTime(run.started_at) ?? 'Time unavailable'}</time>
  </li>)}</ul></>
}

export function Overview() {
  const result = useRead<Summary>('overview')
  const { can } = useContext(Access)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const data = result.data
  const inventory = can('cryptobom') ? '/cryptobom' : undefined
  const reports = can('reports') ? '/reports' : undefined
  const discovery = can('discovery') ? '/discovery/overview' : undefined
  const value = (metric: number | null | undefined) => metric ?? 'Unavailable'
  const history = data?.details?.history
  const historyPoints = history?.status === 'available' ? history.data : undefined
  const expiryRows = data?.expiring_certificates

  return <>
    <Dialog open={summaryOpen} onOpenChange={setSummaryOpen}>
    <PageHeader title="Post-quantum readiness overview" description={data?.workspace ? `Cryptographic posture and migration readiness for ${data.workspace}.` : 'Review cryptographic posture and post-quantum readiness across the current workspace.'}
      actions={<>
        <DialogTrigger render={<Button variant="outline" disabled={!data}>Summarize posture</Button>} />
        {reports && <Link className="inline-flex h-8 items-center rounded-lg border px-2.5 text-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" href={reports}>Executive report</Link>}
        {discovery && <Link className="inline-flex h-8 items-center rounded-lg border px-2.5 text-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" href={discovery}>Discovery Center</Link>}
      </>} />
      {data && <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Posture summary</DialogTitle><DialogDescription>Summary of the current authorized workspace data.</DialogDescription></DialogHeader>
        <PostureSummaryContent data={data} />
      </DialogContent>}
    </Dialog>
    <ReadStatus {...result} />
    {data && <>
      <Demo enabled={data.demo} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard label="PQC readiness" value={data.pqc_readiness_score == null ? 'Unavailable' : `${data.pqc_readiness_score}%`} hint={<ChangeHint points={historyPoints} />} href={reports} icon={Gauge} />
        <KpiCard label="Cryptographic assets" value={value(data.crypto_assets)} href={inventory} icon={Boxes} />
        <KpiCard label="Quantum-vulnerable" value={value(data.quantum_vulnerable_assets)} hint={data.quantum_vulnerable_assets == null ? 'Vulnerable share unavailable; count not reported' : data.assessed_assets == null || data.assessed_assets === 0 ? 'Share unavailable; no assessed-asset denominator' : `${Math.round(data.quantum_vulnerable_assets / data.assessed_assets * 100)}% of ${data.assessed_assets} assessed assets`} href={inventory ? inventory + '?quantum=vulnerable' : undefined} icon={ShieldAlert} tone="critical" />
        <KpiCard label="Critical applications" value={value(data.critical_applications)} hint={data.applications == null ? 'Applications assessed at score 80 or higher' : `of ${data.applications} applications · score 80+`} icon={TriangleAlert} tone="warning" />
        <KpiCard label="HNDL-exposed assets" value={value(data.hndl_exposed_assets)} hint="Long-lived confidential data with quantum-exposed key exchange" href={reports} icon={Timer} />
        <KpiCard label="Certs expiring in 90 days" value={value(data.certificates_expiring_within_90_days)} hint="Includes expired active certificates" href={inventory && inventory + '?type=certificate'} icon={CalendarClock} tone="warning" />
        <KpiCard label="Unmapped assets" value={value(data.orphans)} hint="Assets with no asset link" icon={Boxes} />
        <KpiCard label="Open remediation" value={value(data.open_findings ?? (data.findings_by_severity ? Object.values(data.findings_by_severity).reduce((sum, count) => sum + count, 0) : null))} hint="Open findings reported by the workspace" icon={ShieldAlert} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Inventory by quantum status"><InventoryTrend status={history?.status} points={historyPoints} /></Panel>
        <Panel title="PQC readiness trend"><ReadinessTrend status={history?.status} points={historyPoints} /></Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Risk distribution"><RiskDistribution counts={data.assets_by_risk} /></Panel>
        <Panel title="Algorithms in use"><RankedAlgorithms algorithms={data.algorithms_in_use} /></Panel>
        <Panel title="Expiring certificates"><figcaption className="text-sm text-muted-foreground">Next 90 days</figcaption>
          {!expiryRows ? <p>Unavailable</p> : !expiryRows.length ? <p>None reported.</p> :
          <ul className="divide-y">{expiryRows.slice(0, 5).map(cert => {
            const days = cert.days_left ?? (() => {
              const time = Date.parse(cert.expires_at ?? '')
              return Number.isFinite(time) ? Math.floor(time / 86_400_000) - Math.floor(Date.now() / 86_400_000) : null
            })()
            const content = <><span className="min-w-0 text-left"><span className="block break-words font-medium">{cert.name}</span><span className="block break-words text-xs text-muted-foreground">{[cert.key_algorithm ?? 'Algorithm unavailable', cert.application ?? 'Application unavailable'].join(' · ')}</span></span>
              {days === null ? <StatusBadge status="—" tone="muted" /> : <StatusBadge status={`${days}d`} tone={days <= 30 ? 'critical' : 'warning'} />}</>
            return <li key={cert.asset_id} className="py-2 text-sm">
              {inventory && normalizeAssetId(cert.asset_id) ? <Link className={`${linkClass} flex w-full items-center justify-between gap-3`} href={inventory + '/' + cert.asset_id + '?type=certificate'}>{content}</Link> : <div className="flex w-full items-center justify-between gap-3">{content}</div>}
            </li>
          })}</ul>}
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Highest-risk applications"><RankedApplications applications={data.details?.applications} inventoryHref={inventory} /></Panel>
        <Panel title="Top-risk assets"><TopRiskAssets section={inventory} assets={data.details?.assets} /></Panel>
        <Panel title="Migration programme"><p className="text-sm text-muted-foreground">Project phases and progress are unavailable because this workspace does not provide an authoritative migration programme feed.</p></Panel>
      </div>
      <Panel title="Recent discovery activity" action={
        <Button variant="ghost" size="sm" render={<Link href="/discovery" />} nativeButton={false}>
          Discovery Center
        </Button>
      }>
        <RecentActivity runs={data.details?.runs} scansHref={discovery ? '/discovery/scans' : undefined} />
      </Panel>
    </>}
  </>
}

function PostureSummaryContent({ data }: { data: Summary }) {
  const assessed = data.assessed_assets
  const vulnerable = data.quantum_vulnerable_assets
  const share = assessed && vulnerable != null ? `${Math.round(vulnerable / assessed * 100)}% of assessed assets` : 'percentage unavailable'
  return <ul className="list-disc space-y-2 pl-5 text-sm">
    <li>PQC readiness is {data.pqc_readiness_score == null ? 'unavailable' : `${data.pqc_readiness_score}%`}.</li>
    <li>{vulnerable ?? 'An unavailable number of'} assets are quantum-vulnerable ({share}).</li>
    <li>{data.critical_applications ?? 'An unavailable number of'} critical applications; threshold is a reported risk score of 80 or higher.</li>
    <li>{data.hndl_exposed_assets ?? 'An unavailable number of'} assets are reported as exposed to harvest-now-decrypt-later risk.</li>
    <li>{data.open_findings ?? 'An unavailable number of'} open findings and {data.orphans ?? 'an unavailable number of'} unmapped assets are reported.</li>
  </ul>
}
