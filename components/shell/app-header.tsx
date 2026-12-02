'use client'

import { useState } from 'react'
import { useTheme } from 'next-themes'
import { LogOut, Menu, Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Logo, NavLinks } from './app-sidebar'
import type { Session } from '@/lib/analyst-api'

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const dark = resolvedTheme === 'dark'
  return <Button variant="ghost" size="icon" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setTheme(dark ? 'light' : 'dark')}>
    <Sun className="hidden dark:block" /><Moon className="dark:hidden" />
  </Button>
}

export function AppHeader({ session, signOut }: { session: Session; signOut: () => void }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  return <header className="no-print sticky top-0 z-30 flex min-h-14 items-center gap-2 border-b bg-background px-4 md:px-6">
    <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu /></Button>
    <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
      <SheetContent side="left" className="w-64 p-0">
        <SheetHeader className="border-b"><SheetTitle render={<div />}><Logo /></SheetTitle></SheetHeader>
        <div className="overflow-y-auto px-2 py-2"><NavLinks onNavigate={() => setMobileOpen(false)} /></div>
      </SheetContent>
    </Sheet>
    <div className="flex-1" />
    <div className="min-w-0 text-right text-xs"><p className="truncate font-semibold">{session.displayName}</p><p className="text-muted-foreground">{session.role}</p></div>
    <ThemeToggle />
    <Button variant="outline" aria-label="Sign out" onClick={signOut}><LogOut /><span className="hidden sm:inline">Sign out</span></Button>
  </header>
}

