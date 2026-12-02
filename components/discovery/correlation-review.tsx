'use client'

import { useState } from 'react'
import { Check, X, GitMerge, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/shared/badges'
import { FilterSelect } from '@/components/shared/filter-select'
import { cn } from '@/lib/utils'
import { appName } from '@/lib/data'
import { useStore } from '@/lib/store'

export function CorrelationReview() {
  const { correlations, updateCorrelation } = useStore()
  const [status, setStatus] = useState('Needs review')
  const [activeId, setActiveId] = useState<string | null>(null)
  const list = correlations.filter((c) => status === 'all' || c.status === status)
  const active = correlations.find((c) => c.id === (activeId ?? list[0]?.id))

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect label="Status" value={status} onChange={setStatus} options={['Needs review', 'Auto-matched', 'Confirmed', 'Rejected']} className="w-full sm:w-56" />
        <span className="text-sm text-muted-foreground">
          {list.length} correlation groups - matched on fingerprint, serial, endpoint, repository and CMDB evidence
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <ul className="flex flex-col gap-2" aria-label="Correlation groups">
          {list.length === 0 && <li className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Nothing to review.</li>}
          {list.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setActiveId(c.id)}
                className={cn('flex w-full flex-col gap-1 rounded-lg border p-3 text-left hover:bg-muted/50', active?.id === c.id && 'border-primary bg-primary/5')}
                aria-pressed={active?.id === c.id}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{c.title}</span>
                  <span className="font-mono text-xs tabular-nums">{c.confidence}%</span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <StatusBadge status={c.status} />
                  <span className="capitalize">{c.matchType} match</span>
                  <span>- {c.records.length} records</span>
                  {c.conflicts.length > 0 && <span className="text-warning">- {c.conflicts.length} conflict</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>

        {active && (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="font-mono">
                  {active.id}
                </Badge>
                <StatusBadge status={active.status} />
              </div>
              <CardTitle className="text-base">{active.title}</CardTitle>
              <p className="text-sm text-muted-foreground">Proposed application: {appName(active.appId)}</p>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <section className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Source records</h3>
                <ul className="flex flex-col gap-1.5">
                  {active.records.map((r) => (
                    <li key={r.assetId + r.source} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                      <Badge variant="secondary">{r.source}</Badge>
                      <span className="truncate">{r.label}</span>
                      <span className="ml-auto font-mono text-[11px] text-muted-foreground">{r.assetId}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Match evidence</h3>
                <ul className="flex flex-col gap-1.5">
                  {active.evidence.map((e) => (
                    <li key={e.type + e.value} className="grid grid-cols-[auto_1fr] gap-x-2 text-sm">
                      {e.matched ? <Check className="mt-0.5 size-4 text-success" aria-label="Matched" /> : <X className="mt-0.5 size-4 text-critical" aria-label="Not matched" />}
                      <span>
                        <span className="font-medium">{e.type}</span> <span className="font-mono text-xs break-all text-muted-foreground">{e.value}</span>
                        <span className="block text-xs text-muted-foreground">{e.detail}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
              {active.conflicts.length > 0 && (
                <section className="flex flex-col gap-1.5 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                  <h3 className="flex items-center gap-1.5 font-medium">
                    <AlertTriangle className="size-4" />
                    Conflicts
                  </h3>
                  {active.conflicts.map((c) => (
                    <p key={c}>{c}</p>
                  ))}
                </section>
              )}
              {active.duplicates.length > 0 && <p className="text-xs text-muted-foreground">Possible duplicates: {active.duplicates.join(', ')}</p>}
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => {
                    updateCorrelation(active.id, { status: 'Confirmed' })
                    toast.success('Correlation confirmed', { description: `${active.records.length} records merged into one CryptoBOM asset.` })
                  }}
                  disabled={active.status === 'Confirmed'}
                >
                  <GitMerge data-icon="inline-start" />
                  Confirm and merge
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    updateCorrelation(active.id, { status: 'Rejected' })
                    toast('Correlation rejected', { description: 'Records will remain separate assets.' })
                  }}
                  disabled={active.status === 'Rejected'}
                >
                  Reject
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
