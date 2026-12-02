'use client'

import { useEffect, useRef, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { PageHeader } from '@/components/shared/page-header'
import { useRead } from '@/lib/analyst-api'
import { Demo, GridTable, Pagination, ReadStatus, controlClass, linkClass, readPage, tabsClass, utc, uuid } from './shared'

export interface Asset {
  id: string
  name: string
  type: string
  state: string
  application: string
  algorithms?: string[]
  environment?: string
  last_seen?: string
  quantum?: string
}

export interface AssetPage {
  items: Asset[]
  total: number
  demo?: boolean
  filterOptions?: Record<'type' | 'state' | 'application', string[]>
}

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

const views = [
  ['All assets', '', ''], ['Applications', '', 'applications'], ['Algorithms', 'ALGO', ''], ['Keys', 'key', ''],
  ['Certificates', 'certificate', ''], ['Libraries', 'library', ''], ['Protocols', '', 'protocols'],
  ['Endpoints', 'tls_endpoint', ''], ['Third-Party', '', 'third-party'], ['Unmapped', '', 'unmapped'], ['Asset History', '', 'history'],
]
const placeholderColumns: Record<string, string[]> = {
  applications: ['Application', 'Criticality', 'Data', 'Assets', 'Vulnerable', 'Owner', 'Readiness', 'Risk'],
  protocols: ['Protocol', 'Version', 'Algorithm', 'Application', 'State'],
  'third-party': ['Asset', 'Provider', 'Application', 'Algorithm', 'State'],
  unmapped: ['Asset', 'Type', 'Algorithm', 'Source', 'Last seen'],
  history: ['Time', 'Asset', 'Event', 'Source'],
}
const columns = ['Asset / ID', 'Type', 'Application', 'State', 'Algorithm', 'Quantum', 'Source', 'Environment', 'Last seen', 'Risk']
const keys = ['q', 'type', 'state', 'application', 'quantum'] as const
const quantumValues = ['vulnerable', 'resistant', 'review']
const typeLabels: Record<string, string> = { ALGO: 'Algorithm', key: 'Key', certificate: 'Certificate', library: 'Library', tls_endpoint: 'TLS Endpoint' }

function href(path: string, query: URLSearchParams) {
  return path + (query.size ? '?' + query.toString() : '')
}

export function Inventory({ children }: { children: ReactNode }) {
  const staticExport = process.env.NEXT_PUBLIC_STATIC_EXPORT === '1'
  const pathname = usePathname()
  const source = useSearchParams()
  const router = useRouter()
  const { limit, offset } = readPage(source)
  const view = source.get('view') ?? ''
  const placeholder = Object.hasOwn(placeholderColumns, view)
  const assetId = pathname.split('/')[2]
  const selectedRow = useRef<{ id: string; returnTo: string } | null>(null)
  const previousSheet = useRef<string | undefined>(undefined)
  const container = useRef<HTMLDivElement>(null)
  const capability = useRead<AssetPage>(!placeholder && source.has('quantum') ? 'assets?limit=1&offset=0' : null)
  const query = new URLSearchParams()
  for (const key of keys) {
    const values = source.getAll(key)
    if (values.length === 1 && values[0].trim() && values[0].length <= 200 &&
      (key !== 'quantum' || quantumValues.includes(values[0]))) query.set(key, values[0].trim())
  }
  const api = new URLSearchParams(query)
  if (!capability.data?.filterOptions) api.delete('quantum')
  api.set('limit', String(limit))
  api.set('offset', String(offset))
  const list = useRead<AssetPage>(placeholder || (query.has('quantum') && capability.loading) ? null : 'assets?' + api)
  if (placeholder) query.set('view', view)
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

  const options = list.data?.filterOptions ?? capability.data?.filterOptions
  const preview = Boolean(options)
  const filters = { type: options?.type ?? ['key', 'certificate'], state: options?.state ?? ['active', 'stale'], application: options?.application ?? [], quantum: quantumValues }
  function openAsset(id: string) {
    selectedRow.current = { id, returnTo: base }
    const target = href('/cryptobom/' + id, query)
    if (staticExport) window.history.pushState(null, '', target)
    else router.push(target)
  }

  const rows = list.data?.items.map(asset => ({
    id: asset.id,
    open: () => openAsset(asset.id),
    cells: [
      <Link key={asset.id} data-asset-id={asset.id} className={linkClass} href={href('/cryptobom/' + asset.id, query)} prefetch={staticExport ? false : undefined}
        onNavigate={event => {
          if (staticExport) {
            event.preventDefault()
            openAsset(asset.id)
          } else {
            selectedRow.current = { id: asset.id, returnTo: base }
          }
        }}>
        {asset.name}<span className="block font-mono text-xs text-muted-foreground" title={asset.id}><span aria-hidden>{asset.id.slice(0, 8)}…</span><span className="sr-only">{asset.id}</span></span>
      </Link>,
      typeLabels[asset.type] ?? asset.type, asset.application, <Badge key="state" variant="outline">{asset.state}</Badge>,
      asset.algorithms?.join(', '), asset.quantum, null, asset.environment, asset.last_seen && utc(asset.last_seen), null,
    ],
  })) ?? []

  return <>
    <div ref={container} tabIndex={-1}><PageHeader title="CryptoBOM" description="Search and filter the cryptographic asset inventory." /></div>
    <nav className={tabsClass} aria-label="Inventory views">{views.map(([label, type, key]) => {
      const active = (query.get('type') ?? '') === type && (query.get('view') ?? '') === key
      return <Link key={label} href={update({ type, view: key })} aria-current={active ? 'page' : undefined}
        className="rounded-md px-3 py-1.5 text-sm aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground">{label}</Link>
    })}</nav>
    <form key={base} className="flex flex-wrap items-end gap-3" onSubmit={apply}>
      <label className="grid gap-1 text-sm">Search assets<Input type="search" name="q" maxLength={200} defaultValue={query.get('q') ?? ''} placeholder="Asset name or ID" /></label>
      {(['type', 'state', 'application', ...(preview ? ['quantum'] as const : [])] as const).map(key => {
        const selected = query.get(key) ?? ''
        const choices = Array.from(new Set([...filters[key], ...(selected ? [selected] : [])]))
        return <label key={key} className="grid max-w-full gap-1 text-sm capitalize">{key}
          <select name={key} aria-label={key[0].toUpperCase() + key.slice(1)} className={controlClass} defaultValue={selected}><option value="">All</option>
            {choices.map(value => <option key={value} value={value}>{key === 'type' ? typeLabels[value] ?? value : value}</option>)}
          </select>
        </label>
      })}
      <Button type="submit">Apply</Button>
      <Button variant="outline" type="button" onClick={event => {
        const form = event.currentTarget.form
        if (form) for (const control of Array.from(form.elements)) {
          if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) control.value = ''
        }
        const target = update({ q: '', type: '', state: '', application: '', quantum: '' })
        if (target === base) list.reload()
        else router.push(target)
      }}>Clear</Button>
      <Button variant="outline" type="button" onClick={list.reload}>Reload</Button>
    </form>
    <ReadStatus {...list} />
    <Demo enabled={list.data?.demo} />
    {(list.data || placeholder) && <>
      <p role="status" className="text-sm text-muted-foreground">{rows.length ? `Showing ${offset + 1}–${offset + rows.length} of ${list.data?.total} assets` : 'No assets reported for this view.'}</p>
      <GridTable label="CryptoBOM assets" columns={placeholder ? placeholderColumns[view] : columns} rows={rows} />
      {!placeholder && <Pagination offset={offset} limit={limit} next={offset + limit < (list.data?.total ?? 0)} href={next => {
        const params = new URLSearchParams(query)
        if (next) params.set('offset', String(next))
        else params.delete('offset')
        return href('/cryptobom', params)
      }} />}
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
  const result = useRead<Detail>(uuid.test(id) ? 'assets/' + id : null)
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
        {!uuid.test(id) || result.error === 404 ? <p role="status">Asset not found.</p> : <ReadStatus {...result} />}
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

