'use client'

import { useMemo, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Download, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PageHeader, Meter } from '@/components/shared/page-header'
import { DataTable, type Column } from '@/components/shared/data-table'
import { FilterSelect } from '@/components/shared/filter-select'
import { QuantumBadge, SeverityBadge, StatusBadge } from '@/components/shared/badges'
import { AssetDetailSheet } from './asset-detail'
import { APPLICATIONS, ASSETS, CERTIFICATES, appName } from '@/lib/data'
import { APP_RISKS, assetRisk, daysUntil, type AppRisk } from '@/lib/risk'
import { ALGORITHMS, algo, isQuantumExposed, QUANTUM_LABEL } from '@/lib/algorithms'
import { exportCSV, formatDate, relativeTime } from '@/lib/format'
import type { Certificate, CryptoAsset } from '@/lib/types'

const TABS = [
  { value: 'all', label: 'All assets' },
  { value: 'applications', label: 'Applications' },
  { value: 'algorithms', label: 'Algorithms' },
  { value: 'keys', label: 'Keys' },
  { value: 'certificates', label: 'Certificates' },
  { value: 'libraries', label: 'Libraries' },
  { value: 'protocols', label: 'Protocols' },
  { value: 'endpoints', label: 'Endpoints' },
  { value: 'third-party', label: 'Third-party' },
  { value: 'unmapped', label: 'Unmapped' },
  { value: 'history', label: 'Asset history' },
] as const

const TYPE_FOR_TAB: Record<string, CryptoAsset['type']> = {
  keys: 'Key',
  libraries: 'Library',
  protocols: 'Protocol',
  endpoints: 'Endpoint',
  'third-party': 'Third-party',
}

const assetColumns: Column<CryptoAsset>[] = [
  {
    key: 'name',
    header: 'Asset',
    sortValue: (a) => a.name,
    cell: (a) => (
      <div className="flex max-w-72 flex-col">
        <span className="truncate font-medium">{a.name}</span>
        <span className="font-mono text-[11px] text-muted-foreground">{a.id}</span>
      </div>
    ),
  },
  { key: 'type', header: 'Type', sortValue: (a) => a.type, cell: (a) => <span className="text-xs">{a.type}</span>, className: 'hidden md:table-cell' },
  { key: 'app', header: 'Application', sortValue: (a) => appName(a.appId), cell: (a) => (a.appId ? <span className="text-xs">{appName(a.appId)}</span> : <StatusBadge status="Unmapped" tone="warning" />) },
  {
    key: 'alg',
    header: 'Algorithm',
    sortValue: (a) => a.algorithm,
    cell: (a) => (
      <span className="font-mono text-xs">
        {a.algorithm}
        {a.keySize ? <span className="text-muted-foreground"> /{a.keySize}</span> : null}
      </span>
    ),
  },
  { key: 'q', header: 'Quantum', sortValue: (a) => assetRisk(a).quantum, cell: (a) => <QuantumBadge status={assetRisk(a).quantum} />, className: 'hidden lg:table-cell' },
  { key: 'src', header: 'Source', sortValue: (a) => a.source, cell: (a) => <span className="text-xs">{a.source}</span>, className: 'hidden xl:table-cell' },
  { key: 'env', header: 'Env', sortValue: (a) => a.environment, cell: (a) => <span className="text-xs">{a.environment}</span>, className: 'hidden xl:table-cell' },
  { key: 'seen', header: 'Last seen', sortValue: (a) => a.lastObserved, cell: (a) => <span className="text-xs text-muted-foreground">{relativeTime(a.lastObserved)}</span>, className: 'hidden lg:table-cell' },
  { key: 'risk', header: 'Risk', sortValue: (a) => assetRisk(a).score, cell: (a) => <SeverityBadge severity={assetRisk(a).severity} score={assetRisk(a).score} /> },
]

function assetRow(a: CryptoAsset) {
  const r = assetRisk(a)
  return {
    id: a.id,
    name: a.name,
    type: a.type,
    application: appName(a.appId),
    environment: a.environment,
    algorithm: a.algorithm,
    keySize: a.keySize ?? '',
    purpose: a.purpose,
    source: a.source,
    location: a.location,
    quantum: QUANTUM_LABEL[r.quantum],
    riskScore: r.score,
    severity: r.severity,
    recommendation: r.recommendation,
    firstDiscovered: a.firstDiscovered,
    lastObserved: a.lastObserved,
    confidence: a.confidence,
  }
}

export function CryptoBom() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const tab = params.get('tab') ?? 'all'
  const assetParam = params.get('asset')
  const [q, setQ] = useState('')
  const [quantum, setQuantum] = useState(params.get('quantum') ?? 'all')
  const [severity, setSeverity] = useState(params.get('severity') ?? 'all')
  const [source, setSource] = useState('all')
  const [env, setEnv] = useState('all')
  const [selected, setSelected] = useState<Set<string>>(new Set())

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params.toString())
    if (value) next.set(key, value)
    else next.delete(key)
    router.replace(`${pathname}?${next.toString()}`, { scroll: false })
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return ASSETS.filter((a) => {
      if (tab === 'unmapped' && a.appId) return false
      if (TYPE_FOR_TAB[tab] && a.type !== TYPE_FOR_TAB[tab]) return false
      const r = assetRisk(a)
      if (quantum === 'vulnerable' && !isQuantumExposed(r.quantum)) return false
      if (quantum !== 'all' && quantum !== 'vulnerable' && r.quantum !== quantum) return false
      if (severity !== 'all' && r.severity !== severity) return false
      if (source !== 'all' && a.source !== source) return false
      if (env !== 'all' && a.environment !== env) return false
      if (needle && ![a.id, a.name, a.algorithm, appName(a.appId), a.location, a.sourceSystem].some((v) => v.toLowerCase().includes(needle))) return false
      return true
    })
  }, [q, quantum, severity, source, env, tab])

  const filtersActive = q || quantum !== 'all' || severity !== 'all' || source !== 'all' || env !== 'all'
  const showAssetTable = tab === 'all' || tab === 'unmapped' || TYPE_FOR_TAB[tab]

  return (
    <>
      <PageHeader
        title="CryptoBOM"
        description={`Cryptographic Bill of Materials - ${ASSETS.length} assets across ${APPLICATIONS.length} applications, continuously updated from every connected discovery source.`}
        actions={
          <Button
            variant="outline"
            onClick={() => {
              exportCSV('ciphertrl-cryptobom.csv', ASSETS.map(assetRow))
              toast.success('CryptoBOM exported', { description: `${ASSETS.length} assets written to CSV.` })
            }}
          >
            <Download data-icon="inline-start" />
            Export CryptoBOM
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={(v) => setParam('tab', v === 'all' ? null : (v as string))}>
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <TabsList variant="line" className="w-max">
            {TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>

      {showAssetTable && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by asset, ID, algorithm, application, path..." className="pl-8" aria-label="Search assets" />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <FilterSelect
                label="Quantum"
                value={quantum}
                onChange={setQuantum}
                options={[
                  { value: 'vulnerable', label: 'Vulnerable / weak' },
                  { value: 'hybrid', label: 'Hybrid PQC' },
                  { value: 'resistant', label: 'Resistant' },
                  { value: 'review', label: 'Review' },
                ]}
              />
              <FilterSelect label="Risk" value={severity} onChange={setSeverity} options={['critical', 'high', 'medium', 'low']} className="w-full sm:w-36" />
              <FilterSelect label="Source" value={source} onChange={setSource} options={['Code', 'Network', 'IAM', 'Cloud', 'Infrastructure', 'PKI']} className="w-full sm:w-40" />
              <FilterSelect label="Env" value={env} onChange={setEnv} options={['Production', 'Staging', 'Development', 'DR']} className="w-full sm:w-40" />
            </div>
          </div>
          <div className="flex min-h-8 flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">{filtered.length} assets</span>
            {filtersActive && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQ('')
                  setQuantum('all')
                  setSeverity('all')
                  setSource('all')
                  setEnv('all')
                }}
              >
                <X data-icon="inline-start" />
                Clear filters
              </Button>
            )}
            {selected.size > 0 && (
              <div className="ml-auto flex items-center gap-2">
                <span className="text-muted-foreground">{selected.size} selected</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    exportCSV('ciphertrl-selected-assets.csv', ASSETS.filter((a) => selected.has(a.id)).map(assetRow))
                    toast.success(`${selected.size} assets exported`)
                  }}
                >
                  Export selected
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    toast.success(`${selected.size} assets tagged for migration review`)
                    setSelected(new Set())
                  }}
                >
                  Tag for review
                </Button>
              </div>
            )}
          </div>
          <DataTable
            label="Cryptographic assets"
            rows={filtered}
            columns={assetColumns}
            getRowId={(a) => a.id}
            onRowClick={(a) => setParam('asset', a.id)}
            selectable
            selected={selected}
            onSelectedChange={setSelected}
            initialSort={{ key: 'risk', dir: 'desc' }}
            emptyTitle={tab === 'unmapped' ? 'No unmapped assets match' : 'No assets match these filters'}
          />
        </section>
      )}

      {tab === 'applications' && <ApplicationsTab />}
      {tab === 'algorithms' && <AlgorithmsTab />}
      {tab === 'certificates' && <CertificatesTab onOpen={(id) => setParam('asset', id)} />}
      {tab === 'history' && <HistoryTab onOpen={(id) => setParam('asset', id)} />}

      <AssetDetailSheet assetId={assetParam} onClose={() => setParam('asset', null)} />
    </>
  )
}

function ApplicationsTab() {
  const cols: Column<AppRisk>[] = [
    {
      key: 'name',
      header: 'Application',
      sortValue: (r) => r.app.name,
      cell: (r) => (
        <div className="flex flex-col">
          <Link href={`/risk?app=${r.app.id}`} className="font-medium hover:underline">
            {r.app.name}
          </Link>
          <span className="text-[11px] text-muted-foreground">
            {r.app.id} - {r.app.businessUnit}
          </span>
        </div>
      ),
    },
    { key: 'crit', header: 'Criticality', sortValue: (r) => ['low', 'medium', 'high', 'critical'].indexOf(r.app.criticality), cell: (r) => <span className="text-xs capitalize">{r.app.criticality}</span>, className: 'hidden md:table-cell' },
    { key: 'data', header: 'Data', sortValue: (r) => r.app.dataSensitivity, cell: (r) => <span className="text-xs">{r.app.dataSensitivity} / {r.app.confidentialityYears}y</span>, className: 'hidden lg:table-cell' },
    { key: 'assets', header: 'Assets', sortValue: (r) => r.assets.length, cell: (r) => <span className="font-mono text-xs">{r.assets.length}</span> },
    { key: 'vuln', header: 'Vulnerable', sortValue: (r) => r.vulnerable, cell: (r) => <span className="font-mono text-xs text-critical">{r.vulnerable}</span> },
    { key: 'owner', header: 'Owner', sortValue: (r) => r.app.technicalOwner, cell: (r) => <span className="text-xs">{r.app.technicalOwner}</span>, className: 'hidden xl:table-cell' },
    {
      key: 'ready',
      header: 'Readiness',
      sortValue: (r) => r.readiness,
      cell: (r) => (
        <div className="flex w-24 flex-col gap-1">
          <span className="text-[11px] tabular-nums">{r.readiness}%</span>
          <Meter value={r.readiness} tone="success" />
        </div>
      ),
      className: 'hidden sm:table-cell',
    },
    { key: 'risk', header: 'Risk', sortValue: (r) => r.score, cell: (r) => <SeverityBadge severity={r.severity} score={r.score} /> },
  ]
  return <DataTable label="Applications" rows={APP_RISKS} columns={cols} getRowId={(r) => r.app.id} initialSort={{ key: 'risk', dir: 'desc' }} />
}

function AlgorithmsTab() {
  const rows = Object.values(ALGORITHMS)
    .map((m) => ({ meta: m, count: ASSETS.filter((a) => a.algorithm === m.name).length, apps: new Set(ASSETS.filter((a) => a.algorithm === m.name).map((a) => a.appId)).size }))
    .filter((r) => r.count > 0)
  const cols: Column<(typeof rows)[number]>[] = [
    { key: 'name', header: 'Algorithm', sortValue: (r) => r.meta.name, cell: (r) => <span className="font-mono text-xs font-medium">{r.meta.name}</span> },
    { key: 'family', header: 'Family', sortValue: (r) => r.meta.family, cell: (r) => <span className="text-xs">{r.meta.family}</span>, className: 'hidden md:table-cell' },
    { key: 'purpose', header: 'Purpose', sortValue: (r) => r.meta.purpose, cell: (r) => <span className="text-xs">{r.meta.purpose}</span> },
    { key: 'q', header: 'Quantum status', sortValue: (r) => r.meta.quantum, cell: (r) => <QuantumBadge status={r.meta.quantum} /> },
    { key: 'count', header: 'Assets', sortValue: (r) => r.count, cell: (r) => <span className="font-mono text-xs">{r.count}</span> },
    { key: 'apps', header: 'Apps', sortValue: (r) => r.apps, cell: (r) => <span className="font-mono text-xs">{r.apps}</span>, className: 'hidden sm:table-cell' },
    { key: 'target', header: 'Migration target', cell: (r) => <span className="text-xs">{r.meta.target}</span>, className: 'hidden lg:table-cell' },
  ]
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-3xl text-sm text-muted-foreground">
        RSA and ECC (ECDH, ECDSA, Ed25519) are vulnerable to a cryptographically relevant quantum computer. ML-KEM is used for key establishment; ML-DSA and SLH-DSA are post-quantum signatures. AES-256 and SHA-384/512 retain strong margins. TLS 1.3 itself is
        not classified as vulnerable - its negotiated key exchange and signatures are assessed instead.
      </p>
      <DataTable label="Algorithms" rows={rows} columns={cols} getRowId={(r) => r.meta.name} initialSort={{ key: 'count', dir: 'desc' }} pageSize={20} />
    </div>
  )
}

function CertificatesTab({ onOpen }: { onOpen: (assetId: string) => void }) {
  const [filter, setFilter] = useState('all')
  const rows = CERTIFICATES.filter((c) => {
    const d = daysUntil(c.validTo)
    if (filter === '90') return d <= 90
    if (filter === 'vulnerable') return isQuantumExposed(algo(c.publicKeyAlg).quantum)
    if (filter === 'long') return (new Date(c.validTo).getTime() - new Date(c.validFrom).getTime()) / 86400000 > 397
    return true
  })
  const cols: Column<Certificate>[] = [
    {
      key: 'cn',
      header: 'Common name',
      sortValue: (c) => c.commonName,
      cell: (c) => (
        <div className="flex max-w-64 flex-col">
          <span className="truncate font-mono text-xs font-medium">{c.commonName}</span>
          <span className="truncate text-[11px] text-muted-foreground">{c.issuer}</span>
        </div>
      ),
    },
    { key: 'app', header: 'Application', sortValue: (c) => appName(c.appId), cell: (c) => <span className="text-xs">{appName(c.appId)}</span>, className: 'hidden md:table-cell' },
    { key: 'key', header: 'Public key', sortValue: (c) => c.publicKeyAlg, cell: (c) => <span className="font-mono text-xs">{c.publicKeyAlg} {c.keySize}</span> },
    { key: 'sig', header: 'Signature', sortValue: (c) => c.signatureAlg, cell: (c) => <span className="font-mono text-xs">{c.signatureAlg}</span>, className: 'hidden lg:table-cell' },
    { key: 'serial', header: 'Serial / fingerprint', cell: (c) => <span className="font-mono text-[11px] text-muted-foreground">{c.serial.slice(0, 11)} / {c.fingerprint.slice(0, 11)}</span>, className: 'hidden xl:table-cell' },
    { key: 'sans', header: 'SANs', cell: (c) => <span className="text-xs">{c.sans.length}</span>, className: 'hidden xl:table-cell' },
    { key: 'q', header: 'Quantum', sortValue: (c) => algo(c.publicKeyAlg).quantum, cell: (c) => <QuantumBadge status={algo(c.publicKeyAlg).quantum} />, className: 'hidden sm:table-cell' },
    {
      key: 'exp',
      header: 'Expires',
      sortValue: (c) => daysUntil(c.validTo),
      cell: (c) => {
        const d = daysUntil(c.validTo)
        return <StatusBadge status={d < 0 ? 'Expired' : `${d}d - ${formatDate(c.validTo)}`} tone={d <= 30 ? 'critical' : d <= 90 ? 'warning' : 'muted'} />
      },
    },
  ]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect
          label="Certificates"
          value={filter}
          onChange={setFilter}
          options={[
            { value: '90', label: 'Expiring in 90 days' },
            { value: 'vulnerable', label: 'Quantum-vulnerable key' },
            { value: 'long', label: 'Long-lived (>397d)' },
          ]}
          className="w-full sm:w-64"
        />
        <Badge variant="secondary">{rows.length} certificates</Badge>
      </div>
      <DataTable
        label="Certificates"
        rows={rows}
        columns={cols}
        getRowId={(c) => c.id}
        onRowClick={(c) => {
          const asset = ASSETS.find((a) => a.type === 'Certificate' && a.certificateIds.includes(c.id))
          if (asset) onOpen(asset.id)
        }}
        initialSort={{ key: 'exp', dir: 'asc' }}
      />
    </div>
  )
}

function HistoryTab({ onOpen }: { onOpen: (assetId: string) => void }) {
  const events = ASSETS.flatMap((a) => [
    { id: `${a.id}-new`, assetId: a.id, time: a.firstDiscovered, event: 'First discovered', detail: `${a.name} via ${a.sourceSystem}` },
    { id: `${a.id}-seen`, assetId: a.id, time: a.lastObserved, event: 'Re-observed', detail: `${a.algorithm} still in use at ${a.location}` },
  ])
  const cols: Column<(typeof events)[number]>[] = [
    { key: 'time', header: 'Time', sortValue: (e) => e.time, cell: (e) => <span className="text-xs whitespace-nowrap">{formatDate(e.time)}</span> },
    { key: 'event', header: 'Event', sortValue: (e) => e.event, cell: (e) => <StatusBadge status={e.event} tone={e.event === 'First discovered' ? 'info' : 'muted'} /> },
    { key: 'asset', header: 'Asset', sortValue: (e) => e.assetId, cell: (e) => <span className="font-mono text-xs">{e.assetId}</span> },
    { key: 'detail', header: 'Detail', cell: (e) => <span className="line-clamp-1 text-xs text-muted-foreground">{e.detail}</span>, className: 'hidden md:table-cell' },
  ]
  return <DataTable label="Asset history" rows={events} columns={cols} getRowId={(e) => e.id} onRowClick={(e) => onOpen(e.assetId)} initialSort={{ key: 'time', dir: 'desc' }} pageSize={15} />
}
