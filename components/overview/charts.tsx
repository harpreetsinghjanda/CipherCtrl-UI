'use client'

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { TRENDS } from '@/lib/ops'

const trendConfig = {
  vulnerable: { label: 'Quantum-vulnerable', color: 'var(--critical)' },
  resistant: { label: 'PQC / hybrid', color: 'var(--success)' },
} satisfies ChartConfig

export function TrendChart() {
  return (
    <ChartContainer config={trendConfig} className="aspect-auto h-64 w-full">
      <AreaChart data={TRENDS} margin={{ left: -16, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis tickLine={false} axisLine={false} width={44} />
        <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
        <Area dataKey="vulnerable" type="monotone" stroke="var(--color-vulnerable)" fill="var(--color-vulnerable)" fillOpacity={0.12} strokeWidth={2} />
        <Area dataKey="resistant" type="monotone" stroke="var(--color-resistant)" fill="var(--color-resistant)" fillOpacity={0.15} strokeWidth={2} />
      </AreaChart>
    </ChartContainer>
  )
}

const readinessConfig = { readiness: { label: 'Readiness %', color: 'var(--primary)' } } satisfies ChartConfig

export function ReadinessChart() {
  return (
    <ChartContainer config={readinessConfig} className="aspect-auto h-40 w-full">
      <AreaChart data={TRENDS} margin={{ left: -24, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis tickLine={false} axisLine={false} width={44} domain={[0, 100]} />
        <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
        <Area dataKey="readiness" type="monotone" stroke="var(--color-readiness)" fill="var(--color-readiness)" fillOpacity={0.15} strokeWidth={2} />
      </AreaChart>
    </ChartContainer>
  )
}

export function AlgorithmChart({ data }: { data: { name: string; count: number; exposed: boolean }[] }) {
  const config = { count: { label: 'Assets', color: 'var(--primary)' } } satisfies ChartConfig
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height: data.length * 28 + 16 }}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
        <CartesianGrid horizontal={false} />
        <XAxis type="number" tickLine={false} axisLine={false} hide />
        <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={110} tick={{ fontSize: 12 }} />
        <ChartTooltip cursor={false} content={<ChartTooltipContent hideIndicator />} />
        <Bar dataKey="count" radius={4} barSize={16}>
          {data.map((d) => (
            <Cell key={d.name} fill={d.exposed ? 'var(--critical)' : 'var(--success)'} />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  )
}
