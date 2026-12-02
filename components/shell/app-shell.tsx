'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Access, BffError, request, safeReturn, sectionFor, sections, type Session } from '@/lib/analyst-api'
import { Button } from '@/components/ui/button'
import { AppSidebar } from './app-sidebar'
import { AppHeader, ThemeToggle } from './app-header'

type Flags = Record<string, boolean>
function isSession(value: unknown): value is Session {
  if (typeof value !== 'object' || value === null) return false
  const fields = value as Record<string, unknown>
  return ['subjectID', 'workspaceId', 'role', 'displayName', 'expiresAt', 'csrfToken'].every(key => typeof fields[key] === 'string' && fields[key] !== '')
    && Number.isFinite(Date.parse(fields.expiresAt as string))
}

function isFlags(value: unknown): value is Flags {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Object.values(value).every(flag => typeof flag === 'boolean')
}

type State = 'loading' | 'guest' | 'error' | { session: Session; flags: Flags; permissions: Flags }

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const query = useSearchParams()
  const router = useRouter()
  const [state, setState] = useState<State>('loading')
  const [attempt, setAttempt] = useState(0)
  const [logoutError, setLogoutError] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const suffix = query.size ? '?' + query.toString() : ''
  const login = pathname === '/login'
  const returnTo = safeReturn(query.get('returnTo'))
  const section = sectionFor(pathname)
  const can = (name: string) => typeof state === 'object' &&
    state.permissions['nav.' + name] === true && state.flags['nav.' + name] === true

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const options = { signal: controller.signal }
      try {
        const session: unknown = await (await request('session', options)).json()
        if (!isSession(session)) throw new Error('Invalid session response')
        const permissions: unknown = await (await request('navigation/access', options)).json()
        const flags: unknown = await (await request('config/features', options)).json()
        if (!isFlags(permissions) || !isFlags(flags)) throw new Error('Invalid access response')
        if (!controller.signal.aborted) setState(Date.parse(session.expiresAt) > Date.now() ? { session, permissions, flags } : 'guest')
      } catch (error) {
        if (!controller.signal.aborted) setState(error instanceof BffError && error.status === 401 ? 'guest' : 'error')
      }
    }
    void load()
    return () => controller.abort()
  }, [attempt])

  useEffect(() => {
    if (state === 'guest' && !login && !signingOut) {
      router.replace('/login?' + new URLSearchParams({ returnTo: safeReturn(pathname + suffix) }))
    } else if (typeof state === 'object' && login && !signingOut) {
      const target = sectionFor(new URL(returnTo, 'https://internal.invalid').pathname)
      const destination = target && state.permissions['nav.' + target] === true && state.flags['nav.' + target] === true ? returnTo : '/'
      if (process.env.NEXT_PUBLIC_STATIC_EXPORT === '1' && destination.startsWith('/cryptobom/')) {
        window.location.replace(destination)
      } else {
        router.replace(destination)
      }
    }
  }, [state, login, router, pathname, suffix, returnTo, signingOut])

  const expiresAt = typeof state === 'object' ? Date.parse(state.session.expiresAt) : NaN
  useEffect(() => {
    if (!Number.isFinite(expiresAt)) return
    const timer = window.setTimeout(() => setState('guest'), Math.min(2_147_483_647, Math.max(0, expiresAt - Date.now())))
    return () => window.clearTimeout(timer)
  }, [expiresAt])

  const read = useCallback<typeof request>(async (path, options) => {
    try { return await request(path, options) }
    catch (error) {
      if (!options?.signal?.aborted && error instanceof BffError && error.status === 401) setState('guest')
      throw error
    }
  }, [])

  async function signOut() {
    if (typeof state !== 'object') return
    setSigningOut(true)
    setState('guest')
    setLogoutError(false)
    try {
      const response = await request('auth/logout', { method: 'POST', headers: { 'X-CSRF-Token': state.session.csrfToken } })
      const continuation = response.status === 204 ? null : await response.json()
      if (continuation?.continueTo === '/api/auth/signed-out') window.location.assign('/api/auth/signed-out')
      else router.replace('/login')
    } catch (error) {
      if (!(error instanceof BffError && error.status === 401)) setLogoutError(true)
      router.replace('/login')
    } finally {
      setSigningOut(false)
    }
  }

  const first = sections.find(can)
  useEffect(() => {
    if (pathname === '/' && first) router.replace('/' + first)
  }, [pathname, first, router])

  if (state === 'loading' || signingOut || (state === 'guest' && !login)) {
    return <p className="p-6" role="status">{signingOut ? 'Signing out…' : 'Loading session…'}</p>
  }
  if (state === 'error') return <main className="space-y-4 p-6"><p role="alert">Session unavailable.</p><Button onClick={() => { setState('loading'); setAttempt(value => value + 1) }}>Try again</Button></main>
  if (login) return <main className="mx-auto flex min-h-svh max-w-sm flex-col justify-center gap-4 p-6">
    <div className="self-end"><ThemeToggle /></div>
    <h1 className="text-2xl font-semibold">Sign in to CipherCtrl</h1>
    {logoutError && <p role="alert">The server could not confirm sign-out.</p>}
    <a className="w-fit rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground" href={'/api/auth/start?' + new URLSearchParams({ returnTo })}>Sign in</a>
  </main>
  if (typeof state !== 'object') return null

  return <Access.Provider value={{ can, read }}>
    <div className="flex min-h-svh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:bg-background focus:p-2">Skip to content</a>
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader session={state.session} signOut={signOut} />
        <main id="main" tabIndex={-1} className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 md:px-6">
          {pathname === '/' ? (!first && <h1 className="text-2xl font-semibold">No features available</h1>)
            : section && can(section) ? children
            : <div className="space-y-3"><h1 className="text-2xl font-semibold">Page unavailable</h1><Link className="text-primary underline" href="/">Return home</Link></div>}
        </main>
      </div>
    </div>
  </Access.Provider>
}

