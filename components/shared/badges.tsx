import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { QUANTUM_LABEL } from '@/lib/algorithms'
import type { QuantumStatus, Severity } from '@/lib/types'

const SEV_CLASS: Record<Severity, string> = {
  critical: 'border-critical/30 bg-critical/10 text-critical',
  high: 'border-high/30 bg-high/10 text-high',
  medium: 'border-medium/40 bg-medium/15 text-foreground',
  low: 'border-low/30 bg-low/10 text-low',
}

const SEV_DOT: Record<Severity, string> = {
  critical: 'bg-critical',
  high: 'bg-high',
  medium: 'bg-medium',
  low: 'bg-low',
}

export function SeverityDot({ severity, className }: { severity: Severity; className?: string }) {
  return <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', SEV_DOT[severity], className)} />
}

export function SeverityBadge({ severity, score }: { severity: Severity; score?: number }) {
  return (
    <Badge variant="outline" className={cn('capitalize', SEV_CLASS[severity])}>
      <SeverityDot severity={severity} />
      {severity}
      {score !== undefined && <span className="font-mono tabular-nums opacity-80">{score}</span>}
    </Badge>
  )
}

const Q_CLASS: Record<QuantumStatus, string> = {
  vulnerable: 'border-critical/30 bg-critical/10 text-critical',
  weak: 'border-high/30 bg-high/10 text-high',
  hybrid: 'border-primary/30 bg-primary/10 text-primary',
  resistant: 'border-success/30 bg-success/10 text-success',
  review: 'border-medium/40 bg-medium/15 text-foreground',
}

export function QuantumBadge({ status }: { status: QuantumStatus }) {
  return (
    <Badge variant="outline" className={Q_CLASS[status]}>
      {QUANTUM_LABEL[status]}
    </Badge>
  )
}

type Tone = 'success' | 'warning' | 'critical' | 'info' | 'muted'
const TONE: Record<Tone, string> = {
  success: 'border-success/30 bg-success/10 text-success',
  warning: 'border-warning/40 bg-warning/15 text-foreground',
  critical: 'border-critical/30 bg-critical/10 text-critical',
  info: 'border-primary/30 bg-primary/10 text-primary',
  muted: 'border-border bg-muted text-muted-foreground',
}

const STATUS_TONE: Record<string, Tone> = {
  Connected: 'success',
  Completed: 'success',
  Resolved: 'success',
  Confirmed: 'success',
  Approved: 'success',
  connected: 'success',
  completed: 'success',
  resolved: 'success',
  confirmed: 'success',
  approved: 'success',
  Active: 'success',
  'Auto-matched': 'info',
  'In Progress': 'info',
  hybrid:'info',
  Running: 'info',
  Syncing: 'info',
  Assigned: 'info',
  'Ready for Validation': 'info',
  'Pending Approval': 'warning',
  Pending: 'warning',
  'Needs review': 'warning',
  Partial: 'warning',
  Invited: 'warning',
  weak: 'warning',
  review: 'warning',
  Open: 'muted',
  Draft: 'muted',
  'Not connected': 'muted',
  'Accepted Risk': 'muted',
  Failed: 'critical',
  Error: 'critical',
  Rejected: 'critical',
  critical: 'critical',
}

export function StatusBadge({ status, tone }: { status: string; tone?: Tone }) {
  return (
    <Badge variant="outline" className={TONE[tone ?? STATUS_TONE[status] ?? 'muted']}>
      {status}
    </Badge>
  )
}
