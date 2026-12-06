'use client'

import { useContext, useEffect, useRef, useState } from 'react'
import { CircleAlert, Database, Download, FileText, ListChecks, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/shared/page-header'
import { Access, useRead } from '@/lib/analyst-api'
import { Demo, Panel, ReadStatus } from './shared'

const reports = [
  { path: 'cbom', title: 'CycloneDX CBOM', description: 'Workspace cryptographic bill of materials, in CycloneDX 1.6 JSON format.', format: 'JSON', mime: 'application/json', file: 'cipherctrl-cbom.json', icon: Database },
  { path: 'executive-readiness', title: 'Executive PQC readiness', description: 'Workspace readiness snapshot and the five highest-risk applications. Unsupported coverage and migration metrics are identified.', format: 'Markdown', mime: 'text/markdown', file: 'executive-pqc-readiness.md', icon: ShieldCheck },
  { path: 'application-risk', title: 'Application risk register', description: 'All application risk rows returned by the paged API, including unassessed rows when present.', format: 'CSV', mime: 'text/csv', file: 'application-risk-register.csv', icon: ListChecks },
  { path: 'certificates-v2', title: 'Certificate expiry & algorithm', description: 'Certificate API rows with expiry, algorithms, and optional issuer, key size, application, days left, and quantum status. Version 2 preserves the original download.', format: 'CSV · v2', mime: 'text/csv', file: 'cipherctrl-certificate-expiry-algorithm-v2.csv', icon: FileText },
  { path: null, title: 'Remediation status', description: 'Unavailable until the API supports a bounded, authorized export with explicit all-status semantics.', format: 'CSV', mime: 'text/csv', file: 'remediation-status.csv', icon: CircleAlert, unavailable: 'No approved whole-workspace remediation export is available.' },
  { path: 'evidence-inventory', title: 'Evidence inventory', description: 'Lists available report artifacts, their data scope, and current evidence limitations. It does not claim regulatory coverage.', format: 'Markdown', mime: 'text/markdown', file: 'evidence-inventory.md', icon: FileText },
] as const

function Report({ report }: { report: typeof reports[number] }) {
  const { read } = useContext(Access)
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])

  async function download(path: string | null = report.path, filename: string = report.file) {
    if (!path || active.current) return
    const controller = new AbortController()
    active.current = controller
    setStatus('loading')
    try {
      const response = await read('reports/' + path, { signal: controller.signal })
      if (response.headers.get('content-type')?.split(';')[0].trim() !== report.mime) throw new Error('Unexpected report format')
      const contents = await response.blob()
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(contents)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setStatus('success')
    } catch {
      if (!controller.signal.aborted) setStatus('error')
    } finally {
      active.current = null
    }
  }

  const Icon = report.icon
  return <Panel title={report.title}>
    <div className="flex items-start gap-3">
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 space-y-3">
        <p className="text-sm text-muted-foreground">{report.description}</p>
        <Badge variant="outline">{report.format}</Badge>
        {report.path
          ? <Button variant="outline" onClick={() => void download()} disabled={status === 'loading'} aria-label={`Generate and download ${report.title} ${report.format}`}>
            <Download /> Generate &amp; download
          </Button>
          : <div className="space-y-1"><Button variant="outline" disabled aria-describedby="remediation-unavailable">Generate &amp; download</Button><p id="remediation-unavailable" className="text-xs text-muted-foreground">{report.unavailable}</p></div>}
        {status === 'loading' && <p role="status">Preparing download…</p>}
        {status === 'success' && <p role="status">Download started.</p>}
        {status === 'error' && <p role="alert">Download failed. Try again.</p>}
        {report.path === 'certificates-v2' && <Button variant="ghost" size="sm" onClick={() => download('certificates', 'cipherctrl-certificate-expiry-algorithm.csv')} disabled={status === 'loading'}>
          Download original CSV format
        </Button>}
      </div>
    </div>
  </Panel>
}

export function Reports() {
  const reportStatus = useRead<{ demo: boolean; remediation_available: boolean }>('reports/status')
  return <>
    <PageHeader title="Reports" description="Generate workspace-scoped cryptographic reports from authorized API data." />
    <ReadStatus {...reportStatus} />
    <Demo enabled={reportStatus.data?.demo} />
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{reports.map(report => <Report key={report.title} report={report} />)}</div>
  </>
}
