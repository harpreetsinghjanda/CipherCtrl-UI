'use client'

import { Plug } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { PageHeader } from '@/components/shared/page-header'
import { useRead } from '@/lib/analyst-api'
import { Demo, GridTable, Panel, ReadStatus, utc } from './shared'

interface IntegrationData {
  connectors: { type: string; version: string; display_name: string; description: string; surface: string }[]
  sources: { id: string; name: string; connector_name: string; enabled: boolean; last_run_at: string | null }[]
  demo: boolean
}

export function Integrations() {
  const result = useRead<IntegrationData>('integrations/sources')
  const data = result.data
  const groups = new Map<string, IntegrationData['connectors']>()
  for (const connector of data?.connectors ?? []) {
    const surface = connector.surface?.trim() || 'Uncategorized'
    if (!groups.has(surface)) groups.set(surface, [])
    groups.get(surface)?.push(connector)
  }

  return <>
    <PageHeader title="Integrations" description="Review discovery connectors and configured sources." />
    <ReadStatus {...result} />
    {data && <>
      <Demo enabled={data.demo} />
      <section className="space-y-4" aria-labelledby="connectors-heading">
        <h2 id="connectors-heading" className="font-semibold">Connector catalogue</h2>
        {groups.size === 0 && <p role="status">No connectors reported.</p>}
        {Array.from(groups, ([surface, connectors]) => <div key={surface} className="space-y-3">
          <h3 className="text-sm font-medium capitalize">{surface}</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,22.5rem))]">{connectors.map(connector => <Panel key={connector.type + connector.version} title={connector.display_name}>
            <p className="flex items-start gap-2"><Plug className="size-4 shrink-0 text-primary" />{connector.description}</p>
            <Badge variant="outline">Version {connector.version}</Badge>
          </Panel>)}</div>
        </div>)}
      </section>
      <section className="w-full max-w-3xl space-y-3" aria-labelledby="sources-heading">
        <h2 id="sources-heading" className="font-semibold">Configured sources</h2>
        {data.sources.length ? <GridTable label="Configured sources" columns={['Source name', 'Connector', 'State', 'Last run']} rows={data.sources.map(source => ({
          id: source.id, cells: [source.name, source.connector_name, <Badge key="status" variant="outline">{source.enabled ? 'Enabled' : 'Disabled'}</Badge>, utc(source.last_run_at)],
        }))} /> : <p role="status">No sources configured.</p>}
      </section>
    </>}
  </>
}

