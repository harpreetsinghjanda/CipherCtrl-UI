'use client'

import { useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Code2, Globe, KeyRound, Cloud, Server, ShieldCheck, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { PageHeader, KpiCard } from '@/components/shared/page-header'
import { DataTable, type Column } from '@/components/shared/data-table'
import { QuantumBadge, StatusBadge } from '@/components/shared/badges'
import { ScanWizard } from './scan-wizard'
import { CorrelationReview } from './correlation-review'
import { ASSETS, CLOUD_FINDINGS, CODE_FINDINGS, IAM_FINDINGS, INFRA_FINDINGS, NETWORK_FINDINGS, appName } from '@/lib/data'
import { algo } from '@/lib/algorithms'
import { formatDateTime, relativeTime } from '@/lib/format'
import { useStore } from '@/lib/store'
import type { CloudFinding, CodeFinding, IamFinding, InfraFinding, NetworkFinding, ScanRun, Source } from '@/lib/types'

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'code', label: 'Code' },
  { value: 'network', label: 'Network' },
  { value: 'iam', label: 'IAM' },
  { value: 'cloud', label: 'Cloud & KMS' },
  { value: 'infrastructure', label: 'Infrastructure' },
  { value: 'scans', label: 'Scan history' },
  { value: 'correlation', label: 'Correlation review' },
]

const SOURCE_CARDS: { source: Source; icon: typeof Code2; tab: string; findings: number; label: string }[] = [
  { source: 'Code', icon: Code2, tab: 'code', findings: CODE_FINDINGS.length, label: 'API calls across repositories' },
  { source: 'Network', icon: Globe, tab: 'network', findings: NETWORK_FINDINGS.length, label: 'TLS / SSH endpoints' },
  { source: 'IAM', icon: KeyRound, tab: 'iam', findings: IAM_FINDINGS.length, label: 'Federation signing keys' },
  { source: 'Cloud', icon: Cloud, tab: 'cloud', findings: CLOUD_FINDINGS.length, label: 'KMS / HSM keys and certs' },
  { source: 'Infrastructure', icon: Server, tab: 'infrastructure', findings: INFRA_FINDINGS.length, label: 'Hosts and runtime libraries' },
  { source: 'PKI', icon: ShieldCheck, tab: 'overview', findings: ASSETS.filter((a) => a.source === 'PKI').length, label: 'Managed certificates' },
]

const mono = (v: string | number) => <span className="font-mono text-xs">{v}</span>
const q = (alg: string) => <QuantumBadge status={algo(alg).quantum} />

const codeCols: Column<CodeFinding>[] = [
  { key: 'repo', header: 'Repository', sortValue: (f) => f.repo, cell: (f) => <div className="flex flex-col"><span className="font-mono text-xs font-medium">{f.repo}</span><span className="text-[11px] text-muted-foreground">{f.provider} - {f.branch}</span></div> },
  { key: 'file', header: 'Location', cell: (f) => <span className="font-mono text-[11px] break-all">{f.file}:{f.line}</span>, className: 'hidden lg:table-cell' },
  { key: 'api', header: 'API', sortValue: (f) => f.api, cell: (f) => mono(f.api), className: 'hidden md:table-cell' },
  { key: 'alg', header: 'Algorithm', sortValue: (f) => f.algorithm, cell: (f) => mono(f.algorithm) },
  { key: 'lang', header: 'Language', sortValue: (f) => f.language, cell: (f) => <span className="text-xs">{f.language}</span>, className: 'hidden xl:table-cell' },
  { key: 'app', header: 'Application', sortValue: (f) => appName(f.appId), cell: (f) => <span className="text-xs">{appName(f.appId)}</span>, className: 'hidden md:table-cell' },
  { key: 'q', header: 'Quantum', cell: (f) => q(f.algorithm) },
  { key: 'conf', header: 'Conf.', sortValue: (f) => f.confidence, cell: (f) => mono(`${f.confidence}%`), className: 'hidden sm:table-cell' },
]

const netCols: Column<NetworkFinding>[] = [
  { key: 'host', header: 'Endpoint', sortValue: (f) => f.host, cell: (f) => <div className="flex flex-col"><span className="font-mono text-xs font-medium">{f.host}:{f.port}</span><span className="text-[11px] text-muted-foreground">{f.ip} - {f.environment}</span></div> },
  { key: 'tls', header: 'Protocol', sortValue: (f) => f.tlsVersion, cell: (f) => <StatusBadge status={f.tlsVersion} tone={/1\.[01]|SSL/.test(f.tlsVersion) ? 'critical' : f.tlsVersion.includes('1.3') ? 'success' : 'muted'} /> },
  { key: 'cs', header: 'Cipher suite', cell: (f) => <span className="font-mono text-[11px] break-all">{f.cipherSuite}</span>, className: 'hidden xl:table-cell' },
  { key: 'kex', header: 'Key exchange', sortValue: (f) => f.kex, cell: (f) => <div className="flex flex-col items-start gap-1">{mono(f.kex)}{q(f.kex)}</div> },
  { key: 'sig', header: 'Signature', sortValue: (f) => f.sigAlg, cell: (f) => mono(f.sigAlg), className: 'hidden md:table-cell' },
  { key: 'key', header: 'Cert key', sortValue: (f) => f.keyAlg, cell: (f) => mono(`${f.keyAlg} ${f.keySize}`), className: 'hidden lg:table-cell' },
  { key: 'app', header: 'Application', sortValue: (f) => appName(f.appId), cell: (f) => <span className="text-xs">{appName(f.appId)}</span>, className: 'hidden md:table-cell' },
]

const iamCols: Column<IamFinding>[] = [
  { key: 'int', header: 'Integration', sortValue: (f) => f.integration, cell: (f) => <div className="flex flex-col"><span className="text-xs font-medium">{f.integration}</span><span className="text-[11px] text-muted-foreground">{f.provider}</span></div> },
  { key: 'proto', header: 'Protocol', sortValue: (f) => f.protocol, cell: (f) => <span className="text-xs">{f.protocol}</span> },
  { key: 'sig', header: 'Signing', sortValue: (f) => f.signingAlg, cell: (f) => mono(`${f.signingAlg} ${f.keySize}`) },
  { key: 'fed', header: 'Federation', cell: (f) => <span className="text-xs">{f.federation}</span>, className: 'hidden lg:table-cell' },
  { key: 'tok', header: 'Token lifetime', cell: (f) => <span className="text-xs">{f.tokenLifetime}</span>, className: 'hidden xl:table-cell' },
  { key: 'app', header: 'Application', sortValue: (f) => appName(f.appId), cell: (f) => <span className="text-xs">{appName(f.appId)}</span>, className: 'hidden md:table-cell' },
  { key: 'q', header: 'Quantum', cell: (f) => q(f.signingAlg) },
]

const cloudCols: Column<CloudFinding>[] = [
  { key: 'res', header: 'Resource', sortValue: (f) => f.resource, cell: (f) => <div className="flex max-w-72 flex-col"><span className="truncate font-mono text-xs font-medium">{f.resource}</span><span className="text-[11px] text-muted-foreground">{f.provider} {f.service} - {f.region}</span></div> },
  { key: 'spec', header: 'Key spec', sortValue: (f) => f.keySpec, cell: (f) => mono(f.keySpec) },
  { key: 'rot', header: 'Rotation', cell: (f) => <span className="text-xs">{f.rotation}</span>, className: 'hidden md:table-cell' },
  { key: 'hsm', header: 'HSM', sortValue: (f) => Number(f.hsmBacked), cell: (f) => <StatusBadge status={f.hsmBacked ? 'HSM-backed' : 'Software'} tone={f.hsmBacked ? 'success' : 'muted'} />, className: 'hidden lg:table-cell' },
  { key: 'app', header: 'Application', sortValue: (f) => appName(f.appId), cell: (f) => <span className="text-xs">{appName(f.appId)}</span>, className: 'hidden md:table-cell' },
  { key: 'q', header: 'Quantum', cell: (f) => q(f.keySpec) },
]

const infraCols: Column<InfraFinding>[] = [
  { key: 'host', header: 'Host / workload', sortValue: (f) => f.host, cell: (f) => <div className="flex flex-col"><span className="font-mono text-xs font-medium">{f.host}</span><span className="text-[11px] text-muted-foreground">{f.kind} - {f.os}</span></div> },
  { key: 'lib', header: 'Library', sortValue: (f) => f.library, cell: (f) => mono(`${f.library} ${f.version}`) },
  { key: 'sup', header: 'Support', sortValue: (f) => Number(f.supported), cell: (f) => <StatusBadge status={f.supported ? 'Supported' : 'End of life'} tone={f.supported ? 'success' : 'critical'} /> },
  { key: 'proto', header: 'Protocols', cell: (f) => <span className="text-xs">{f.protocols.join(', ')}</span>, className: 'hidden lg:table-cell' },
  { key: 'ev', header: 'Runtime evidence', cell: (f) => <span className="line-clamp-1 font-mono text-[11px] text-muted-foreground">{f.runtimeEvidence}</span>, className: 'hidden xl:table-cell' },
  { key: 'app', header: 'Application', sortValue: (f) => appName(f.appId), cell: (f) => <span className="text-xs">{appName(f.appId)}</span>, className: 'hidden md:table-cell' },
]

export function DiscoveryCenter() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const tab = params.get('tab') ?? 'overview'
  const [wizard, setWizard] = useState(false)
  const { connectors, scans, correlations, startScan } = useStore()
  const running = scans.filter((s) => s.status === 'Running')
  const review = correlations.filter((c) => c.status === 'Needs review').length

  const scanCols: Column<ScanRun>[] = [
    { key: 'id', header: 'Scan', sortValue: (s) => s.id, cell: (s) => mono(s.id) },
    { key: 'conn', header: 'Connector', sortValue: (s) => s.connectorId, cell: (s) => <div className="flex flex-col"><span className="text-xs font-medium">{connectors.find((c) => c.id === s.connectorId)?.name ?? s.connectorId}</span><span className="text-[11px] text-muted-foreground">{s.source}</span></div> },
    { key: 'scope', header: 'Scope', cell: (s) => <span className="line-clamp-1 text-xs">{s.scope}</span>, className: 'hidden lg:table-cell' },
    { key: 'start', header: 'Started', sortValue: (s) => s.startedAt, cell: (s) => <span className="text-xs whitespace-nowrap">{formatDateTime(s.startedAt)}</span>, className: 'hidden md:table-cell' },
    { key: 'dur', header: 'Duration', cell: (s) => <span className="text-xs">{s.duration}</span>, className: 'hidden xl:table-cell' },
    {
      key: 'status',
      header: 'Status',
      sortValue: (s) => s.status,
      cell: (s) =>
        s.status === 'Running' ? (
          <div className="flex w-28 flex-col gap-1">
            <span className="text-[11px]">Running {s.progress}%</span>
            <Progress value={s.progress} aria-label={`${s.id} progress`} />
          </div>
        ) : (
          <div className="flex flex-col items-start gap-0.5">
            <StatusBadge status={s.status} />
            {s.error && <span className="max-w-56 text-[11px] text-critical">{s.error}</span>}
          </div>
        ),
    },
    { key: 'find', header: 'Findings', sortValue: (s) => s.findings, cell: (s) => mono(s.findings) },
    { key: 'new', header: 'New', sortValue: (s) => s.newAssets, cell: (s) => mono(s.newAssets), className: 'hidden sm:table-cell' },
    {
      key: 'act',
      header: 'Actions',
      cell: (s) =>
        s.status === 'Failed' || s.status === 'Partial' ? (
          <Button
            size="sm"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation()
              const id = startScan(s.connectorId, s.source, s.scope)
              toast.info(`Retrying as ${id}`)
            }}
          >
            <RefreshCw data-icon="inline-start" />
            Retry
          </Button>
        ) : null,
    },
  ]

  return (
    <>
      <PageHeader
        title="Discovery Center"
        description="Continuously discover cryptography across code, networks, identity, cloud, infrastructure and PKI. All connectors are read-only."
        actions={
          <Button onClick={() => setWizard(true)}>
            <Plus data-icon="inline-start" />
            New scan
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Connected sources" value={`${connectors.filter((c) => c.status === 'Connected' || c.status === 'Syncing').length}/${connectors.length}`} hint="Across 7 connector categories" />
        <KpiCard label="Running scans" value={running.length} hint={running.length ? running.map((s) => s.id).join(', ') : 'No active scans'} />
        <KpiCard label="Raw findings (30d)" value={CODE_FINDINGS.length + NETWORK_FINDINGS.length + IAM_FINDINGS.length + CLOUD_FINDINGS.length + INFRA_FINDINGS.length} hint={`Correlated into ${ASSETS.length} CryptoBOM assets`} />
        <KpiCard label="Awaiting correlation review" value={review} tone={review ? 'warning' : 'default'} hint="Weak or conflicting matches" />
      </div>

      <Tabs value={tab} onValueChange={(v) => router.replace(`${pathname}${v === 'overview' ? '' : `?tab=${v}`}`, { scroll: false })}>
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <TabsList variant="line" className="w-max">
            {TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
                {t.value === 'correlation' && review > 0 && <span className="ml-1 rounded-full bg-warning/20 px-1.5 text-[10px] tabular-nums">{review}</span>}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>

      {tab === 'overview' && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {SOURCE_CARDS.map((s) => {
            const sourceConnectors = connectors.filter((c) => ASSETS.some((a) => a.source === s.source) && (s.source === 'Code' ? c.category === 'Code repositories' : s.source === 'Network' ? c.category === 'Network discovery' : s.source === 'IAM' ? c.category === 'IAM platforms' : s.source === 'Cloud' ? c.category === 'Cloud platforms' || c.category === 'KMS and HSM' : s.source === 'PKI' ? c.category === 'PKI and certificate management' : c.id === 'k8s'))
            const errors = sourceConnectors.filter((c) => c.status === 'Error').length
            const last = sourceConnectors.map((c) => c.lastSync).filter(Boolean).sort().at(-1)
            const assets = ASSETS.filter((a) => a.source === s.source)
            const vulnerable = assets.filter((a) => ['vulnerable', 'weak'].includes(algo(a.algorithm).quantum)).length
            return (
              <Card key={s.source}>
                <CardHeader>
                  <div className="flex items-center gap-3">
                    <span className="flex size-9 items-center justify-center rounded-md bg-primary/10 text-primary">
                      <s.icon className="size-4" />
                    </span>
                    <div className="flex flex-col">
                      <CardTitle className="text-sm">{s.source}</CardTitle>
                      <CardDescription className="text-xs">{s.label}</CardDescription>
                    </div>
                    {errors > 0 ? <span className="ml-auto"><StatusBadge status={`${errors} error`} tone="critical" /></span> : <span className="ml-auto"><StatusBadge status="Healthy" tone="success" /></span>}
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <dl className="grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <dt className="text-[11px] text-muted-foreground">Findings</dt>
                      <dd className="font-mono">{s.findings}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-muted-foreground">Assets</dt>
                      <dd className="font-mono">{assets.length}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-muted-foreground">Vulnerable</dt>
                      <dd className="font-mono text-critical">{vulnerable}</dd>
                    </div>
                  </dl>
                  <p className="text-xs text-muted-foreground">
                    {sourceConnectors.length} connectors - last sync {relativeTime(last)}
                  </p>
                  <div className="flex gap-2">
                    {s.tab !== 'overview' && (
                      <Button size="sm" variant="outline" onClick={() => router.replace(`${pathname}?tab=${s.tab}`, { scroll: false })}>
                        View findings
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setWizard(true)}>
                      Scan now
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {tab === 'code' && <DataTable label="Code findings" rows={CODE_FINDINGS} columns={codeCols} getRowId={(f) => f.id} onRowClick={(f) => router.push(`/cryptobom?asset=${f.assetId}`)} />}
      {tab === 'network' && <DataTable label="Network findings" rows={NETWORK_FINDINGS} columns={netCols} getRowId={(f) => f.id} onRowClick={(f) => router.push(`/cryptobom?asset=${f.assetId}`)} />}
      {tab === 'iam' && <DataTable label="IAM findings" rows={IAM_FINDINGS} columns={iamCols} getRowId={(f) => f.id} onRowClick={(f) => router.push(`/cryptobom?asset=${f.assetId}`)} />}
      {tab === 'cloud' && <DataTable label="Cloud findings" rows={CLOUD_FINDINGS} columns={cloudCols} getRowId={(f) => f.id} onRowClick={(f) => router.push(`/cryptobom?asset=${f.assetId}`)} />}
      {tab === 'infrastructure' && <DataTable label="Infrastructure findings" rows={INFRA_FINDINGS} columns={infraCols} getRowId={(f) => f.id} onRowClick={(f) => router.push(`/cryptobom?asset=${f.assetId}`)} />}
      {tab === 'scans' && <DataTable label="Scan history" rows={scans} columns={scanCols} getRowId={(s) => s.id} initialSort={{ key: 'start', dir: 'desc' }} />}
      {tab === 'correlation' && <CorrelationReview />}

      <ScanWizard open={wizard} onOpenChange={setWizard} />
    </>
  )
}
