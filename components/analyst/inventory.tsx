'use client'

import { useEffect, useRef, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { PageHeader } from '@/components/shared/page-header'
import { normalizeAssetId } from '@/apps/bff/src/asset-id'
import { useRead } from '@/lib/analyst-api'
import { Demo, GridTable, Pagination, ReadStatus, controlClass, linkClass, readPage, tabsClass, utc } from './shared'

export interface Asset {
  id: string
  name: string
  type: string
  state: string
  application: string
  algorithms?: string[]
  environment?: string
  last_seen?: string
  source?: string
  quantum?: string
  risk_score?: number
  discovery?: Record<string, string>
  observation_id?: string
}

export interface AssetPage {
  items: Asset[]
  total: number
  rowKind?: 'observation' | 'algorithm'
  demo?: boolean
}

interface FilterOptions { type: string[] | null; application: string[] | null; quantum: string[]; demo?: boolean }
interface ApplicationRisk {
  id: string; name: string; business_unit: string | null; risk_score: number | null; severity: string | null
  assessed_assets: number | null; vulnerable_assets: number | null; hndl: boolean | null; readiness: number | null
}
interface ApplicationRiskPage { total: number; items: ApplicationRisk[]; demo?: boolean }

interface Detail {
  id: string
  name: string
  type: string
  state: string
  owner: string
  environment: string
  data_class: string
  first_seen: string
  last_seen: string
  algorithms: { role: string; algorithm: string | null; kind: string | null; key_size: number | null }[]
  links: { kind: string; direction: string; other_id: string; other_name: string; other_type: string }[]
  findings: { id: string; algorithm_name: string; severity: string; state: string; policy: string }[]
}

const columns = ['Asset / ID', 'Type', 'Application', 'State', 'Algorithm', 'Quantum', 'Source', 'Environment', 'Last seen', 'Risk']
const keys = ['q', 'type', 'application', 'quantum'] as const
const quantumValues = ['weak', 'vulnerable', 'review', 'hybrid', 'resistant']
const typeLabels: Record<string, string> = { ALGO: 'Algorithms', key: 'Key', key_pair: 'Key pair', kms_key: 'KMS key', certificate: 'Certificate', library: 'Library', tls_endpoint: 'TLS endpoint', endpoint: 'Endpoint', service: 'Service' }
const inventoryTabs: { label: string; type?: string; view?: string }[] = [
  { label: 'All assets', type: '' }, { label: 'Applications', view: 'applications' }, { label: 'Algorithms', type: 'ALGO' },
  { label: 'Keys', type: 'key' }, { label: 'Certificates', type: 'certificate' }, { label: 'Libraries', type: 'library' },
  { label: 'Protocols', type: 'protocol' }, { label: 'Endpoints', type: 'tls_endpoint' }, { label: 'Third-party', type: 'third-party' },
  { label: 'Unmapped', view: 'unmapped' }, { label: 'Asset history', view: 'history' },
]

function href(path: string, query: URLSearchParams) {
  return path + (query.size ? '?' + query.toString() : '')
}

export function Inventory({ children }: { children: ReactNode }) {
  const staticExport = process.env.NEXT_PUBLIC_STATIC_EXPORT === '1'
  const pathname = usePathname()
  const source = useSearchParams()
  const router = useRouter()
  const { limit, offset } = readPage(source)
  const rawView = source.getAll('view').length === 1 ? source.get('view') : null
  const activeView = ['applications', 'unmapped', 'history'].includes(rawView ?? '') ? rawView : null
  const assetId = pathname.split('/')[2]
  const selectedRow = useRef<{ id: string; returnTo: string } | null>(null)
  const previousSheet = useRef<string | undefined>(undefined)
  const container = useRef<HTMLDivElement>(null)
  const filterOptions = useRead<FilterOptions>('assets/options')
  const query = new URLSearchParams()
  for (const key of keys) {
    const values = source.getAll(key)
    if (values.length === 1 && values[0].trim() && values[0].length <= 200 &&
      (key !== 'quantum' || quantumValues.includes(values[0]))) query.set(key, values[0].trim())
  }
  const api = new URLSearchParams(query)
  api.set('limit', String(limit))
  api.set('offset', String(offset))
  const list = useRead<AssetPage>(activeView ? null : 'assets?' + api)
  const appApi = new URLSearchParams({ limit: String(limit), offset: String(offset) })
  const applications = useRead<ApplicationRiskPage>(activeView === 'applications' ? 'risk/applications?' + appApi : null)
  if (limit !== 10) query.set('limit', String(limit))
  if (offset) query.set('offset', String(offset))
  const base = href('/cryptobom', query)

  useEffect(() => {
    if (assetId) {
      previousSheet.current = assetId
    } else if (previousSheet.current && !list.loading) {
      const id = previousSheet.current
      const row = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-asset-id]')).find(link => link.dataset.assetId === id)
      ;(row ?? container.current)?.focus()
      previousSheet.current = undefined
      selectedRow.current = null
    }
  }, [assetId, list.loading])

  function update(values: Record<string, string>) {
    const next = new URLSearchParams(query)
    if (activeView) next.set('view', activeView)
    next.delete('offset')
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    return href('/cryptobom', next)
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const target = update(Object.fromEntries(keys.map(key => [key, String(form.get(key) ?? '').trim()])))
    if (target === base) list.reload()
    else router.push(target)
  }

  function tabHref(tab: typeof inventoryTabs[number]) {
    const next = new URLSearchParams()
    if (tab.type) next.set('type', tab.type)
    if (tab.view) next.set('view', tab.view)
    return href('/cryptobom', next)
  }

  const typeOptions = filterOptions.data?.type
  const applicationOptions = filterOptions.data?.application
  function openAsset(id: string) {
    selectedRow.current = { id, returnTo: base }
    const target = href('/cryptobom/' + id, query)
    if (staticExport) window.history.pushState(null, '', target)
    else router.push(target)
  }

  const rowKind = list.data?.rowKind
  const rowName = rowKind === 'observation' ? 'observations' : rowKind === 'algorithm' ? 'algorithm groups' : 'assets'
  const rows = list.data?.items.map(asset => ({
    id: asset.observation_id ?? asset.id,
    open: rowKind === 'algorithm' ? undefined : () => openAsset(asset.id),
    cells: [
      rowKind === 'algorithm' ? asset.name : <Link key={asset.id} data-asset-id={asset.id} className={linkClass} href={href('/cryptobom/' + asset.id, query)} prefetch={staticExport ? false : undefined}
        onNavigate={event => {
          if (staticExport) {
            event.preventDefault()
            openAsset(asset.id)
          } else {
            selectedRow.current = { id: asset.id, returnTo: base }
          }
        }}>
        {asset.name}<span className="block font-mono text-xs text-muted-foreground" title={asset.id}><span aria-hidden>{asset.id.length > 12 ? asset.id.slice(0, 8) + '…' : asset.id}</span><span className="sr-only">{asset.id}</span></span>
      </Link>,
      typeLabels[asset.type] ?? asset.type, asset.application, <Badge key="state" variant="outline">{asset.state}</Badge>,
      asset.algorithms?.join(', '), asset.quantum, asset.source ?? 'Unavailable', asset.environment, asset.last_seen && utc(asset.last_seen), asset.risk_score,
    ],
  })) ?? []

  return <>
    <div ref={container} tabIndex={-1}><PageHeader title="CryptoBOM" description="Search and filter the cryptographic asset inventory." /></div>
    <nav className={tabsClass + ' min-w-0 flex-nowrap overflow-x-auto whitespace-nowrap'} aria-label="CryptoBOM views">{inventoryTabs.map(tab => {
      const active = tab.view ? activeView === tab.view : !activeView && (query.get('type') ?? '') === (tab.type ?? '')
      return <Link key={tab.label} href={tabHref(tab)} aria-current={active ? 'page' : undefined}
        className="rounded-md px-3 py-1.5 text-sm aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground">{tab.label}</Link>
    })}</nav>
    {activeView === 'unmapped' && <section className="rounded-lg border p-4" aria-labelledby="unmapped-title">
      <h2 id="unmapped-title" className="font-semibold">Unmapped assets</h2>
      <p className="mt-1 text-sm text-muted-foreground">The Platform API does not currently provide a paged unmapped-assets read. This view will appear when that contract is available.</p>
    </section>}
    {activeView === 'history' && <section className="rounded-lg border p-4" aria-labelledby="history-title">
      <h2 id="history-title" className="font-semibold">Asset history</h2>
      <p className="mt-1 text-sm text-muted-foreground">The Platform API does not currently provide asset discovery history. This view will appear when that contract is available.</p>
    </section>}
    {activeView === 'applications' && <section className="space-y-3" aria-labelledby="application-inventory-title">
      <div><h2 id="application-inventory-title" className="font-semibold">Applications</h2><p className="text-sm text-muted-foreground">Applications with current risk assessment data.</p></div>
      <ReadStatus {...applications} />
      {applications.data && <>
        <Demo enabled={applications.data.demo} />
        <p className="text-sm text-muted-foreground">Showing {applications.data.items.length ? offset + 1 : 0}–{offset + applications.data.items.length} of {applications.data.total} applications.</p>
        <GridTable label="CryptoBOM applications" columns={['Application', 'Business unit', 'Risk score', 'Severity', 'Assessed assets', 'Vulnerable assets', 'HNDL', 'Readiness']} rows={applications.data.items.map(app => ({
          id: app.id, cells: [app.name, app.business_unit ?? 'Unavailable', app.risk_score ?? 'Unavailable', app.severity ?? 'Unavailable',
            app.assessed_assets ?? 'Unavailable', app.vulnerable_assets ?? 'Unavailable', app.hndl === null ? 'Unavailable' : app.hndl ? 'Yes' : 'No',
            app.readiness === null ? 'Unavailable' : `${app.readiness}%`],
        }))} />
        <Pagination offset={offset} limit={limit} next={offset + applications.data.items.length < applications.data.total} href={next => {
          const params = new URLSearchParams({ view: 'applications' })
          if (next) params.set('offset', String(next))
          if (limit !== 10) params.set('limit', String(limit))
          return href('/cryptobom', params)
        }} />
      </>}
    </section>}
    {!activeView && <>
    <form key={base} className="flex flex-wrap items-end gap-3" onSubmit={apply}>
      <label className="grid gap-1 text-sm">Search assets<Input type="search" name="q" maxLength={200} defaultValue={query.get('q') ?? ''} placeholder="Asset name or ID" /></label>
      <label className="grid max-w-full gap-1 text-sm">Type
        <select name="type" aria-label="Type" className={controlClass} defaultValue={query.get('type') ?? ''}><option value="">All types</option>
          {Array.from(new Set([...(typeOptions ?? []), ...(query.get('type') ? [query.get('type')!] : [])])).map(value => <option key={value} value={value}>{typeLabels[value] ?? value}</option>)}
        </select>
      </label>
      <label className="grid max-w-full gap-1 text-sm">Application
        {applicationOptions ? <select name="application" aria-label="Application" className={controlClass} defaultValue={query.get('application') ?? ''}><option value="">All applications</option>
          {Array.from(new Set([...applicationOptions, ...(query.get('application') ? [query.get('application')!] : [])])).map(value => <option key={value} value={value}>{value}</option>)}
        </select> : <Input type="search" name="application" aria-label="Application name" maxLength={200} defaultValue={query.get('application') ?? ''} placeholder="Application name" />}
      </label>
      <label className="grid max-w-full gap-1 text-sm">Quantum status
        <select name="quantum" aria-label="Quantum status" className={controlClass} defaultValue={query.get('quantum') ?? ''}><option value="">All statuses</option>
          {(filterOptions.data?.quantum ?? quantumValues).map(value => <option key={value} value={value}>{value === 'vulnerable' ? 'Quantum vulnerable (weak + vulnerable)' : value}</option>)}
        </select>
      </label>
      <Button type="submit">Apply</Button>
      <Button variant="outline" type="button" onClick={event => {
        const form = event.currentTarget.form
        if (form) for (const control of Array.from(form.elements)) {
          if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) control.value = ''
        }
        const target = update({ q: '', type: '', application: '', quantum: '' })
        if (target === base) list.reload()
        else router.push(target)
      }}>Clear</Button>
      <Button variant="outline" type="button" onClick={list.reload}>Reload</Button>
    </form>
      <ReadStatus {...list} />
    <ReadStatus {...filterOptions} />
    {!filterOptions.loading && filterOptions.data?.type === null && <p role="status" className="text-sm text-muted-foreground">Asset type filters are unavailable; showing the supported views.</p>}
    {!filterOptions.loading && filterOptions.data?.application === null && <p role="status" className="text-sm text-muted-foreground">Application choices are unavailable; enter an application name to filter.</p>}
    <Demo enabled={list.data?.demo} />
    <Demo enabled={filterOptions.data?.demo} />
    </>}
    {!activeView && list.data && <>
      <p role="status" className="text-sm text-muted-foreground">{rows.length ? `Showing ${offset + 1}–${offset + rows.length} of ${list.data?.total} ${rowName}` : `No ${rowName} reported for this view.`}</p>
      <GridTable label="CryptoBOM assets" columns={columns} rows={rows} />
      <Pagination offset={offset} limit={limit} next={offset + limit < (list.data?.total ?? 0)} href={next => {
        const params = new URLSearchParams(query)
        if (next) params.set('offset', String(next))
        else params.delete('offset')
        return href('/cryptobom', params)
      }} />
    </>}
    {children}
    {assetId && <AssetSheet id={assetId} close={() => {
      if (selectedRow.current?.id === assetId && selectedRow.current.returnTo === base) router.back()
      else if (staticExport) window.history.replaceState(null, '', base)
      else router.replace(base)
    }} />}
  </>
}

function AssetSheet({ id, close }: { id: string; close: () => void }) {
  const result = useRead<Detail>(normalizeAssetId(id) ? 'assets/' + id : null)
  const asset = result.data
  const groups: { title: string; columns: string[]; rows: ReactNode[][] }[] = asset ? [
    { title: 'Algorithm uses', columns: ['Role', 'Algorithm', 'Kind', 'Key size'], rows: asset.algorithms.map(item => [item.role, item.algorithm, item.kind, item.key_size]) },
    { title: 'Links', columns: ['Kind', 'Direction', 'Name', 'Type', 'ID'], rows: asset.links.map(item => [item.kind, item.direction, item.other_name, item.other_type, item.other_id]) },
    { title: 'Findings', columns: ['Algorithm', 'Severity', 'State', 'Policy', 'ID'], rows: asset.findings.map(item => [item.algorithm_name, item.severity, item.state, item.policy, item.id]) },
  ] : []

  return <Sheet open onOpenChange={open => { if (!open) close() }}>
    <SheetContent className="data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
      <SheetHeader className="border-b pr-12"><SheetTitle className="text-xl">{asset?.name ?? 'Asset details'}</SheetTitle>
        {asset && <p className="break-all font-mono text-xs text-muted-foreground">{asset.id}</p>}
      </SheetHeader>
      <div className="space-y-5 overflow-y-auto px-4 pb-5">
        {!normalizeAssetId(id) || result.error === 404 ? <p role="status">Asset not found.</p> : <ReadStatus {...result} />}
        {asset && <>
          <dl className="grid grid-cols-2 gap-4">{Object.entries({
            Type: typeLabels[asset.type] ?? asset.type, State: asset.state, Owner: asset.owner, Environment: asset.environment,
            'Data class': asset.data_class, 'First seen': utc(asset.first_seen), 'Last seen': utc(asset.last_seen),
          }).map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value || 'Unavailable'}</dd></div>)}</dl>
          {groups.map(group => <section className="space-y-2 border-t pt-4" key={group.title}>
            <h2 className="font-semibold">{group.title}</h2>
            {group.rows.length ? <GridTable label={group.title} columns={group.columns} rows={group.rows.map((cells, index) => ({ id: String(index), cells }))} /> : <p className="text-muted-foreground">None reported.</p>}
          </section>)}
        </>}
      </div>
    </SheetContent>
  </Sheet>
}

