'use client'

import { useContext, useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/shared/page-header'
import { Access } from '@/lib/analyst-api'
import { Panel } from './shared'

const reports = [
  { path: 'cbom', title: 'CycloneDX CBOM', description: 'Cryptographic bill of materials in CycloneDX JSON format.', format: 'JSON', mime: 'application/json', file: 'cipherctrl-cbom.json' },
  { path: 'certificates', title: 'Certificate Expiry & Algorithm', description: 'Certificate expiry dates and algorithms in CSV format.', format: 'CSV', mime: 'text/csv', file: 'cipherctrl-certificate-expiry-algorithm.csv' },
]

function Report({ report }: { report: typeof reports[number] }) {
  const { read } = useContext(Access)
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])

  async function download() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setStatus('loading')
    try {
      const response = await read('reports/' + report.path, { signal: controller.signal })
      if (response.headers.get('content-type')?.split(';')[0].trim() !== report.mime) throw new Error('Unexpected report format')
      const contents = await response.blob()
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(contents)
      const link = document.createElement('a')
      link.href = url
      link.download = report.file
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

  return <Panel title={report.title}>
    <p className="text-muted-foreground">{report.description}</p>
    <Button variant="outline" onClick={download} disabled={status === 'loading'} aria-label={'Download ' + report.title + ' ' + report.format}>
      <Download /> Download {report.format}
    </Button>
    {status === 'loading' && <p role="status">Preparing download…</p>}
    {status === 'success' && <p role="status">Download started.</p>}
    {status === 'error' && <p role="alert">Download failed. Try again.</p>}
  </Panel>
}

export function Reports() {
  return <>
    <PageHeader title="Reports" description="Download authorized cryptographic inventory reports." />
    <div className="grid gap-4 md:grid-cols-2">{reports.map(report => <Report key={report.path} report={report} />)}</div>
  </>
}

