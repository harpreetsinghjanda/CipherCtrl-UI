'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export const controlClass = 'h-8 max-w-full rounded-md border border-input bg-background px-2 text-sm'
export const linkClass = 'font-medium text-primary underline underline-offset-4'
export const tabsClass = 'flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1'

export function Demo({ enabled }: { enabled?: boolean }) {
  return enabled ? <Badge variant="outline" className="w-fit">Demo data</Badge> : null
}

export function ReadStatus({ loading, error, reload }: { loading: boolean; error?: number; reload: () => void }) {
  if (loading) return <p role="status">Loading…</p>
  if (error === undefined) return null
  return <div className="flex flex-wrap items-center gap-3"><p role="alert">{error === 403 ? 'Access denied.' : 'Data is unavailable.'}</p><Button variant="outline" onClick={reload}>Try again</Button></div>
}

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <Card size="sm">
    <CardHeader>
      <CardTitle className={action ? 'self-center' : undefined}><h2>{title}</h2></CardTitle>
      {action && <CardAction className="row-span-1 self-center">{action}</CardAction>}
    </CardHeader>
    <CardContent className="space-y-3">{children}</CardContent>
  </Card>
}

export function GridTable({ label, columns, rows }: { label: string; columns: string[]; rows: { id: string; cells: ReactNode[]; open?: () => void }[] }) {
  return <div tabIndex={0} role="region" aria-label={label} className="overflow-x-auto rounded-lg border bg-card">
    <table className="w-full text-left text-sm">
      <thead className="bg-muted/60"><tr>{columns.map(column => <th scope="col" key={column} className="whitespace-nowrap p-3 font-medium">{column}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} onClick={row.open ? event => {
        if (!(event.target instanceof Element) || !event.target.closest('a, button')) row.open?.()
      } : undefined} className={row.open ? "cursor-pointer border-t hover:bg-muted/40" : "border-t hover:bg-muted/40"}>{row.cells.map((cell, index) => <td key={columns[index]} className="whitespace-nowrap p-3">{cell}</td>)}</tr>)}</tbody>
    </table>
  </div>
}

export function readPage(query: URLSearchParams) {
  function read(key: string, fallback: number, min: number, max: number) {
    const values = query.getAll(key)
    if (values.length !== 1 || !/^\d+$/.test(values[0])) return fallback
    const value = Number(values[0])
    return value >= min && value <= max ? value : fallback
  }
  return { limit: read('limit', 10, 1, 100), offset: read('offset', 0, 0, 10000) }
}

export function Pagination({ offset, limit, next, href }: { offset: number; limit: number; next: boolean; href: (offset: number) => string }) {
  return <nav aria-label="Pagination" className="flex gap-4">
    {offset > 0 && <Link className={linkClass} href={href(Math.max(0, offset - limit))}>Previous</Link>}
    {next && offset + limit <= 10000 && <Link className={linkClass} href={href(offset + limit)}>Next</Link>}
  </nav>
}

export function utc(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Unavailable'
  return new Date(value).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
}

