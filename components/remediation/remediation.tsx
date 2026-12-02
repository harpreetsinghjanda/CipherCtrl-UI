'use client'

import { useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Download, Ticket, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { PageHeader, KpiCard } from '@/components/shared/page-header'
import { DataTable, type Column } from '@/components/shared/data-table'
import { FilterSelect } from '@/components/shared/filter-select'
import { SeverityBadge, StatusBadge } from '@/components/shared/badges'
import { appName } from '@/lib/data'
import { daysUntil } from '@/lib/risk'
import { exportCSV, formatDate } from '@/lib/format'
import { useStore } from '@/lib/store'
import type { RemediationItem, RemediationStatus } from '@/lib/types'

const STATUSES: RemediationStatus[] = ['Open', 'Assigned', 'In Progress', 'Pending Approval', 'Ready for Validation', 'Resolved', 'Accepted Risk']

export function Remediation() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const { remediation } = useStore()
  const [status, setStatus] = useState('all')
  const [severity, setSeverity] = useState('all')
  const itemId = params.get('item')
  const rows = remediation.filter((r) => (status === 'all' || r.status === status) && (severity === 'all' || r.severity === severity))
  const open = remediation.filter((r) => r.status !== 'Resolved' && r.status !== 'Accepted Risk')
  const overdue = open.filter((r) => daysUntil(r.dueDate) < 0).length

  const cols: Column<RemediationItem>[] = [
    { key: 'id', header: 'Item', sortValue: (r) => r.id, cell: (r) => <div className="flex max-w-80 flex-col"><span className="truncate text-sm font-medium">{r.title}</span><span className="font-mono text-[11px] text-muted-foreground">{r.id}{r.ticket ? ` - ${r.ticket.key}` : ''}</span></div> },
    { key: 'app', header: 'Application', sortValue: (r) => appName(r.appId), cell: (r) => <span className="text-xs">{appName(r.appId)}</span>, className: 'hidden md:table-cell' },
    { key: 'alg', header: 'Current', sortValue: (r) => r.currentAlgorithm, cell: (r) => <span className="font-mono text-xs">{r.currentAlgorithm}</span>, className: 'hidden lg:table-cell' },
    { key: 'owner', header: 'Owner', sortValue: (r) => r.technicalOwner, cell: (r) => <span className="text-xs">{r.technicalOwner}</span>, className: 'hidden xl:table-cell' },
    { key: 'due', header: 'Due', sortValue: (r) => r.dueDate, cell: (r) => { const d = daysUntil(r.dueDate); const done = r.status === 'Resolved' || r.status === 'Accepted Risk'; return <span className={done ? 'text-xs text-muted-foreground' : d < 0 ? 'text-xs text-critical' : d < 14 ? 'text-xs text-warning' : 'text-xs'}>{formatDate(r.dueDate)}{!done && d < 0 ? ' (overdue)' : ''}</span> }, className: 'hidden sm:table-cell' },
    { key: 'status', header: 'Status', sortValue: (r) => STATUSES.indexOf(r.status), cell: (r) => <StatusBadge status={r.status} /> },
    { key: 'sev', header: 'Severity', sortValue: (r) => ['low', 'medium', 'high', 'critical'].indexOf(r.severity), cell: (r) => <SeverityBadge severity={r.severity} /> },
  ]

  const setItem = (id: string | null) => {
    const next = new URLSearchParams(params.toString())
    if (id) next.set('item', id)
    else next.delete('item')
    router.replace(`${pathname}?${next}`, { scroll: false })
  }

  return (
    <>
      <PageHeader title="Remediation" description="Developer-ready work items with exact locations, recommended fixes, owners and validation evidence. Sync to Jira, ServiceNow or GitHub Issues." actions={<Button variant="outline" onClick={() => (exportCSV('ciphertrl-remediation.csv', rows.map((r) => ({ ...r, application: appName(r.appId), ticket: r.ticket?.key ?? '' }))), toast.success('Remediation backlog exported'))}><Download data-icon="inline-start" />Export</Button>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Open items" value={open.length} hint={`${remediation.length} total`} />
        <KpiCard label="Critical open" value={open.filter((r) => r.severity === 'critical').length} tone="critical" hint="Prioritised by risk score" />
        <KpiCard label="Overdue" value={overdue} tone={overdue ? 'warning' : 'default'} hint="Past due date" />
        <KpiCard label="Resolved" value={remediation.filter((r) => r.status === 'Resolved').length} tone="success" hint="Validated by re-scan" />
      </div>
      <div className="flex flex-wrap gap-2">
        <FilterSelect label="Status" value={status} onChange={setStatus} options={STATUSES} className="w-full sm:w-56" />
        <FilterSelect label="Severity" value={severity} onChange={setSeverity} options={['critical', 'high', 'medium', 'low']} className="w-full sm:w-44" />
      </div>
      <DataTable label="Remediation items" rows={rows} columns={cols} getRowId={(r) => r.id} onRowClick={(r) => setItem(r.id)} initialSort={{ key: 'sev', dir: 'desc' }} />
      <RemediationSheet id={itemId} onClose={() => setItem(null)} />
    </>
  )
}

function RemediationSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { remediation, updateRemediation } = useStore()
  const item = remediation.find((r) => r.id === id)
  const [note, setNote] = useState('')
  return (
    <Sheet open={!!item} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        {item && (
          <>
            <SheetHeader className="border-b">
              <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs text-muted-foreground">{item.id}</span><SeverityBadge severity={item.severity} /><StatusBadge status={item.status} /></div>
              <SheetTitle>{item.title}</SheetTitle>
              <SheetDescription>{appName(item.appId)} - due {formatDate(item.dueDate)}</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-5 p-4 text-sm">
              <div className="flex flex-col gap-2">
                <Label>Status</Label>
                <FilterSelect label="Status" value={item.status} onChange={(v) => { if (v === 'all') return; if (v === 'Resolved' && item.validationEvidence.length === 0) { toast.error('Validation evidence required', { description: 'Attach a re-scan or test result before resolving.' }); return } updateRemediation(item.id, { status: v as RemediationStatus }); toast.success(`${item.id} set to ${v}`) }} options={STATUSES} allLabel="-" className="w-full" />
              </div>
              <dl className="grid grid-cols-2 gap-3">
                <div><dt className="text-xs text-muted-foreground">Current</dt><dd className="font-mono text-xs">{item.currentAlgorithm}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Target</dt><dd className="text-xs">{item.targetApproach}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Technical owner</dt><dd>{item.technicalOwner}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Business owner</dt><dd>{item.businessOwner}</dd></div>
                {item.repo && <div className="col-span-2"><dt className="text-xs text-muted-foreground">Location</dt><dd className="font-mono text-xs break-all">{item.repo}{item.filePath ? ` / ${item.filePath}` : ''}{item.line ? `:${item.line}` : ''}</dd></div>}
                <div className="col-span-2"><dt className="text-xs text-muted-foreground">Dependencies</dt><dd className="text-xs">{item.dependencies.join(', ') || 'None'}</dd></div>
              </dl>
              <section className="flex flex-col gap-1.5"><h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Recommended fix</h3><p className="rounded-md border bg-muted/40 p-3">{item.recommendedFix}</p></section>
              <section className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Ticket</h3>
                {item.ticket ? <p><StatusBadge status={`${item.ticket.system} ${item.ticket.key}`} tone="info" /></p> : (
                  <div className="flex flex-wrap gap-2">
                    {(['Jira', 'ServiceNow', 'GitHub Issues'] as const).map((sys) => (
                      <Button key={sys} size="sm" variant="outline" onClick={() => { const key = sys === 'Jira' ? `PQC-${Math.floor(1000 + Math.random() * 8999)}` : sys === 'ServiceNow' ? `CHG${Math.floor(100000 + Math.random() * 899999)}` : `#${Math.floor(100 + Math.random() * 899)}`; updateRemediation(item.id, { ticket: { system: sys, key }, status: item.status === 'Open' ? 'Assigned' : item.status }); toast.success(`${sys} ticket ${key} created`) }}>
                        <Ticket data-icon="inline-start" />{sys}
                      </Button>
                    ))}
                  </div>
                )}
              </section>
              <section className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Validation evidence</h3>
                {item.validationEvidence.length ? <ul className="flex flex-col gap-1">{item.validationEvidence.map((e) => <li key={e} className="rounded-md border px-3 py-2 font-mono text-xs">{e}</li>)}</ul> : <p className="text-muted-foreground">No evidence attached yet.</p>}
                <Label htmlFor="evidence" className="sr-only">Add evidence</Label>
                <Textarea id="evidence" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Re-scan SCN-7790: endpoint negotiates X25519MLKEM768" rows={2} />
                <Button size="sm" variant="outline" className="self-start" disabled={!note.trim()} onClick={() => { updateRemediation(item.id, { validationEvidence: [...item.validationEvidence, note.trim()], status: item.status === 'In Progress' ? 'Ready for Validation' : item.status }); setNote(''); toast.success('Evidence attached') }}>
                  <Upload data-icon="inline-start" />Attach evidence
                </Button>
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
