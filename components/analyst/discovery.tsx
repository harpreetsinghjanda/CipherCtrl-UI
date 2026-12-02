'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { Cloud, Code, KeyRound, Network, Server, ShieldCheck } from 'lucide-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { PageHeader } from '@/components/shared/page-header'
import { useRead } from '@/lib/analyst-api'
import type { AssetPage } from './inventory'
import { Demo, GridTable, Pagination, ReadStatus, readPage, tabsClass, utc } from './shared'

const surfaces = [
  { key: 'code', label: 'Code', icon: Code, description: 'Cryptographic API calls across repositories', columns: ['Repository', 'Location', 'API', 'Algorithm', 'Language', 'Application', 'Quantum', 'Confidence'] },
  { key: 'network', label: 'Network', icon: Network, description: 'TLS and SSH endpoints', columns: ['Endpoint', 'Protocol', 'Cipher suite', 'Key exchange', 'Signature', 'Certificate key', 'Application'] },
  { key: 'iam', label: 'IAM', icon: KeyRound, description: 'Identity providers and integrations', columns: ['Integration', 'Protocol', 'Signing', 'Federation', 'Token lifetime', 'Application', 'Quantum'] },
  { key: 'cloud-kms', label: 'Cloud & KMS', icon: Cloud, description: 'Cloud keys and cryptographic resources', columns: ['Resource', 'Key spec', 'Rotation', 'HSM', 'Application', 'Quantum'] },
  { key: 'infrastructure', label: 'Infrastructure', icon: Server, description: 'Hosts, libraries and workloads', columns: ['Host / workload', 'Library', 'Support', 'Protocols', 'Runtime evidence', 'Application'] },
]
const pki = { key: 'pki', label: 'PKI', icon: ShieldCheck, description: 'Certificate authorities and issuance' }
const tabs = [{ key: 'overview', label: 'Overview' }, ...surfaces, { key: 'scans', label: 'Scan History' }]

interface Runs {
  has_next: boolean
  items: { id: string; source_name: string; surface?: string; status: string; trigger: string; started_at: string; finished_at: string | null; record_count: number; quarantined_count: number; error_count: number }[]
}

export function Discovery() {
  const pathname = usePathname()
  const router = useRouter()
  const query = useSearchParams()
  const legacy = pathname === '/discovery' && (query.has('limit') || query.has('offset'))
  const legacyQuery = new URLSearchParams()
  for (const key of ['limit', 'offset']) {
    const value = query.get(key)
    if (value !== null) legacyQuery.set(key, value)
  }
  const destination = legacy ? '/discovery/scans?' + legacyQuery : '/discovery/overview'
  useEffect(() => { if (pathname === '/discovery') router.replace(destination) }, [pathname, destination, router])
  const tab = pathname.split('/')[2] ?? (legacy ? 'scans' : 'overview')
  const surface = surfaces.find(item => item.key === tab)
  const { limit, offset } = readPage(query)
  const pageQuery = (start: number) => new URLSearchParams({ limit: String(limit), offset: String(start) }).toString()
  const apiQuery = '?' + pageQuery(offset)
  const runs = useRead<Runs>(tab === 'scans' ? 'discovery/runs' + apiQuery : null)
  const assets = useRead<AssetPage>(surface ? 'discovery/' + surface.key + apiQuery : null)
  const paging = { offset, limit, href: (start: number) => '/discovery/' + tab + '?' + pageQuery(start) }

  return <>
    <PageHeader title="Discovery Center" description="Review connected discovery surfaces and scan executions." />
    <nav aria-label="Discovery views" className={tabsClass}>{tabs.map(item => <Link key={item.key} href={'/discovery/' + item.key} aria-current={item.key === tab ? 'page' : undefined} className="rounded-md px-3 py-1.5 text-sm aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground">{item.label}</Link>)}</nav>
    {tab === 'overview' && <section aria-labelledby="connected-sources" className="space-y-3">
      <h2 id="connected-sources" className="font-semibold">Connected sources</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[...surfaces, pki].map(({ key, label, icon: Icon, description }) => {
        const card = <Card size="sm" className="h-full"><CardHeader><CardTitle><h3 className="flex items-center gap-2"><Icon className="size-4 text-primary" />{label}</h3></CardTitle></CardHeader>
          <CardContent className="space-y-3"><p>{description}</p><Badge variant="outline">Connection status unavailable</Badge></CardContent></Card>
        return key === 'pki' ? <div key={key}>{card}</div> : <Link key={key} className="rounded-xl hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" href={'/discovery/' + key}>{card}</Link>
      })}</div>
    </section>}
    {surface && <>
      <h2 className="font-semibold">{surface.label}</h2>
      <ReadStatus {...assets} />
      <Demo enabled={assets.data?.demo} />
      {assets.data && <>
        <p role="status" className="text-sm text-muted-foreground">{assets.data.items.length ? `Showing ${offset + 1}–${offset + assets.data.items.length} of ${assets.data.total} assets` : 'No assets reported for this view.'}</p>
        <GridTable label={surface.label + ' assets'} columns={surface.columns} rows={assets.data.items.map(asset => ({
          id: asset.id, cells: surface.columns.map((column, index) => index === 0 ? asset.name : column === 'Application' ? asset.application : 'Unavailable'),
        }))} />
        <Pagination {...paging} next={offset + limit < assets.data.total} />
      </>}
    </>}
    {tab === 'scans' && <>
      <h2 className="font-semibold">Scan History</h2>
      <ReadStatus {...runs} />
      {runs.data && <>
        {runs.data.items.length ? <GridTable label="Scan history" columns={['Source', 'Surface', 'Status', 'Trigger', 'Started', 'Finished', 'Records', 'Quarantined', 'Errors']}
          rows={[...runs.data.items].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)).map(run => ({
            id: run.id, cells: [run.source_name, run.surface, <Badge key="status" variant="outline">{run.status}</Badge>, run.trigger, utc(run.started_at), utc(run.finished_at), run.record_count, run.quarantined_count, run.error_count],
          }))} /> : <p role="status">No scan runs reported.</p>}
        <Pagination {...paging} next={runs.data.has_next} />
      </>}
    </>}
  </>
}

