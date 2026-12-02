'use client'

import Link from 'next/link'
import { useContext, useState } from 'react'
import { Access } from '@/lib/analyst-api'
import { usePathname } from 'next/navigation'
import {
  Boxes,
  ChevronsLeft,
  ChevronsRight,
  FileText,
  Gauge,
  LayoutDashboard,
  Network,
  Plug,
  Radar,
  ShieldCheck,
} from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export const NAV = [
  { group: 'Visibility', items: [
    { href: '/overview', label: 'Overview', icon: LayoutDashboard },
    { href: '/discovery', label: 'Discovery Center', icon: Radar },
    { href: '/cryptobom', label: 'CryptoBOM', icon: Boxes },
    { href: '/graph', label: 'Crypto Graph', icon: Network },
  ] },
  { group: 'Action', items: [
    { href: '/reports', label: 'Reports', icon: FileText },
    { href: '/risk', label: 'Risk Prioritization', icon: Gauge },
  ] },
  { group: 'Administration', items: [
    { href: '/integrations', label: 'Integrations', icon: Plug },
  ] },
]

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + '/')
}

export function NavLinks({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname()
  const { can } = useContext(Access)
  return (
    <nav aria-label="Primary" className="flex flex-col gap-5">
      {NAV.map(group => ({ ...group, items: group.items.filter(item => can(item.href.slice(1))) })).filter(group => group.items.length).map((section) => (
        <div key={section.group} className="flex flex-col gap-0.5">
          {!collapsed && (
            <div className="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{section.group}</div>
          )}
          {section.items.map((item) => {
            const active = isActive(pathname, item.href)
            const link = (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                  active && 'bg-sidebar-accent text-sidebar-accent-foreground',
                  collapsed && 'justify-center px-0',
                )}
              >
                <item.icon className={cn('size-4 shrink-0', active && 'text-primary')} />
                {collapsed ? <span className="sr-only">{item.label}</span> : item.label}
              </Link>
            )
            return collapsed ? (
              <Tooltip key={item.href}>
                <TooltipTrigger render={link} />
                <TooltipContent side="right">{item.label}</TooltipContent>
              </Tooltip>
            ) : (
              link
            )
          })}
        </div>
      ))}
    </nav>
  )
}

export function Logo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <Link href="/" aria-label="CipherCtrl home" className="flex items-center gap-2 font-semibold tracking-tight">
      <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <ShieldCheck className="size-4" />
      </span>
      {!collapsed && (
        <span className="text-base">
          Cipher<span className="text-primary">Ctrl</span>
        </span>
      )}
    </Link>
  )
}

export function AppSidebar() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  return (
    <aside
      className={cn(
        'no-print sticky top-0 hidden h-svh shrink-0 flex-col border-r bg-sidebar transition-[width] duration-200 lg:flex',
        sidebarCollapsed ? 'w-14' : 'w-60',
      )}
    >
      <div className={cn('flex h-14 items-center border-b px-4', sidebarCollapsed && 'justify-center px-0')}>
        <Logo collapsed={sidebarCollapsed} />
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-4">
        <NavLinks collapsed={sidebarCollapsed} />
      </div>
      <div className={cn('flex items-center border-t p-2', sidebarCollapsed ? 'justify-center' : 'justify-end')}>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {sidebarCollapsed ? <ChevronsRight /> : <ChevronsLeft />}
        </Button>
      </div>
    </aside>
  )
}
