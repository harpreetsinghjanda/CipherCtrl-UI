'use client'

import Link from 'next/link'
import { toast } from 'sonner'
import { GitBranch, Network, Wrench } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { QuantumBadge, SeverityBadge } from '@/components/shared/badges'
import { Meter } from '@/components/shared/page-header'
import { appById, assetById, certById } from '@/lib/data'
import { assetRisk } from '@/lib/risk'
import { algo } from '@/lib/algorithms'
import { formatDate } from '@/lib/format'
import { useStore } from '@/lib/store'
import { daysAhead } from '@/lib/data'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  )
}

function List({ items, mono }: { items: string[]; mono?: boolean }) {
  if (!items.length) return <span className="text-muted-foreground">None</span>
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((i) => (
        <li key={i} className={mono ? 'font-mono text-xs' : undefined}>
          {i}
        </li>
      ))}
    </ul>
  )
}

export function AssetDetailSheet({ assetId, onClose }: { assetId: string | null; onClose: () => void }) {
  const asset = assetId ? assetById(assetId) : undefined
  const { addRemediation, remediation } = useStore()

  return (
    <Sheet open={!!asset} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        {asset && <AssetBody asset={asset} existing={remediation.find((r) => r.assetId === asset.id)?.id} onCreate={() => {
          const r = assetRisk(asset)
          const app = appById(asset.appId)
          const id = addRemediation({
            title: `Migrate ${asset.algorithm} in ${asset.name}`,
            appId: asset.appId ?? 'UNMAPPED',
            assetId: asset.id,
            currentAlgorithm: asset.algorithm,
            targetApproach: algo(asset.algorithm).target,
            repo: asset.repositories[0] ?? null,
            filePath: asset.source === 'Code' ? asset.location.split(':')[0] : null,
            line: asset.source === 'Code' ? Number(asset.location.split(':')[1]) || null : null,
            technicalOwner: app?.technicalOwner ?? 'Unassigned',
            businessOwner: app?.businessOwner ?? 'Unassigned',
            severity: r.severity,
            recommendedFix: r.recommendation,
            dependencies: app?.dependencies ?? [],
            dueDate: daysAhead(r.severity === 'critical' ? 30 : 90),
            status: 'Open',
            validationEvidence: [],
          })
          toast.success(`Remediation ${id} created`, { description: 'Assigned to the application technical owner.' })
        }} />}
      </SheetContent>
    </Sheet>
  )
}

function AssetBody({ asset, existing, onCreate }: { asset: NonNullable<ReturnType<typeof assetById>>; existing?: string; onCreate: () => void }) {
  const r = assetRisk(asset)
  const app = appById(asset.appId)
  const certs = asset.certificateIds.map(certById).filter(Boolean)
  return (
    <>
      <SheetHeader className="border-b">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono">
            {asset.id}
          </Badge>
          <Badge variant="secondary">{asset.type}</Badge>
          <QuantumBadge status={r.quantum} />
          {r.hndl && <Badge variant="destructive">HNDL</Badge>}
        </div>
        <SheetTitle className="text-lg">{asset.name}</SheetTitle>
        <SheetDescription>
          {app ? `${app.name} - ${asset.environment}` : `Unmapped asset - ${asset.environment}`}
        </SheetDescription>
        <div className="flex flex-wrap gap-2 pt-2">
          {existing ? (
            <Button size="sm" variant="outline" render={<Link href={`/remediation?item=${existing}`} />} nativeButton={false}>
              <Wrench data-icon="inline-start" />
              View {existing}
            </Button>
          ) : (
            <Button size="sm" onClick={onCreate} disabled={r.quantum === 'resistant'}>
              <Wrench data-icon="inline-start" />
              Create remediation
            </Button>
          )}
          <Button size="sm" variant="outline" render={<Link href={`/graph?focus=${asset.id}`} />} nativeButton={false}>
            <Network data-icon="inline-start" />
            View in graph
          </Button>
          {app && (
            <Button size="sm" variant="ghost" render={<Link href={`/risk?app=${app.id}`} />} nativeButton={false}>
              Application risk
            </Button>
          )}
        </div>
      </SheetHeader>

      <div className="flex flex-col gap-6 p-4">
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Risk classification</h3>
            <SeverityBadge severity={r.severity} score={r.score} />
          </div>
          <p className="rounded-md border bg-muted/40 p-3 text-sm">{r.recommendation}</p>
          <ul className="flex flex-col gap-2">
            {r.factors.map((f) => (
              <li key={f.label} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                <span className="text-xs font-medium">{f.label}</span>
                <span className="font-mono text-xs tabular-nums">{f.value > 0 ? `+${Math.round(f.value)}` : Math.round(f.value)}</span>
                <span className="col-span-2 text-xs text-muted-foreground">{f.detail}</span>
                {f.max > 0 && <Meter className="col-span-2" value={(f.value / f.max) * 100} tone={f.value / f.max > 0.7 ? 'critical' : 'primary'} />}
              </li>
            ))}
          </ul>
        </section>

        <Separator />

        <dl className="grid grid-cols-2 gap-4">
          <Field label="Algorithm">{asset.algorithm}</Field>
          <Field label="Key size">{asset.keySize ? `${asset.keySize}-bit` : 'n/a'}</Field>
          <Field label="Cryptographic purpose">{asset.purpose}</Field>
          <Field label="Recommended target">{algo(asset.algorithm).target}</Field>
          <Field label="Business owner">{app?.businessOwner ?? 'Unassigned'}</Field>
          <Field label="Technical owner">{app?.technicalOwner ?? 'Unassigned'}</Field>
          <Field label="Discovery source">
            {asset.source} - {asset.sourceSystem}
          </Field>
          <Field label="Confidence">{asset.confidence}%</Field>
          <Field label="First discovered">{formatDate(asset.firstDiscovered)}</Field>
          <Field label="Last observed">{formatDate(asset.lastObserved)}</Field>
          <div className="col-span-2">
            <Field label="Location">
              <span className="font-mono text-xs">{asset.location}</span>
            </Field>
          </div>
          {asset.thirdParty && (
            <div className="col-span-2">
              <Field label="Third-party provider">{asset.thirdParty}</Field>
            </div>
          )}
          {asset.keyFingerprint && (
            <div className="col-span-2">
              <Field label="Public-key fingerprint">
                <span className="font-mono text-xs">{asset.keyFingerprint}</span>
              </Field>
            </div>
          )}
        </dl>

        <Separator />

        <dl className="grid gap-4 sm:grid-cols-2">
          <Field label="Associated certificates">
            {certs.length ? (
              <ul className="flex flex-col gap-1">
                {certs.map((c) => (
                  <li key={c!.id} className="font-mono text-xs">
                    {c!.commonName} <span className="text-muted-foreground">({c!.publicKeyAlg}, exp {formatDate(c!.validTo)})</span>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-muted-foreground">None</span>
            )}
          </Field>
          <Field label="Associated endpoints">
            <List items={asset.endpoints} mono />
          </Field>
          <Field label="Related repositories">
            <List items={asset.repositories} mono />
          </Field>
          <Field label="Related infrastructure">
            <List items={asset.infrastructure} mono />
          </Field>
        </dl>

        <Separator />

        <section className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <GitBranch className="size-4" />
            Evidence
          </h3>
          <ul className="flex flex-col gap-1.5">
            {asset.evidence.map((e) => (
              <li key={e} className="rounded-md border bg-muted/30 px-3 py-2 font-mono text-xs">
                {e}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  )
}
