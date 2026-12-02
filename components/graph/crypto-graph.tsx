'use client'

import { useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/shared/page-header'
import { FilterSelect } from '@/components/shared/filter-select'
import { QuantumBadge, SeverityBadge } from '@/components/shared/badges'
import { APPLICATIONS, ASSETS, appById, assetById } from '@/lib/data'
import { assetRisk } from '@/lib/risk'
import { algo } from '@/lib/algorithms'
import { cn } from '@/lib/utils'

type Node = { id: string; label: string; sub?: string; col: number; tone: 'critical' | 'warning' | 'success' | 'muted' | 'primary' }

const COLS = ['Business unit', 'Application', 'Cryptographic asset', 'Algorithm']
const COL_X = [90, 300, 540, 780]
const ROW_H = 34

function toneFor(alg: string): Node['tone'] {
  const q = algo(alg).quantum
  return q === 'vulnerable' || q === 'weak' ? 'critical' : q === 'review' ? 'warning' : 'success'
}

const FILL: Record<Node['tone'], string> = {
  critical: 'fill-critical/15 stroke-critical',
  warning: 'fill-warning/15 stroke-warning',
  success: 'fill-success/15 stroke-success',
  muted: 'fill-muted stroke-border',
  primary: 'fill-primary/10 stroke-primary',
}

export function CryptoGraph() {
  const params = useSearchParams()
  const router = useRouter()
  const focus = params.get('focus')
  const focusAsset = focus ? assetById(focus) : undefined
  const [appFilter, setAppFilter] = useState(focusAsset?.appId ?? 'APP-PAY')
  const [selected, setSelected] = useState<string | null>(focus)

  const { nodes, edges, height } = useMemo(() => {
    const apps = APPLICATIONS.filter((a) => appFilter === 'all' || a.id === appFilter)
    const assets = ASSETS.filter((a) => a.appId && apps.some((p) => p.id === a.appId)).slice(0, appFilter === 'all' ? 40 : 30)
    const bus = Array.from(new Set(apps.map((a) => a.businessUnit)))
    const algs = Array.from(new Set(assets.map((a) => a.algorithm)))
    const n: Node[] = [
      ...bus.map((b) => ({ id: `bu:${b}`, label: b, col: 0, tone: 'primary' as const })),
      ...apps.map((a) => ({ id: a.id, label: a.name, sub: a.id, col: 1, tone: 'muted' as const })),
      ...assets.map((a) => ({ id: a.id, label: a.name, sub: a.type, col: 2, tone: toneFor(a.algorithm) })),
      ...algs.map((g) => ({ id: `alg:${g}`, label: g, sub: algo(g).family, col: 3, tone: toneFor(g) })),
    ]
    const e: [string, string][] = [
      ...apps.map((a) => [`bu:${a.businessUnit}`, a.id] as [string, string]),
      ...assets.map((a) => [a.appId!, a.id] as [string, string]),
      ...assets.map((a) => [a.id, `alg:${a.algorithm}`] as [string, string]),
    ]
    const maxRows = Math.max(...[0, 1, 2, 3].map((c) => n.filter((x) => x.col === c).length))
    return { nodes: n, edges: e, height: Math.max(200, maxRows * ROW_H + 50) }
  }, [appFilter])

  const pos = useMemo(() => {
    const m = new Map<string, { x: number; y: number }>()
    ;[0, 1, 2, 3].forEach((c) => {
      const col = nodes.filter((n) => n.col === c)
      col.forEach((n, i) => m.set(n.id, { x: COL_X[c], y: 40 + i * ROW_H + ROW_H / 2 }))
    })
    return m
  }, [nodes, height])

  const linked = useMemo(() => {
    if (!selected) return null
    const start: string = selected
    const reachable = (list: [string, string][]): Set<string> => {
      const reach = new Set<string>([start])
      let grew = true
      while (grew) {
        grew = false
        for (const [a, b] of list) {
          if (reach.has(a) && !reach.has(b)) {
            reach.add(b)
            grew = true
          }
        }
      }
      return reach
    }
    const reversed = edges.map(([a, b]): [string, string] => [b, a])
    return new Set<string>([...reachable(edges), ...reachable(reversed)])
  }, [selected, edges])

  const selAsset = selected ? assetById(selected) : undefined
  const selApp = selected ? appById(selected) : undefined

  return (
    <>
      <PageHeader title="Crypto Graph" description="Relationships between business units, applications, cryptographic assets and algorithms. Select any node to trace its dependency path." />
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect label="Application" value={appFilter} onChange={(v) => (setAppFilter(v), setSelected(null))} options={APPLICATIONS.map((a) => ({ value: a.id, label: a.name }))} allLabel="All (top 40 assets)" className="w-full sm:w-80" />
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-critical" />Quantum-vulnerable</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-warning" />Review</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-success" />Resistant / hybrid</span>
        </div>
        {selected && <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>Clear selection</Button>}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="overflow-hidden py-0">
          <CardContent className="overflow-x-auto p-0">
            <svg viewBox={`0 0 900 ${height}`} width={900} height={height} className="min-w-[900px]" role="img" aria-label="Cryptographic dependency graph">
              {COLS.map((c, i) => (
                <text key={c} x={COL_X[i]} y={20} textAnchor="middle" className="fill-muted-foreground text-[11px] font-medium uppercase">{c}</text>
              ))}
              {edges.map(([a, b]) => {
                const p = pos.get(a)
                const q = pos.get(b)
                if (!p || !q) return null
                const on = linked ? linked.has(a) && linked.has(b) : true
                const mx = (p.x + q.x) / 2
                return <path key={a + b} d={`M${p.x + 85},${p.y} C${mx},${p.y} ${mx},${q.y} ${q.x - 85},${q.y}`} className={cn('fill-none stroke-border transition-opacity', on && linked && 'stroke-primary')} strokeWidth={on && linked ? 1.5 : 1} opacity={on ? 1 : 0.15} />
              })}
              {nodes.map((n) => {
                const p = pos.get(n.id)!
                const dim = linked && !linked.has(n.id)
                return (
                  <g key={n.id} transform={`translate(${p.x - 85},${p.y - 13})`} opacity={dim ? 0.25 : 1} className="cursor-pointer" onClick={() => setSelected(n.id === selected ? null : n.id)} role="button" tabIndex={0} aria-label={n.label} onKeyDown={(e) => e.key === 'Enter' && setSelected(n.id)}>
                    <rect width={170} height={26} rx={6} className={cn(FILL[n.tone], selected === n.id && 'stroke-2')} />
                    <text x={8} y={17} className="fill-foreground text-[11px]">{n.label.length > 26 ? `${n.label.slice(0, 25)}...` : n.label}</text>
                  </g>
                )
              })}
            </svg>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-3 text-sm">
            {selAsset ? (
              <>
                <p className="font-mono text-xs text-muted-foreground">{selAsset.id}</p>
                <p className="font-medium">{selAsset.name}</p>
                <div className="flex flex-wrap gap-2"><QuantumBadge status={assetRisk(selAsset).quantum} /><SeverityBadge severity={assetRisk(selAsset).severity} score={assetRisk(selAsset).score} /></div>
                <p className="text-muted-foreground">{assetRisk(selAsset).recommendation}</p>
                <Button size="sm" onClick={() => router.push(`/cryptobom?asset=${selAsset.id}`)}>Open asset</Button>
              </>
            ) : selApp ? (
              <>
                <p className="font-mono text-xs text-muted-foreground">{selApp.id}</p>
                <p className="font-medium">{selApp.name}</p>
                <p className="text-muted-foreground">{selApp.description}</p>
                <p className="text-xs">Depends on: {selApp.dependencies.join(', ') || 'None'}</p>
                <Button size="sm" onClick={() => router.push(`/risk?app=${selApp.id}`)}>View risk</Button>
              </>
            ) : selected ? (
              <p>{selected.replace(/^(bu|alg):/, '')} - {linked ? linked.size - 1 : 0} connected nodes highlighted.</p>
            ) : (
              <p className="text-muted-foreground">Select a node to see its blast radius: every application, asset and algorithm on its dependency path.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
