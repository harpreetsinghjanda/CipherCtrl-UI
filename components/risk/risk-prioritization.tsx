'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Sparkles } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PageHeader, Meter, KpiCard } from '@/components/shared/page-header'
import { QuantumBadge, SeverityBadge } from '@/components/shared/badges'
import { APP_RISKS, assetRisk, summary } from '@/lib/risk'
import { cn } from '@/lib/utils'
import { useStore } from '@/lib/store'

export function RiskPrioritization() {
  const params = useSearchParams()
  const router = useRouter()
  const { openAssistant } = useStore()
  const s = summary()
  const active = APP_RISKS.find((r) => r.app.id === params.get('app')) ?? APP_RISKS[0]
  const topAssets = [...active.assets].map((a) => ({ a, r: assetRisk(a) })).sort((x, y) => y.r.score - x.r.score)
  const factorTotals = new Map<string, { value: number; max: number }>()
  topAssets.slice(0, 5).forEach(({ r }) => r.factors.forEach((f) => {
    const t = factorTotals.get(f.label) ?? { value: 0, max: 0 }
    factorTotals.set(f.label, { value: t.value + f.value, max: t.max + f.max })
  }))

  return (
    <>
      <PageHeader
        title="Risk Prioritization"
        description="Applications ranked by quantum exposure, business criticality, data shelf-life (harvest-now-decrypt-later), internet exposure and migration complexity."
        actions={<Button variant="outline" onClick={() => openAssistant(`Why is ${active.app.name} ranked at risk score ${active.score}?`)}><Sparkles data-icon="inline-start" />Explain ranking</Button>}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Critical applications" value={s.criticalApps} tone="critical" hint={`of ${s.applications} in scope`} />
        <KpiCard label="HNDL-exposed assets" value={s.hndl} tone="warning" hint="Long-lived data on vulnerable key exchange" />
        <KpiCard label="Critical assets" value={s.bySeverity.critical} tone="critical" hint={`${s.bySeverity.high} high`} />
        <KpiCard label="Readiness score" value={`${s.readiness}%`} tone="success" hint="Weighted PQC readiness" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Ranked applications</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="flex flex-col gap-1.5">
              {APP_RISKS.map((r, i) => (
                <li key={r.app.id}>
                  <button type="button" onClick={() => router.replace(`/risk?app=${r.app.id}`, { scroll: false })} aria-pressed={active.app.id === r.app.id} className={cn('flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left hover:bg-muted/50', active.app.id === r.app.id && 'border-primary bg-primary/5')}>
                    <span className="w-5 font-mono text-xs text-muted-foreground">{i + 1}</span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">{r.app.name}</span>
                      <span className="text-[11px] text-muted-foreground">{r.vulnerable} vulnerable - {r.app.dataSensitivity} {r.app.confidentialityYears}y{r.hndl ? ' - HNDL' : ''}</span>
                    </span>
                    <SeverityBadge severity={r.severity} score={r.score} />
                  </button>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2"><Badge variant="outline" className="font-mono">{active.app.id}</Badge>{active.hndl && <Badge variant="destructive">HNDL</Badge>}<Badge variant="secondary">{active.app.businessUnit}</Badge></div>
              <CardTitle>{active.app.name}</CardTitle>
              <CardDescription>{active.app.description}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div><dt className="text-xs text-muted-foreground">Risk score</dt><dd className="text-xl font-semibold tabular-nums">{active.score}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Criticality</dt><dd className="capitalize">{active.app.criticality}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Complexity</dt><dd>{active.app.migrationComplexity}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Readiness</dt><dd>{active.readiness}%</dd></div>
              </dl>
              <section className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Contributing factors (top 5 assets)</h3>
                {Array.from(factorTotals).filter(([, t]) => t.max > 0).map(([label, t]) => (
                  <div key={label} className="grid grid-cols-[160px_1fr_40px] items-center gap-3 text-xs">
                    <span>{label}</span>
                    <Meter value={(t.value / t.max) * 100} tone={t.value / t.max > 0.7 ? 'critical' : 'primary'} />
                    <span className="text-right tabular-nums">{Math.round((t.value / t.max) * 100)}%</span>
                  </div>
                ))}
              </section>
              {active.app.compensatingControls.length > 0 && <p className="text-xs text-muted-foreground">Compensating controls: {active.app.compensatingControls.join(', ')}</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-sm">Highest-risk assets</CardTitle></CardHeader>
            <CardContent>
              <ul className="flex flex-col divide-y">
                {topAssets.slice(0, 8).map(({ a, r }) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                    <Link href={`/cryptobom?asset=${a.id}`} className="min-w-0 flex-1 truncate text-sm hover:underline">{a.name}</Link>
                    <span className="font-mono text-xs">{a.algorithm}</span>
                    <QuantumBadge status={r.quantum} />
                    <SeverityBadge severity={r.severity} score={r.score} />
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  )
}
