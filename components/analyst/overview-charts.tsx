'use client'

import { Area, AreaChart, CartesianGrid, Pie, PieChart, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'

const riskBands = ['critical', 'high', 'medium', 'low'] as const
const riskConfig = {
  critical: { label: 'Critical', color: 'var(--critical)' },
  high: { label: 'High', color: 'var(--high)' },
  medium: { label: 'Medium', color: 'var(--medium)' },
  low: { label: 'Low', color: 'var(--low)' },
} satisfies ChartConfig

const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })

export function RiskDistribution({ counts }: { counts?: Record<string, number> | null }) {
  if (!counts) return <p>Risk distribution unavailable.</p>

  const data = riskBands.map(band => ({
    band,
    count: counts[band] ?? 0,
    fill: `var(--${band})`,
  }))
  const total = data.reduce((sum, item) => sum + item.count, 0)
  if (total === 0) return <p>No assessed assets to chart.</p>

  return <figure aria-label="Asset risk distribution by severity" className="space-y-3">
    <figcaption className="text-sm text-muted-foreground">{total.toLocaleString()} assessed assets by risk severity</figcaption>
    <ChartContainer config={riskConfig} className="aspect-auto h-40 w-full">
      <PieChart>
        <ChartTooltip content={<ChartTooltipContent hideLabel />} />
        <Pie data={data} dataKey="count" nameKey="band" outerRadius="92%" stroke="var(--card)" strokeWidth={2} isAnimationActive={false} />
      </PieChart>
    </ChartContainer>
    <ul className="grid gap-x-3 gap-y-2 text-xs sm:grid-cols-2" aria-label="Risk counts and percentages">
      {data.map(({ band, count, fill }) => <li key={band} className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: fill }} />
          {riskConfig[band].label}
        </span>
        <span className="text-right font-mono tabular-nums">
          {count.toLocaleString()} <span className="text-muted-foreground">({percent.format(count / total)})</span>
        </span>
      </li>)}
    </ul>
  </figure>
}

type Algorithm = { algorithm_name: string; asset_count: number | null; quantum_vulnerable: boolean | null }

export function RankedAlgorithms({ algorithms }: { algorithms?: readonly Algorithm[] | null }) {
  if (!algorithms) return <p>Algorithms unavailable.</p>
  if (!algorithms.length) return <p>No algorithms reported.</p>

  const ranked = [...algorithms]
    .sort((left, right) => (right.asset_count ?? -1) - (left.asset_count ?? -1))
    .slice(0, 10)
  const step = Math.max(1, Math.ceil((ranked[0].asset_count ?? 0) / 4))
  const ticks = [0, step, step * 2, step * 3, step * 4]
  const axisMax = step * 4
  const colors = {
    exposed: 'bg-critical',
    other: 'bg-success',
    unknown: 'bg-muted-foreground',
  }
  const labels = {
    exposed: 'Quantum-vulnerable or weak',
    other: 'Other algorithms',
    unknown: 'Exposure unavailable',
  }

  return <figure aria-label="Algorithms ranked by asset count" className="min-w-0 space-y-3">
    <figcaption className="text-sm text-muted-foreground">Top 10 by asset count</figcaption>
    <ul aria-label="Algorithm exposure legend" className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {Object.entries(labels).map(([status, label]) => <li key={label} className="inline-flex items-center gap-1.5">
        <span aria-hidden className={'size-2 rounded-full ' + colors[status as keyof typeof colors]} />{label}
      </li>)}
    </ul>
    <div className="grid grid-cols-[minmax(4rem,35%)_minmax(0,1fr)_auto] gap-x-3">
      <ol className="col-span-3 grid grid-cols-subgrid" role="list">
        {ranked.map(({ algorithm_name, asset_count, quantum_vulnerable }) => {
          const status = quantum_vulnerable === true ? 'exposed' : quantum_vulnerable === false ? 'other' : 'unknown'
          return <li key={algorithm_name} className="col-span-3 grid min-h-7 grid-cols-subgrid items-center text-xs">
            <span className="wrap-anywhere py-0.5">{algorithm_name}</span>
            <div className="relative self-stretch" aria-hidden>
              {ticks.map(tick => <span key={tick} className="absolute inset-y-0 w-px bg-border" style={{ left: `${tick / axisMax * 100}%` }} />)}
              {asset_count !== null && <span className={`absolute top-1/2 left-0 h-0.5 -translate-y-1/2 rounded-full ${colors[status]}`}
                style={{ width: `${asset_count / axisMax * 100}%` }}>
                <span className="absolute top-1/2 right-0 size-2.5 translate-x-1/2 -translate-y-1/2 rounded-full bg-inherit" />
              </span>}
            </div>
            <span className="text-right font-mono tabular-nums">
              {asset_count?.toLocaleString() ?? '—'}
              <span className="sr-only">{asset_count === null ? 'Count unavailable. ' : ' assets. '}{labels[status]}</span>
            </span>
          </li>
        })}
      </ol>
      <div aria-hidden className="relative col-start-2 flex justify-center pt-4 text-xs text-muted-foreground">
        {ticks.map(tick => <span key={tick} className="absolute top-0 -translate-x-1/2 font-mono text-[10px] tabular-nums"
          style={{ left: `${tick / axisMax * 100}%` }}>{tick}</span>)}
        Assets
      </div>
    </div>
  </figure>
}

export interface OverviewHistoryPoint {
  date: string
  readiness: number | null
  quantum_vulnerable: number | null
  quantum_safe: number | null
}

const readinessHistoryConfig = { readiness: { label: 'Readiness', color: 'var(--primary)' } } satisfies ChartConfig
const inventoryHistoryConfig = {
  quantum_vulnerable: { label: 'Weak or vulnerable', color: 'var(--critical)' },
  quantum_safe: { label: 'Hybrid or resistant', color: 'var(--success)' },
} satisfies ChartConfig

function HistoryUnavailable({ status, label }: { status?: string; label: string }) {
  return <p role="status">{status === 'available' ? `No daily snapshots with ${label.toLowerCase()} data.` : `${label} history unavailable.`}</p>
}

export function ReadinessTrend({ status, points }: { status?: string; points?: readonly OverviewHistoryPoint[] }) {
  const validCount = (points ?? []).filter(point => point.readiness !== null).length
  if (status !== 'available' || validCount === 0) return <HistoryUnavailable status={status} label="PQC readiness" />
  return <figure aria-label="PQC readiness over time" className="space-y-2">
    <ChartContainer config={readinessHistoryConfig} className="aspect-auto h-52 w-full">
      <AreaChart data={points ?? []} baseValue={0} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={date => String(date).slice(0, 10)} />
        <YAxis domain={[0, 100]} tickLine={false} axisLine={false} tickMargin={8} tickFormatter={value => `${value}%`} width={42} />
        <Area dataKey="readiness" type="monotone" stroke="var(--color-readiness)" fill="var(--color-readiness)" fillOpacity={0.2} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
      </AreaChart>
    </ChartContainer>
    <figcaption className="text-xs text-muted-foreground">Daily snapshots. Readiness is scored from 0% to 100%.</figcaption>
  </figure>
}

export function InventoryTrend({ status, points }: { status?: string; points?: readonly OverviewHistoryPoint[] }) {
  const validCount = (points ?? []).filter(point => point.quantum_vulnerable !== null && point.quantum_safe !== null).length
  if (status !== 'available' || validCount === 0) return <HistoryUnavailable status={status} label="Inventory" />
  return <figure aria-label="Inventory by quantum status over time" className="space-y-2">
    <ul className="flex flex-wrap gap-3 text-xs text-muted-foreground" aria-label="Inventory history legend">
      <li><span className="mr-1.5 inline-block size-2 rounded-full bg-critical" />Weak or vulnerable</li>
      <li><span className="mr-1.5 inline-block size-2 rounded-full bg-success" />Hybrid or resistant</li>
    </ul>
    <ChartContainer config={inventoryHistoryConfig} className="aspect-auto h-52 w-full">
      <AreaChart data={points ?? []} baseValue={0} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={date => String(date).slice(0, 10)} />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} tickMargin={8} width={34} />
        <Area dataKey="quantum_vulnerable" type="monotone" stroke="var(--color-quantum_vulnerable)" fill="var(--color-quantum_vulnerable)" fillOpacity={0.2} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
        <Area dataKey="quantum_safe" type="monotone" stroke="var(--color-quantum_safe)" fill="var(--color-quantum_safe)" fillOpacity={0.2} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
      </AreaChart>
    </ChartContainer>
    <figcaption className="text-xs text-muted-foreground">Daily assessed resource counts. Weak or vulnerable and hybrid or resistant are shown separately.</figcaption>
  </figure>
}
