'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/shared/page-header'
import { normalizeAssetId } from '@/apps/bff/src/asset-id'
import { useRead } from '@/lib/analyst-api'
import { Demo, GridTable, Pagination, Panel, ReadStatus, linkClass } from './shared'

interface RiskAsset {
  id: string; name: string; score: number | null; factors: { name: string; value: number }[]
  application?: string | null; severity?: string | null; quantum_status?: string | null; hndl?: boolean | null
  top_use?: { name: string; key_size: number | null } | null
}
interface RiskData {
  items: RiskAsset[]; total: number; scale: { min: number; max: number; higherIsRiskier: boolean }; demo?: boolean; has_more?: boolean
}
interface ApplicationRisk {
  id: string; name: string; business_unit: string | null; risk_score: number | null; severity: string | null
  assessed_assets: number | null; vulnerable_assets: number | null; hndl: boolean | null; readiness: number | null
}
interface ApplicationRiskPage { total: number; items: ApplicationRisk[]; demo?: boolean }

function displayCount(value: number | null | undefined) { return value == null ? 'Unavailable' : value.toLocaleString() }

function offsetFrom(search: URLSearchParams) {
  const raw = search.get('asset_offset')
  if (!raw || !/^\d+$/.test(raw)) return 0
  const value = Number(raw)
  return Number.isSafeInteger(value) && value <= 10000 ? value : 0
}

function applicationOffsetFrom(search: URLSearchParams) {
  const raw = search.get('application_offset')
  if (!raw || !/^\d+$/.test(raw)) return 0
  const value = Number(raw)
  return Number.isSafeInteger(value) && value <= 10000 ? value : 0
}

export function Risk() {
  const search = useSearchParams()
  const [selected, setSelected] = useState<string>()
  const limit = 10
  const offset = offsetFrom(search)
  const applicationLimit = 10
  const applicationOffset = applicationOffsetFrom(search)
  const query = `?limit=${limit}&offset=${offset}`
  const result = useRead<RiskData>('risk' + query)
  const applications = useRead<ApplicationRiskPage>(`risk/applications?limit=${applicationLimit}&offset=${applicationOffset}`)
  const data = result.data
  const items = data?.items ?? []
  const asset = items.find(item => item.id === selected) ?? items[0]
  const detail = useRead<RiskAsset>(asset && !data?.demo ? 'risk?asset=' + encodeURIComponent(asset.id) : null)
  const factors = data?.demo ? asset?.factors : detail.data?.id === asset?.id ? detail.data?.factors : undefined
  const appItems = applications.data?.items ?? []

  function pageHref(next: number) {
    const params = new URLSearchParams(search.toString())
    if (next) params.set('asset_offset', String(next))
    else params.delete('asset_offset')
    return '/risk' + (params.size ? '?' + params.toString() : '')
  }

  function applicationPageHref(next: number) {
    const params = new URLSearchParams(search.toString())
    if (next) params.set('application_offset', String(next))
    else params.delete('application_offset')
    return '/risk' + (params.size ? '?' + params.toString() : '')
  }

  return <>
    <PageHeader title="Risk Prioritization" description="Compare application readiness and the highest-risk assessed cryptographic assets." />
    <section className="space-y-3" aria-labelledby="application-risk-title">
      <div><h2 id="application-risk-title" className="font-semibold">Highest-risk applications</h2><p className="text-sm text-muted-foreground">Applications are shown in the API’s risk order. Null scores and readiness remain unavailable.</p></div>
      <ReadStatus {...applications} />
      {applications.data && <>
        <Demo enabled={applications.data.demo} />
        {appItems.length ? <>
          <p className="text-sm text-muted-foreground">Showing {applicationOffset + 1}–{applicationOffset + appItems.length} of {applications.data.total} applications.</p>
          <GridTable label="Application risk scores" columns={['Application', 'Business unit', 'Risk score', 'Severity', 'Assessed assets', 'Vulnerable assets', 'HNDL exposure', 'Readiness']} rows={appItems.map(app => ({
            id: app.id, cells: [app.name, app.business_unit || 'Unavailable', app.risk_score ?? 'Unavailable',
              app.severity ? <Badge key="severity" variant="outline">{app.severity}</Badge> : 'Unavailable',
              displayCount(app.assessed_assets), displayCount(app.vulnerable_assets),
              app.hndl === null ? 'Unavailable' : app.hndl ? 'Yes' : 'No',
              app.readiness === null ? 'Unavailable' : `${app.readiness}%`],
          }))} />
          <Pagination offset={applicationOffset} limit={applicationLimit} next={applicationOffset + appItems.length < applications.data.total} href={applicationPageHref} />
        </> : <p role="status">No application risk rows reported.</p>}
      </>}
    </section>
    <section className="space-y-3" aria-labelledby="asset-risk-title">
      <div><h2 id="asset-risk-title" className="font-semibold">Highest-risk assets</h2><p className="text-sm text-muted-foreground">Scores range from {data?.scale.min ?? 0} to {data?.scale.max ?? 100}; higher scores mean greater risk.</p></div>
      <ReadStatus {...result} />
      {data && <>
        <Demo enabled={data.demo} />
        {items.length ? <>
          <GridTable label="Asset risk scores" columns={['Crypto asset', 'Application', 'Highest-risk use', 'Severity', 'Quantum status', 'HNDL', 'Risk score', 'Factors']} rows={items.map(item => ({
            id: item.id,
            cells: [<span key="asset">{normalizeAssetId(item.id) ? <Link className={linkClass} href={`/cryptobom/${item.id}`}>{item.name}</Link> : item.name}<span className="block font-mono text-xs text-muted-foreground">{item.id}</span></span>,
              item.application || 'Unavailable', item.top_use ? `${item.top_use.name}${item.top_use.key_size ? ` · ${item.top_use.key_size}-bit` : ''}` : 'Unavailable',
              item.severity ? <Badge key="severity" variant="outline">{item.severity}</Badge> : 'Unavailable', item.quantum_status || 'Unavailable',
              item.hndl === null || item.hndl === undefined ? 'Unavailable' : item.hndl ? 'Yes' : 'No', item.score ?? 'Unavailable',
              <Button key="factors" variant="ghost" size="sm" onClick={() => setSelected(item.id)}>View factors</Button>],
          }))} />
          <Pagination offset={offset} limit={limit} next={Boolean(data.has_more)} href={pageHref} />
        </> : <p role="status">No assessed assets were returned.</p>}
      </>}
    </section>
    {asset && <Panel title="Reported risk factors">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-semibold">{asset.name}</p><p>Risk score {asset.score ?? 'Unavailable'}</p></div>
      <ReadStatus {...detail} />
      {factors?.length ? <dl className="divide-y">{factors.map((factor, index) => <div className="flex justify-between gap-3 py-2" key={`${factor.name}-${index}`}><dt>{factor.name}</dt><dd>{factor.value}</dd></div>)}</dl> : factors && <p>No factors reported.</p>}
    </Panel>}
  </>
}
