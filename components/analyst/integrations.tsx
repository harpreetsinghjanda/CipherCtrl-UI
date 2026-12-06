'use client'

import { useMemo } from 'react'
import { Plug } from 'lucide-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/shared/page-header'
import { useRead } from '@/lib/analyst-api'
import { Demo, GridTable, Panel, ReadStatus, controlClass, utc } from './shared'

interface LastRun {
  id: string | null; status: string | null; trigger: string | null; started_at: string | null; finished_at: string | null;
  record_count: number | null; quarantined_count: number | null;
}
interface IntegrationData {
  connectors: { type: string; version: string; display_name: string; description?: string; surface?: string; role?: string; method?: string; collects?: string; capabilities?: { test: boolean; run: boolean } }[]
  sources: { id: string; name: string; connector_type: string | null; connector_name: string; role: string | null; enabled: boolean; cron: string | null; next_run_at: string | null; last_run_at: string | null; created_at: string | null; last_run: LastRun | null }[]
  connectors_status: 'available' | 'unavailable'
  sources_status: 'available' | 'unavailable'
  demo?: boolean
}

const categories = ['Code repositories', 'Cloud platforms', 'IAM platforms', 'Network discovery', 'PKI and certificate management', 'KMS and HSM', 'ITSM', 'DevOps and CI/CD', 'Other connectors'] as const
type Category = typeof categories[number]
const categoryByType: Record<string, Category> = {
  github: 'Code repositories', github_app: 'Code repositories', gitlab: 'Code repositories', bitbucket: 'Code repositories', azure_repos: 'Code repositories',
  fixture_repository: 'Code repositories', fixture_code_scanner: 'Code repositories',
  aws: 'Cloud platforms', aws_cloud: 'Cloud platforms', azure: 'Cloud platforms', azure_cloud: 'Cloud platforms', gcp: 'Cloud platforms',
  okta: 'IAM platforms', entra_id: 'IAM platforms', azure_ad: 'IAM platforms', keycloak: 'IAM platforms', ping_identity: 'IAM platforms', fixture_iam_scanner: 'IAM platforms',
  netscan: 'Network discovery', network_scan: 'Network discovery', hostscan: 'Network discovery', fixture_network_scanner: 'Network discovery', fixture_infrastructure_scanner: 'Network discovery', fixture_tls: 'Network discovery',
  pki: 'PKI and certificate management', venafi: 'PKI and certificate management', digicert: 'PKI and certificate management', certificate_discovery: 'PKI and certificate management',
  aws_kms: 'KMS and HSM', azure_key_vault: 'KMS and HSM', gcp_kms: 'KMS and HSM', hsm: 'KMS and HSM', pkcs11: 'KMS and HSM', fixture_cloud_kms_scanner: 'KMS and HSM',
  servicenow: 'ITSM', jira_service_management: 'ITSM', cmdb: 'ITSM', fixture_cmdb: 'ITSM',
  jenkins: 'DevOps and CI/CD', github_actions: 'DevOps and CI/CD', gitlab_ci: 'DevOps and CI/CD', circleci: 'DevOps and CI/CD',
}

function categoryFor(type: string): Category {
  return categoryByType[type.trim().toLowerCase().replaceAll('-', '_')] ?? 'Other connectors'
}

function sourceStatus(source: IntegrationData['sources'][number]): string {
  if (!source.last_run) return source.last_run_at ? 'unavailable' : 'never_run'
  return source.last_run.status ?? 'unavailable'
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    not_configured: 'Not configured', never_run: 'Never run', queued: 'Queued', running: 'Running', processing: 'Processing',
    completed: 'Completed', partial: 'Partial', failed: 'Failed', unavailable: 'Unavailable', mixed: 'Mixed outcomes',
  }
  return labels[status] ?? 'Unavailable'
}

function timestamp(value: string | null | undefined) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Unavailable'
  return <time dateTime={value} title={new Date(value).toISOString()}>{utc(value)}</time>
}

export function Integrations() {
  const result = useRead<IntegrationData>('integrations/sources')
  const data = result.data
  const router = useRouter()
  const pathname = usePathname()
  const search = useSearchParams()
  const selected = search.get('category')
  const selectedCategory = selected && categories.includes(selected as Category) ? selected as Category : 'All categories'
  const sourceByType = useMemo(() => {
    const groups = new Map<string, IntegrationData['sources']>()
    for (const source of data?.sources ?? []) {
      const key = source.connector_type ?? ''
      groups.set(key, [...(groups.get(key) ?? []), source])
    }
    return groups
  }, [data?.sources])
  const groups = new Map<Category, IntegrationData['connectors']>()
  for (const connector of data?.connectors ?? []) {
    const category = categoryFor(connector.type)
    groups.set(category, [...(groups.get(category) ?? []), connector])
  }
  const shownGroups = selectedCategory === 'All categories'
    ? categories.flatMap(category => groups.has(category) ? [[category, groups.get(category)!] as const] : [])
    : groups.has(selectedCategory) ? [[selectedCategory, groups.get(selectedCategory)!] as const] : []

  function changeCategory(category: string) {
    const params = new URLSearchParams(search.toString())
    if (category === 'All categories') params.delete('category')
    else params.set('category', category)
    router.replace(pathname + (params.size ? '?' + params.toString() : ''), { scroll: false })
  }

  return <>
    <PageHeader title="Integrations" description="Review registered connector types and configured workspace source instances." />
    <ReadStatus {...result} />
    {data && <>
      <Demo enabled={data.demo} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="grid gap-1 text-sm">Category
          <select className={controlClass} value={selectedCategory} onChange={event => changeCategory(event.target.value)}>
            <option>All categories</option>{categories.map(category => <option key={category}>{category}</option>)}
          </select>
        </label>
        <p className="text-sm text-muted-foreground">Catalogue filtering leaves the full configured source list visible below.</p>
      </div>
      <section className="space-y-4" aria-labelledby="connectors-heading">
        <h2 id="connectors-heading" className="font-semibold">Registered connector catalogue</h2>
        {data.connectors_status === 'unavailable' ? <div className="flex items-center gap-3"><p role="status">Connector catalogue unavailable.</p><Button variant="outline" size="sm" onClick={result.reload}>Retry</Button></div> : data.connectors.length === 0 ? <p role="status">No connectors reported.</p> : shownGroups.length === 0 ? <p role="status">No registered connectors in this category.</p> : shownGroups.map(([category, connectors]) => <div key={category} className="space-y-3">
          <h3 className="text-sm font-medium">{category}</h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{connectors.map(connector => {
            const sources = sourceByType.get(connector.type) ?? []
            const statuses = Array.from(new Set(sources.map(sourceStatus)))
            const latestState = data.sources_status === 'unavailable' ? 'unavailable' : sources.length === 0 ? 'not_configured' : statuses.length === 1 ? statuses[0] : 'mixed'
            const enabled = sources.filter(source => source.enabled).length
            return <Panel key={connector.type + connector.version} title={connector.display_name}>
              <p className="flex items-start gap-2 text-sm text-muted-foreground"><Plug aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />{connector.description || 'No description supplied.'}</p>
              <div className="flex flex-wrap gap-2"><Badge variant="outline">Version {connector.version}</Badge>
                <Badge variant="outline">{connector.role === 'context' ? 'Context' : connector.role === 'discovery' ? 'Discovery' : 'Role unavailable'}</Badge>
                {connector.surface && <Badge variant="outline">{connector.surface}</Badge>}</div>
              {connector.method && <p className="text-xs text-muted-foreground">Method: {connector.method}</p>}
              {connector.collects && <p className="text-xs text-muted-foreground">Collects: {connector.collects}</p>}
              <dl className="grid grid-cols-2 gap-2 text-sm"><div><dt className="text-muted-foreground">Configured source instances</dt><dd>{data.sources_status === 'unavailable' ? 'Unavailable' : sources.length}</dd></div>
                <div><dt className="text-muted-foreground">Schedules enabled</dt><dd>{data.sources_status === 'unavailable' ? 'Unavailable' : sources.length ? `${enabled} of ${sources.length}` : 'None'}</dd></div></dl>
              <div className="flex flex-wrap gap-2"><Badge variant="outline">{statusLabel(latestState)}</Badge>
                {statuses.map(status => <Badge key={status} variant="outline">{statusLabel(status)}</Badge>)}</div>
            </Panel>
          })}</div>
        </div>)}
      </section>
      <section className="space-y-3" aria-labelledby="sources-heading">
        <div><h2 id="sources-heading" className="font-semibold">Configured sources</h2><p className="text-sm text-muted-foreground">Schedule state and latest run outcome are shown separately. A completed run does not indicate current connection health.</p></div>
        {data.sources_status === 'unavailable' ? <div className="flex items-center gap-3"><p role="status">Configured source list unavailable.</p><Button variant="outline" size="sm" onClick={result.reload}>Retry</Button></div> : data.sources.length ? <GridTable label="Configured sources" columns={['Source name', 'Connector', 'Role', 'Schedule', 'Next scheduled run', 'Latest run outcome', 'Latest run finished', 'Last run timestamp']} rows={data.sources.map(source => ({
          id: source.id, cells: [source.name, source.connector_name, source.role ?? 'Unavailable', source.enabled ? source.cron ? `Enabled · ${source.cron}` : 'Enabled · schedule unavailable' : 'Disabled',
            timestamp(source.next_run_at), <Badge key="status" variant="outline">{statusLabel(sourceStatus(source))}</Badge>,
            timestamp(source.last_run?.finished_at), timestamp(source.last_run_at)],
        }))} /> : <p role="status">No sources configured.</p>}
      </section>
      <p className="text-xs text-muted-foreground">Source administration, credential changes, tests, and sync actions are unavailable in this read-only view.</p>
    </>}
  </>
}
