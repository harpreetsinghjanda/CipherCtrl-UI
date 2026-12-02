import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="flex flex-col gap-1">
        <h1 className="text-balance text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="max-w-3xl text-pretty text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function KpiCard({
  label,
  value,
  hint,
  href,
  icon: Icon,
  tone = 'default',
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  href?: string
  icon?: React.ComponentType<{ className?: string }>
  tone?: 'default' | 'critical' | 'warning' | 'success'
}) {
  const body = (
    <Card size="sm" className={cn('h-full transition-colors', href && 'group-hover:border-primary/40 group-hover:bg-accent/40')}>
      <CardContent className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
          <span className="flex items-center gap-1.5">
            {Icon && (
              <Icon
                className={cn(
                  'size-3.5',
                  tone === 'critical' && 'text-critical',
                  tone === 'warning' && 'text-warning',
                  tone === 'success' && 'text-success',
                )}
              />
            )}
            {label}
          </span>
          {href && <ArrowUpRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" />}
        </div>
        <div className="text-2xl font-semibold tabular-nums tracking-tight">{value}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  )
  return href ? (
    <Link href={href} className="group block rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
      {body}
    </Link>
  ) : (
    body
  )
}

export function Meter({ value, tone = 'primary', className }: { value: number; tone?: 'primary' | 'critical' | 'success' | 'warning'; className?: string }) {
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)} role="presentation">
      <div
        className={cn(
          'h-full rounded-full',
          tone === 'primary' && 'bg-primary',
          tone === 'critical' && 'bg-critical',
          tone === 'success' && 'bg-success',
          tone === 'warning' && 'bg-warning',
        )}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  )
}
