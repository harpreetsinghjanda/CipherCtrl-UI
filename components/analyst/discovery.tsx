'use client'

import { useContext, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/shared/badges'
import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { KpiCard, PageHeader } from '@/components/shared/page-header'
import { Access, useRead } from '@/lib/analyst-api'
import type { Asset, AssetPage } from './inventory'
import { Demo, GridTable, Pagination, Panel, ReadStatus, readPage, tabsClass, utc } from './shared'
import { DiscoveryCorrelations } from './discovery-correlations'

const surfaces = [
  { key: 'code', label: 'Code', description: 'Cryptographic API use detected in repositories', columns: ['Repository', 'Location', 'API', 'Algorithm', 'Language', 'Method', 'Application', 'Quantum', 'Confidence'] },
  { key: 'network', label: 'Network', description: 'TLS and SSH endpoints reported by discovery sources', columns: ['Endpoint', 'TLS version', 'Protocol', 'Cipher suite', 'Key exchange', 'Key exchange group', 'Key exchange status', 'Signature', 'Certificate key', 'Application', 'Quantum'] },
  { key: 'iam', label: 'IAM', description: 'Identity providers and integrations', columns: ['Integration', 'Provider', 'Protocol', 'Signing', 'Federation', 'Token lifetime', 'Application', 'Quantum'] },
  { key: 'cloud-kms', label: 'Cloud & KMS', description: 'Cloud key resources and reported key properties', columns: ['Resource', 'Key spec', 'Key state', 'Region', 'Rotation', 'HSM', 'Application', 'Quantum'] },
  { key: 'infrastructure', label: 'Infrastructure', description: 'Hosts, libraries and workload cryptography evidence', columns: ['Host / workload', 'Kind', 'OS', 'Library', 'Support', 'Protocols', 'Runtime evidence', 'Application'] },
] as const
const pki = { key: 'pki', label: 'PKI', description: 'Certificate inventory is available in CryptoBOM.' }
const tabs = [{ key: 'overview', label: 'Overview' }, ...surfaces.map(({ key, label }) => ({ key, label })), { key: 'scans', label: 'Scan History' }, { key: 'correlation', label: 'Correlation review' }]

interface RunProgress { stage: string; received: number; handled: number; expected: number | null; percent: number | null }
interface Run {
  id: string; status: string; trigger: string; source_name: string; source_id?: string; surface?: string; role?: string;
  started_at: string; finished_at: string | null; record_count: number; quarantined_count: number; error_count: number;
  scope?: string; method?: string; resources_attempted?: number; resources_succeeded?: number; resources_failed?: number;
  assets_created?: number; assets_updated?: number; duration_seconds?: number | null; complete?: boolean; progress?: RunProgress | null;
}
interface Runs { has_next: boolean; items: Run[] }
interface Card {
  key: string; label: string; status: string; sources: number | null; connectors: number | null;
  resources: number | null; observations: number | null; vulnerable_resources: number | null; last_activity: string | null;
}
interface Summary {
  demo?: boolean
  summary: {
    sources: { status: 'available'; count: number } | { status: 'unavailable' }
    runs: ({ status: 'available'; active: number; sample_size: number; sample_limit: number; truncated: boolean } | { status: 'unavailable' })
    inventory: ({ status: 'available'; resources: number; observations: number } | { status: 'unavailable' })
    correlations: ({ status: 'available'; needs_review: number } | { status: 'unavailable' })
  }
  surfaces: Card[]
}

function displayStatus(value: string) {
  const labels: Record<string, string> = {
    not_connected: 'No configured sources', never_run: 'Never run', running: 'Run in progress', completed: 'Last run completed',
    partial: 'Partial result', failed: 'Last run failed', unavailable: 'Unavailable',
  }
  return labels[value] ?? value.replaceAll('_', ' ')
}

function value(value: number | null) { return value === null ? 'Unavailable' : value.toLocaleString() }

function dateTime(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Unavailable'
  return <time dateTime={value} title={new Date(value).toISOString()}>{utc(value)}</time>
}

function runProgress(progress?: RunProgress | null) {
  if (!progress) return 'Unavailable'
  if (progress.percent !== null) return `${progress.percent}% · ${progress.stage}`
  if (progress.expected !== null) return `${progress.handled} of ${progress.expected} · ${progress.stage}`
  return `${progress.handled} handled; total unknown · ${progress.stage}`
}

function duration(seconds?: number | null) {
  if (seconds == null) return 'Unavailable'
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return remainder ? `${minutes}m ${remainder}s` : `${minutes}m`
}

function primaryLabel(tab: string) {
  if (tab === 'code') return 'Repository'
  if (tab === 'network') return 'Endpoint'
  if (tab === 'iam') return 'Integration'
  if (tab === 'infrastructure') return 'Host / workload'
  return 'Resource'
}

type StatusTone = NonNullable<ComponentProps<typeof StatusBadge>['tone']>

const surfaceTones: Record<string, Partial<Record<string, StatusTone>>> = {
  Quantum: { unavailable:'critical', vulnerable: 'critical', weak: 'warning', review: 'warning', hybrid: 'info', resistant: 'success' },
  Confidence: { high: 'success', medium: 'warning', low: 'critical' },
  HSM: { unavailable:'critical', 'hsm-backed': 'success', hardware: 'success', software: 'muted' },
  Support: { supported: 'success', unsupported: 'critical', 'end of life': 'critical' },
}

const runTones: Partial<Record<string, StatusTone>> = {
  completed: 'success', failed: 'critical', partial: 'warning',
  queued: 'info', running: 'info', processing: 'info',
}

function surfaceValue(asset: Asset, column: string, primary: string) {
  if (column === primary) {
    const name = asset.discovery?.Endpoint ?? asset.name
    return asset.id && asset.id.match(/^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|AST-[0-9]{4,12})$/i)
      ? <Link className="font-medium text-primary underline underline-offset-4" href={`/cryptobom/${asset.id}`}>{name}</Link>
      : name
  }
  if (column === 'Application') return asset.application || 'Unavailable'
  if (column === 'State') return <Badge variant="outline">{asset.state || 'Unavailable'}</Badge>
  const reported = column === 'Quantum' ? asset.discovery?.Quantum ?? asset.quantum : asset.discovery?.[column]
  const status = reported?.trim() || 'Unavailable'
  const tones = surfaceTones[column]
  return tones ? <StatusBadge status={status} tone={tones[status.toLowerCase()] ?? 'muted'} /> : status
}

export function Discovery() {
  const pathname = usePathname()
  const router = useRouter()
  const query = useSearchParams()
  const { can } = useContext(Access)
  const overview = useRead<Summary>('discovery/overview')
  const legacyQuery = new URLSearchParams()
  for (const key of ['limit', 'offset']) {
    const entry = query.get(key)
    if (entry !== null) legacyQuery.set(key, entry)
  }
  const aliases: Record<string, string> = { cloud: 'cloud-kms', 'cloud-kms': 'cloud-kms', 'correlation-review': 'correlation' }
  const legacyTab = query.get('tab')
  const destinationTab = legacyTab ? aliases[legacyTab] ?? (tabs.some(tab => tab.key === legacyTab) ? legacyTab : 'overview') : undefined
  const destination = destinationTab
    ? `/discovery/${destinationTab}${legacyQuery.size ? '?' + legacyQuery : ''}`
    : legacyQuery.size ? '/discovery/scans?' + legacyQuery : '/discovery/overview'
  useEffect(() => {
    if (pathname === '/discovery' && (query.has('tab') || query.has('limit') || query.has('offset'))) router.replace(destination)
    else if (pathname === '/discovery') router.replace('/discovery/overview')
  }, [pathname, query, destination, router])

  const tab = pathname.split('/')[2] ?? 'overview'
  const surface = surfaces.find(item => item.key === tab)
  const { limit, offset } = readPage(query)
  const [filters, setFilters] = useState<Record<string, string>>({})
  const term = filters[tab] ?? ''
  const pageQuery = (start: number) => new URLSearchParams({ limit: String(limit), offset: String(start) }).toString()
  const tableFilter = (surface || tab === 'scans') && (
    <form key={tab + ':' + term} role="search" className="flex flex-wrap items-end gap-2" onSubmit={event => {
      event.preventDefault()
      const search = String(new FormData(event.currentTarget).get('q') ?? '').trim()
      setFilters(previous => ({ ...previous, [tab]: search }))
    }}>
      <label className="grid gap-1 text-sm">
        Filter rows on this page
        <Input type="search" name="q" defaultValue={term} maxLength={200} />
      </label>
      <Button type="submit" variant="outline">Filter</Button>
      <Button type="reset" variant="ghost" onClick={() => setFilters(previous => ({ ...previous, [tab]: '' }))}>
        Clear
      </Button>
    </form>
  )
  const apiQuery = '?' + pageQuery(offset)
  const runs = useRead<Runs>(tab === 'scans' ? 'discovery/runs' + apiQuery : null)
  const assets = useRead<AssetPage>(surface ? 'discovery/' + surface.key + apiQuery : null)
  const needle = term.toLowerCase()
  const matches = (values: unknown[]) => !needle || values.some(value =>
    (typeof value === 'string' || typeof value === 'number') && String(value).toLowerCase().includes(needle))
  const visibleAssets = assets.data?.items.filter(asset => matches([
    asset.name, asset.application, asset.quantum, ...Object.values(asset.discovery ?? {}),
  ])) ?? []
  const visibleRuns = runs.data?.items.filter(run => matches([
    run.source_name, run.id, run.surface, run.role, run.status, displayStatus(run.status), run.trigger,
    run.scope, run.started_at, run.finished_at, duration(run.duration_seconds), runProgress(run.progress),
    run.resources_succeeded ?? run.record_count, run.assets_created, run.quarantined_count, run.error_count,
  ])) ?? []
  const reviewCount = overview.data?.summary.correlations.status === 'available' ? overview.data.summary.correlations.needs_review : undefined
  const navClass = tabsClass + ' min-w-0 flex-nowrap overflow-x-auto whitespace-nowrap'

  return <>
    <PageHeader title="Discovery Center" description="Review cryptographic coverage, configured discovery sources and scan activity."
      actions={<span className="flex items-center gap-2"><Button variant="outline" disabled aria-describedby="new-scan-unavailable">New scan</Button><span id="new-scan-unavailable" className="sr-only">Scan creation requires administrator authorization.</span></span>} />
    <ReadStatus {...overview} />
    {overview.data && <Demo enabled={overview.data.demo} />}
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Discovery summary">
      <KpiCard label="Configured discovery sources" value={overview.data?.summary.sources.status === 'available' ? overview.data.summary.sources.count : 'Unavailable'} hint="Configured sources with discovery role" />
      <KpiCard label="Active in latest 50 runs" value={overview.data?.summary.runs.status === 'available' ? overview.data.summary.runs.active : 'Unavailable'} hint={overview.data?.summary.runs.status === 'available' ? `${overview.data.summary.runs.sample_size} recent runs checked${overview.data.summary.runs.truncated ? '; older runs not counted' : ''}` : 'Run status unavailable'} />
      <KpiCard label="Observed resources" value={overview.data?.summary.inventory.status === 'available' ? overview.data.summary.inventory.resources : 'Unavailable'} hint={overview.data?.summary.inventory.status === 'available' ? `${overview.data.summary.inventory.observations.toLocaleString()} observations in inventory` : 'Inventory counts unavailable'} />
      <KpiCard label="Awaiting correlation review" value={overview.data?.summary.correlations.status === 'available' ? overview.data.summary.correlations.needs_review : 'Unavailable'} hint="Workspace-wide review queue" href="/discovery/correlation" />
    </div>
    <nav aria-label="Discovery views" className={navClass}>{tabs.map(item => <Link key={item.key} href={'/discovery/' + item.key} aria-current={item.key === tab ? 'page' : undefined} className="rounded-md px-3 py-1.5 text-sm aria-[current=page]:bg-primary aria-[current=page]:font-semibold aria-[current=page]:text-primary-foreground">
      {item.label}{item.key === 'correlation' && reviewCount !== undefined && <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-xs text-foreground" aria-label={`${reviewCount} awaiting review`}>{reviewCount}</span>}
    </Link>)}</nav>
    {tab === 'overview' && <section aria-labelledby="connected-sources" className="space-y-3">
      <h2 id="connected-sources" className="font-semibold">Discovery surfaces</h2>
      {overview.data?.surfaces ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{overview.data.surfaces.map(card => {
        const href = '/discovery/' + card.key
        return <Link key={card.key} className="rounded-xl hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" href={href}>
          <Panel title={card.label}>
            <p className="text-sm text-muted-foreground">{surfaces.find(item => item.key === card.key)?.description}</p>
            <Badge variant="outline">{displayStatus(card.status)}</Badge>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div><dt className="text-muted-foreground">Configured sources</dt><dd className="font-medium">{value(card.sources)}</dd></div>
              <div><dt className="text-muted-foreground">Registered connectors</dt><dd className="font-medium">{value(card.connectors)}</dd></div>
              <div><dt className="text-muted-foreground">Resources</dt><dd className="font-medium">{value(card.resources)}</dd></div>
              <div><dt className="text-muted-foreground">Observations</dt><dd className="font-medium">{value(card.observations)}</dd></div>
              <div><dt className="text-muted-foreground">Vulnerable resources</dt><dd className="font-medium">{value(card.vulnerable_resources)}</dd></div>
            </dl>
            <p className="text-xs text-muted-foreground">Last activity: {dateTime(card.last_activity)}</p>
          </Panel>
        </Link>
      })}
        <Panel title={pki.label}><p className="text-sm text-muted-foreground">{pki.description}</p>{can('cryptobom') && <Link className="font-medium text-primary underline underline-offset-4" href="/cryptobom?type=certificate">Open certificate inventory</Link>}</Panel>
      </div> : <p role="status">Discovery surface summary unavailable.</p>}
    </section>}
    {surface && <>
      <h2 className="font-semibold">{surface.label}</h2>
      {tableFilter}
      <ReadStatus {...assets} />
      <Demo enabled={assets.data?.demo} />
      {assets.data && <>
        <p role="status" className="text-sm text-muted-foreground">{term ? `${visibleAssets.length} of ${assets.data.items.length} rows match on this page.` : assets.data.items.length ? `Showing ${offset + 1}–${offset + assets.data.items.length} of ${assets.data.total} ${tab === 'code' || tab === 'iam' || tab === 'infrastructure' ? 'observations' : 'resources'}` : `No ${tab === 'code' || tab === 'iam' || tab === 'infrastructure' ? 'observations' : 'resources'} reported for this view.`}</p>
        <GridTable label={surface.label + ' results'} columns={[...surface.columns]} rows={visibleAssets.map(asset => ({
          id: asset.observation_id ?? asset.id,
          cells: surface.columns.map(column => surfaceValue(asset, column, primaryLabel(tab))),
        }))} />
        <Pagination offset={offset} limit={limit} next={offset + limit < assets.data.total} href={start => '/discovery/' + tab + '?' + pageQuery(start)} />
      </>}
    </>}
    {tab === 'scans' && <>
      <h2 className="font-semibold">Scan History</h2>
      {tableFilter}
      <ReadStatus {...runs} />
      {runs.data && <>
        {term && <p role="status" className="text-sm text-muted-foreground">{visibleRuns.length} of {runs.data.items.length} rows match on this page.</p>}
        {visibleRuns.length ? <GridTable label="Scan history" columns={['Source / run', 'Surface', 'Role', 'Status', 'Trigger', 'Scope', 'Started', 'Finished', 'Duration', 'Progress', 'Processed records', 'New assets', 'Quarantined', 'Errors']}
          rows={visibleRuns.map(run => ({
            id: run.id, cells: [<span key="run"><span className="block font-medium">{run.source_name}</span><span className="font-mono text-xs text-muted-foreground" title={run.id}>{run.id}</span></span>,
              run.surface ?? 'Unavailable', run.role ?? 'Unavailable', <StatusBadge key="status" status={displayStatus(run.status)} tone={runTones[run.status.toLowerCase()] ?? 'muted'} />, run.trigger,
              run.scope || 'Unavailable', dateTime(run.started_at), dateTime(run.finished_at), duration(run.duration_seconds), runProgress(run.progress),
              run.resources_succeeded ?? run.record_count, run.assets_created ?? 'Unavailable', run.quarantined_count, run.error_count],
          }))} /> : <p role="status">{term ? 'No matching scan runs on this page.' : 'No scan runs reported.'}</p>}
        <Pagination offset={offset} limit={limit} next={runs.data.has_next} href={start => '/discovery/scans?' + pageQuery(start)} />
        <p className="text-xs text-muted-foreground">Processed records became or updated assets. Error counts do not include raw rejected-record details.</p>
      </>}
    </>}
    {tab === 'correlation' && <DiscoveryCorrelations />}
  </>
}
