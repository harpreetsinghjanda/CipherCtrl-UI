'use client'

import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { normalizeAssetId } from '@/apps/bff/src/asset-id'
import { useRead } from '@/lib/analyst-api'
import { Demo, Panel, Pagination, ReadStatus, controlClass, linkClass, readPage } from './shared'

interface CorrelationRecord { source: string; asset_id: string; label: string }
interface Evidence { type: string; value: string; matched: boolean; detail: string }
interface Correlation {
  id: string
  ref: string
  kind: string
  title: string
  application: string | null
  match_type: string
  confidence: number
  status: string
  records: CorrelationRecord[]
  evidence: Evidence[]
  conflicts: string[]
  duplicates: string[]
  last_seen: string
  decided_at: string | null
}
interface CorrelationPage {
  total: number
  counts: Record<'needs_review' | 'auto_matched' | 'confirmed' | 'rejected', number>
  items: Correlation[]
  demo?: boolean
}

const statuses = ['all', 'needs_review', 'auto_matched', 'confirmed', 'rejected'] as const
const statusLabels: Record<string, string> = {
  all: 'All matches', needs_review: 'Needs review', auto_matched: 'Auto-matched', confirmed: 'Confirmed', rejected: 'Rejected',
}

function displayStatus(value: string) { return statusLabels[value] ?? value.replaceAll('_', ' ') }

export function DiscoveryCorrelations() {
  const search = useSearchParams()
  const router = useRouter()
  const status = statuses.includes(search.get('status') as typeof statuses[number]) ? search.get('status')! : 'needs_review'
  const q = search.get('q') ?? ''
  const kind = search.get('kind') ?? ''
  const matchType = search.get('match_type') ?? ''
  const { limit, offset } = readPage(search)
  const params = new URLSearchParams({ status, limit: String(limit), offset: String(offset) })
  if (q) params.set('q', q)
  if (kind) params.set('kind', kind)
  if (matchType) params.set('match_type', matchType)
  const result = useRead<CorrelationPage>('discovery/correlations?' + params.toString())
  const [selectedId, setSelectedId] = useState<string>()
  const selected = result.data?.items.find(item => item.id === selectedId) ?? result.data?.items[0]

  useEffect(() => { setSelectedId(undefined) }, [params.toString()])

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const next = new URLSearchParams({ status: String(form.get('status') ?? 'needs_review'), limit: String(limit), offset: '0' })
    const searchText = String(form.get('q') ?? '').trim()
    const nextKind = String(form.get('kind') ?? '')
    const nextMatch = String(form.get('match_type') ?? '')
    if (searchText) next.set('q', searchText)
    if (nextKind) next.set('kind', nextKind)
    if (nextMatch) next.set('match_type', nextMatch)
    router.push('/discovery/correlation?' + next)
  }

  function pageHref(nextOffset: number) {
    const next = new URLSearchParams(params)
    next.set('offset', String(nextOffset))
    return '/discovery/correlation?' + next
  }

  return <>
    <h2 className="font-semibold">Correlation review</h2>
    <Demo enabled={result.data?.demo} />
    <form className="flex flex-wrap items-end gap-3" onSubmit={apply}>
      <label className="grid gap-1 text-sm">Status<select name="status" className={controlClass} defaultValue={status}>
        {statuses.map(value => <option key={value} value={value}>{statusLabels[value]}</option>)}
      </select></label>
      <label className="grid gap-1 text-sm">Match kind<select name="kind" className={controlClass} defaultValue={kind}>
        <option value="">All kinds</option>{['identity', 'fingerprint', 'host', 'application', 'rule'].map(value => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <label className="grid gap-1 text-sm">Match strength<select name="match_type" className={controlClass} defaultValue={matchType}>
        <option value="">All strengths</option>{['exact', 'strong', 'weak'].map(value => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <label className="grid min-w-48 gap-1 text-sm">Search title<Input type="search" name="q" maxLength={100} defaultValue={q} /></label>
      <Button type="submit">Apply filters</Button>
    </form>
    <ReadStatus {...result} />
    {result.data && <p role="status" className="text-sm text-muted-foreground">Showing {result.data.items.length ? `${offset + 1}–${offset + result.data.items.length}` : '0'} of {result.data.total} matches. Confidence is a match score, not a probability.</p>}
    {result.data && <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="space-y-3">
        {result.data.items.length ? <ul className="divide-y rounded-lg border bg-card" aria-label="Correlation matches">
          {result.data.items.map(item => <li key={item.id}>
            <button type="button" className={'w-full space-y-1 p-3 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring ' + (selected?.id === item.id ? 'bg-muted/50' : '')}
              aria-pressed={selected?.id === item.id} onClick={() => setSelectedId(item.id)}>
              <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{item.ref} · {item.title}</span><Badge variant="outline">{displayStatus(item.status)}</Badge></span>
              <span className="block text-xs text-muted-foreground">{item.kind} · {item.match_type} match · score {item.confidence} · {item.records.length} records · {item.conflicts.length} conflicts</span>
            </button>
          </li>)}
        </ul> : <p role="status">No matches for this filter.</p>}
        <Pagination offset={offset} limit={limit} next={offset + limit < result.data.total} href={pageHref} />
      </div>
      {selected ? <Panel title={`${selected.ref} · Match details`}>
        <h3 className="font-medium">{selected.title}</h3>
        <p className="text-sm text-muted-foreground">{displayStatus(selected.status)} · {selected.kind} · {selected.match_type} match · score {selected.confidence} / 100{selected.application ? ` · ${selected.application}` : ''}</p>
        <section className="space-y-2"><h4 className="text-sm font-semibold">Source records</h4>
          {selected.records.length ? <ul className="space-y-1">{selected.records.map((record, index) => <li key={`${record.source}:${record.asset_id}:${index}`} className="break-words text-sm">
            <span className="font-medium">{record.label}</span><span className="text-muted-foreground"> · {record.source} · </span>
            {normalizeAssetId(record.asset_id) ? <Link className={linkClass} href={`/cryptobom/${record.asset_id}`}>{record.asset_id}</Link> : <span className="font-mono text-xs">{record.asset_id}</span>}
          </li>)}</ul> : <p className="text-sm text-muted-foreground">No source records reported.</p>}
        </section>
        <section className="space-y-2"><h4 className="text-sm font-semibold">Match evidence</h4>
          {selected.evidence.length ? <ul className="space-y-2">{selected.evidence.map((item, index) => <li key={`${item.type}:${index}`} className="rounded-md border p-2 text-sm">
            <p className="flex flex-wrap items-center gap-2"><strong>{item.type}</strong><Badge variant="outline">{item.matched ? 'Matched' : 'Conflict'}</Badge></p>
            <p className="break-words">{item.value}</p><p className="text-xs text-muted-foreground">{item.detail}</p>
          </li>)}</ul> : <p className="text-sm text-muted-foreground">No evidence reported.</p>}
        </section>
        {!!selected.conflicts.length && <section className="space-y-1"><h4 className="text-sm font-semibold">Conflicts</h4><ul className="list-disc pl-5 text-sm">{selected.conflicts.map((item, index) => <li key={index}>{item}</li>)}</ul></section>}
        {!!selected.duplicates.length && <section className="space-y-1"><h4 className="text-sm font-semibold">Possible duplicates</h4><ul className="list-disc pl-5 text-sm">{selected.duplicates.map((item, index) => <li key={index}>{item}</li>)}</ul></section>}
        <p className="text-xs text-muted-foreground">Review and decision actions require administrator access and are unavailable here.</p>
      </Panel> : <Panel title="Match details"><p>Select a match to review its evidence.</p></Panel>}
    </div>}
  </>
}
