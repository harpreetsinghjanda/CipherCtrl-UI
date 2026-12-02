'use client'

import { useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { useStore } from '@/lib/store'
import type { Source } from '@/lib/types'

const SOURCES: { source: Source; description: string; connectors: string[]; scope: string; auth: string }[] = [
  { source: 'Code', description: 'Repositories, branches and dependency manifests', connectors: ['github', 'gitlab', 'bitbucket', 'azdo'], scope: 'northwind/payments-*, northwind/core-*', auth: 'GitHub App installation (read-only contents)' },
  { source: 'Network', description: 'Active TLS / SSH handshake scanning', connectors: ['tls-scanner', 'zeek'], scope: '10.20.0.0/16, *.northwind-fg.com:443', auth: 'Sensor enrolment token' },
  { source: 'IAM', description: 'SAML / OIDC signing keys, Kerberos, LDAPS', connectors: ['entra', 'ad', 'okta', 'ping', 'keycloak'], scope: 'All enterprise applications', auth: 'Application.Read.All (admin consent)' },
  { source: 'Cloud', description: 'KMS, HSM, certificate and load balancer services', connectors: ['aws', 'azure', 'gcp'], scope: 'Org: northwind-prod, northwind-dr', auth: 'Cross-account read-only role' },
  { source: 'Infrastructure', description: 'Hosts, containers and runtime libraries', connectors: ['k8s'], scope: 'Clusters: prod-eu-1, prod-us-2', auth: 'Agent DaemonSet service account' },
  { source: 'PKI', description: 'Certificate managers and enterprise CAs', connectors: ['venafi', 'digicert', 'adcs'], scope: 'All policy folders', auth: 'API key (read-only role)' },
]

const STEPS = ['Source', 'Connector', 'Authentication', 'Scope', 'Policy', 'Review']

export function ScanWizard({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { connectors, startScan, scans } = useStore()
  const [step, setStep] = useState(0)
  const [source, setSource] = useState<Source>('Code')
  const [connectorId, setConnectorId] = useState('github')
  const [scope, setScope] = useState(SOURCES[0].scope)
  const [deep, setDeep] = useState(true)
  const [schedule, setSchedule] = useState(true)
  const [authTested, setAuthTested] = useState<'idle' | 'testing' | 'ok'>('idle')
  const [scanId, setScanId] = useState<string | null>(null)
  const meta = SOURCES.find((s) => s.source === source)!
  const conn = connectors.find((c) => c.id === connectorId)
  const scan = scans.find((s) => s.id === scanId)

  function reset() {
    setStep(0)
    setScanId(null)
    setAuthTested('idle')
  }

  function canNext() {
    if (step === 2) return authTested === 'ok'
    if (step === 3) return scope.trim().length > 0
    return true
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        if (!o) setTimeout(reset, 200)
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{scanId ? 'Scan in progress' : 'New discovery scan'}</DialogTitle>
          <DialogDescription>{scanId ? 'Findings are normalised and correlated into the CryptoBOM as they arrive.' : 'Configure a read-only discovery scan. CipherCtrl never stores private key material.'}</DialogDescription>
        </DialogHeader>

        {!scanId && (
          <ol className="flex flex-wrap items-center gap-1 text-xs" aria-label="Wizard steps">
            {STEPS.map((s, i) => (
              <li key={s} className={cn('flex items-center gap-1.5 rounded-full border px-2 py-1', i === step && 'border-primary bg-primary/10 text-primary', i < step && 'text-muted-foreground')} aria-current={i === step ? 'step' : undefined}>
                {i < step ? <Check className="size-3" /> : <span className="tabular-nums">{i + 1}</span>}
                {s}
              </li>
            ))}
          </ol>
        )}

        <div className="min-h-56">
          {scanId && scan ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between text-sm">
                <span className="font-mono">{scan.id}</span>
                <span className="text-muted-foreground">{scan.status}</span>
              </div>
              <Progress value={scan.progress} aria-label="Scan progress" />
              <dl className="grid grid-cols-3 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Progress</dt>
                  <dd className="font-mono">{scan.progress}%</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Findings</dt>
                  <dd className="font-mono">{scan.findings}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">New assets</dt>
                  <dd className="font-mono">{scan.newAssets}</dd>
                </div>
              </dl>
              <ul className="flex flex-col gap-1.5 text-sm">
                {['Authenticated to connector', 'Enumerating scope', 'Extracting cryptographic evidence', 'Normalising algorithms', 'Correlating to CryptoBOM'].map((label, i) => {
                  const done = scan.progress >= (i + 1) * 20 || scan.status === 'Completed'
                  const active = !done && scan.progress >= i * 20
                  return (
                    <li key={label} className={cn('flex items-center gap-2', !done && !active && 'text-muted-foreground')}>
                      {done ? <Check className="size-4 text-success" /> : active ? <Loader2 className="size-4 animate-spin" /> : <span className="size-4" />}
                      {label}
                    </li>
                  )
                })}
              </ul>
              <p className="text-xs text-muted-foreground">Simulated scan - results are generated for demonstration and do not contact real systems.</p>
            </div>
          ) : step === 0 ? (
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Discovery source">
              {SOURCES.map((s) => (
                <button
                  key={s.source}
                  type="button"
                  role="radio"
                  aria-checked={source === s.source}
                  onClick={() => {
                    setSource(s.source)
                    setConnectorId(s.connectors[0])
                    setScope(s.scope)
                    setAuthTested('idle')
                  }}
                  className={cn('flex flex-col items-start gap-0.5 rounded-lg border p-3 text-left transition-colors hover:bg-muted/50', source === s.source && 'border-primary bg-primary/5')}
                >
                  <span className="text-sm font-medium">{s.source}</span>
                  <span className="text-xs text-muted-foreground">{s.description}</span>
                </button>
              ))}
            </div>
          ) : step === 1 ? (
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Connector">
              {meta.connectors.map((id) => {
                const c = connectors.find((x) => x.id === id)!
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={connectorId === id}
                    onClick={() => {
                      setConnectorId(id)
                      setAuthTested('idle')
                    }}
                    className={cn('flex items-center gap-3 rounded-lg border p-3 text-left hover:bg-muted/50', connectorId === id && 'border-primary bg-primary/5')}
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted font-mono text-[10px] font-semibold">{c.initials}</span>
                    <span className="flex flex-col">
                      <span className="text-sm font-medium">{c.name}</span>
                      <span className="text-xs text-muted-foreground">{c.status}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          ) : step === 2 ? (
            <div className="flex flex-col gap-4">
              <div className="rounded-lg border p-3 text-sm">
                <p className="font-medium">{conn?.name}</p>
                <p className="text-muted-foreground">Method: {meta.auth}</p>
                <p className="mt-1 text-xs text-muted-foreground">Credentials are held in the CipherCtrl vault and never shown after saving. Least-privilege, read-only access is required.</p>
              </div>
              <Button
                variant="outline"
                className="self-start"
                disabled={authTested === 'testing'}
                onClick={() => {
                  setAuthTested('testing')
                  setTimeout(() => setAuthTested('ok'), 1100)
                }}
              >
                {authTested === 'testing' ? <Loader2 data-icon="inline-start" className="animate-spin" /> : authTested === 'ok' ? <Check data-icon="inline-start" /> : null}
                {authTested === 'ok' ? 'Connection verified' : authTested === 'testing' ? 'Testing connection...' : 'Test connection'}
              </Button>
            </div>
          ) : step === 3 ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="scan-scope">Scan scope</Label>
              <Input id="scan-scope" value={scope} onChange={(e) => setScope(e.target.value)} />
              <p className="text-xs text-muted-foreground">Comma-separated repositories, CIDR ranges, hostnames, accounts or folders depending on the source.</p>
            </div>
          ) : step === 4 ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <Label htmlFor="deep">Deep inspection</Label>
                  <p className="text-xs text-muted-foreground">Include transitive dependencies, full certificate chains and cipher-suite enumeration.</p>
                </div>
                <Switch id="deep" checked={deep} onCheckedChange={setDeep} />
              </div>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <Label htmlFor="schedule">Continuous monitoring</Label>
                  <p className="text-xs text-muted-foreground">Re-scan daily and alert on newly introduced quantum-vulnerable cryptography.</p>
                </div>
                <Switch id="schedule" checked={schedule} onCheckedChange={setSchedule} />
              </div>
              <p className="rounded-md border bg-muted/40 p-3 text-xs">Policy applied: Northwind PQC Baseline v2 - flags RSA, ECC, DH, 3DES, MD5/SHA-1 and TLS below 1.2.</p>
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {[
                ['Source', source],
                ['Connector', conn?.name ?? connectorId],
                ['Authentication', 'Verified'],
                ['Scope', scope],
                ['Inspection', deep ? 'Deep' : 'Standard'],
                ['Schedule', schedule ? 'Daily' : 'One-off'],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-col gap-0.5">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="break-words">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        <DialogFooter>
          {scanId ? (
            <Button onClick={() => onOpenChange(false)}>{scan?.status === 'Completed' ? 'Done' : 'Run in background'}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => (step === 0 ? onOpenChange(false) : setStep(step - 1))}>
                {step === 0 ? 'Cancel' : 'Back'}
              </Button>
              {step < STEPS.length - 1 ? (
                <Button onClick={() => setStep(step + 1)} disabled={!canNext()}>
                  Continue
                </Button>
              ) : (
                <Button
                  onClick={() => {
                    const id = startScan(connectorId, source, scope)
                    setScanId(id)
                    toast.info(`Scan ${id} started`)
                  }}
                >
                  Start scan
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
