'use client'

import { useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PageHeader, Meter } from '@/components/shared/page-header'
import { StatusBadge } from '@/components/shared/badges'
import { FilterSelect } from '@/components/shared/filter-select'
import { APPLICATIONS, appName, daysAhead } from '@/lib/data'
import { PHASES } from '@/lib/ops'
import { formatDate } from '@/lib/format'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import type { MigrationProject, MigrationTrack } from '@/lib/types'

const TRACKS: MigrationTrack[] = ['Key establishment', 'Digital signatures', 'Certificates & PKI', 'TLS & network protocols', 'Cryptographic libraries', 'Data-at-rest encryption']
const TARGETS: Record<MigrationTrack, string> = {
  'Key establishment': 'X25519MLKEM768 hybrid, then ML-KEM-768',
  'Digital signatures': 'ML-DSA-65 (composite during transition)',
  'Certificates & PKI': 'Crypto-agile profiles, ML-DSA certificates',
  'TLS & network protocols': 'TLS 1.3 with hybrid key exchange',
  'Cryptographic libraries': 'OpenSSL 3.5 LTS / BoringSSL with PQC',
  'Data-at-rest encryption': 'AES-256-GCM with ML-KEM key wrapping',
}

export function MigrationPlanner() {
  const { migrations, updateMigration, addMigration } = useStore()
  const [activeId, setActiveId] = useState(migrations[0]?.id)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', appId: APPLICATIONS[0].id, track: TRACKS[0] as MigrationTrack, current: '' })
  const active = migrations.find((m) => m.id === activeId)

  return (
    <>
      <PageHeader title="Migration Planner" description="Phased post-quantum migration programmes. Projects move from discovery through pilot and enterprise rollout to validated, monitored completion." actions={<Button onClick={() => setOpen(true)}><Plus data-icon="inline-start" />New project</Button>} />

      <div className="-mx-1 overflow-x-auto px-1 pb-2">
        <div className="grid min-w-[960px] grid-cols-6 gap-3">
          {PHASES.map((p, i) => {
            const items = migrations.filter((m) => m.phase === i)
            return (
              <section key={p} className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-2" aria-label={p}>
                <header className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-semibold">{i + 1}. {p}</h2>
                  <span className="font-mono text-[11px] text-muted-foreground">{items.length}</span>
                </header>
                {items.map((m) => (
                  <button key={m.id} type="button" onClick={() => setActiveId(m.id)} aria-pressed={activeId === m.id} className={cn('flex flex-col gap-1.5 rounded-md border bg-card p-2 text-left text-xs hover:border-primary/50', activeId === m.id && 'border-primary')}>
                    <span className="font-medium leading-snug">{m.name}</span>
                    <span className="text-muted-foreground">{appName(m.appId)}</span>
                    <Meter value={m.progress} tone="success" />
                    <span className="flex items-center justify-between"><StatusBadge status={m.approval} /><span className="tabular-nums">{m.progress}%</span></span>
                  </button>
                ))}
              </section>
            )
          })}
        </div>
      </div>

      {active && <ProjectDetail m={active} onUpdate={(patch) => updateMigration(active.id, patch)} />}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New migration project</DialogTitle>
            <DialogDescription>Projects start in Discover &amp; assess as Draft and require business-owner approval to progress.</DialogDescription>
          </DialogHeader>
          <form
            id="new-mig"
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              const app = APPLICATIONS.find((a) => a.id === form.appId)!
              const id = addMigration({ name: form.name, programme: 'PQC Wave 3', appId: form.appId, track: form.track, current: form.current || 'To be assessed', target: TARGETS[form.track], phase: 0, owner: app.technicalOwner, targetDate: daysAhead(365), approval: 'Draft', progress: 0, effortWeeks: 12, libraryCompatibility: 'Upgrade required', infraReadiness: 20 })
              setActiveId(id)
              setOpen(false)
              setForm({ ...form, name: '', current: '' })
              toast.success(`${id} created`)
            }}
          >
            <div className="flex flex-col gap-2"><Label htmlFor="mig-name">Project name</Label><Input id="mig-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Treasury SAML signing to ML-DSA" /></div>
            <div className="flex flex-col gap-2"><Label>Application</Label><FilterSelect label="App" value={form.appId} onChange={(v) => v !== 'all' && setForm({ ...form, appId: v })} options={APPLICATIONS.map((a) => ({ value: a.id, label: a.name }))} allLabel="Select" className="w-full" /></div>
            <div className="flex flex-col gap-2"><Label>Track</Label><FilterSelect label="Track" value={form.track} onChange={(v) => v !== 'all' && setForm({ ...form, track: v as MigrationTrack })} options={TRACKS} allLabel="Select" className="w-full" /></div>
            <div className="flex flex-col gap-2"><Label htmlFor="mig-cur">Current cryptography</Label><Input id="mig-cur" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} placeholder="e.g. RSA-2048 SAML signing" /></div>
            <p className="text-xs text-muted-foreground">Recommended target: {TARGETS[form.track]}</p>
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" form="new-mig">Create project</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function ProjectDetail({ m, onUpdate }: { m: MigrationProject; onUpdate: (p: Partial<MigrationProject>) => void }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs text-muted-foreground">{m.id}</span><StatusBadge status={m.approval} /><span className="text-xs text-muted-foreground">{m.programme}</span></div>
        <CardTitle>{m.name}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <ol className="grid grid-cols-3 gap-1 sm:grid-cols-6" aria-label="Phase">
          {PHASES.map((p, i) => (
            <li key={p} className={cn('rounded-md border px-2 py-1.5 text-[11px]', i < m.phase && 'bg-success/10 text-success', i === m.phase && 'border-primary bg-primary/10 font-medium text-primary', i > m.phase && 'text-muted-foreground')}>{p}</li>
          ))}
        </ol>
        <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
          <div><dt className="text-xs text-muted-foreground">Application</dt><dd>{appName(m.appId)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Track</dt><dd>{m.track}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Owner</dt><dd>{m.owner}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Target date</dt><dd>{formatDate(m.targetDate)}</dd></div>
          <div className="col-span-2"><dt className="text-xs text-muted-foreground">Current</dt><dd className="font-mono text-xs">{m.current}</dd></div>
          <div className="col-span-2"><dt className="text-xs text-muted-foreground">Target</dt><dd className="font-mono text-xs">{m.target}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Estimated effort</dt><dd>{m.effortWeeks} weeks</dd></div>
          <div><dt className="text-xs text-muted-foreground">Library compatibility</dt><dd><StatusBadge status={m.libraryCompatibility} tone={m.libraryCompatibility === 'Compatible' ? 'success' : m.libraryCompatibility === 'Not supported' ? 'critical' : 'warning'} /></dd></div>
          <div><dt className="text-xs text-muted-foreground">Infra readiness</dt><dd className="flex flex-col gap-1"><span className="text-xs">{m.infraReadiness}%</span><Meter value={m.infraReadiness} /></dd></div>
          <div><dt className="text-xs text-muted-foreground">Progress</dt><dd className="flex flex-col gap-1"><span className="text-xs">{m.progress}%</span><Meter value={m.progress} tone="success" /></dd></div>
        </dl>
        <div className="flex flex-wrap gap-2">
          {(m.approval === 'Draft' || m.approval === 'Rejected') && <Button size="sm" variant="outline" onClick={() => (onUpdate({ approval: 'Pending' }), toast.success('Submitted for business-owner approval'))}>Submit for approval</Button>}
          {m.approval === 'Pending' && (
            <>
              <Button size="sm" onClick={() => (onUpdate({ approval: 'Approved' }), toast.success(`${m.id} approved`))}>Approve</Button>
              <Button size="sm" variant="outline" onClick={() => (onUpdate({ approval: 'Rejected' }), toast(`${m.id} rejected`))}>Reject</Button>
            </>
          )}
          <Button size="sm" variant="outline" disabled={m.approval !== 'Approved' || m.phase >= PHASES.length - 1} onClick={() => (onUpdate({ phase: m.phase + 1, progress: Math.min(100, m.progress + 15) }), toast.success(`Moved to ${PHASES[m.phase + 1]}`))}>Advance phase</Button>
          {m.approval !== 'Approved' && <span className="self-center text-xs text-muted-foreground">Approval is required before advancing.</span>}
        </div>
      </CardContent>
    </Card>
  )
}
