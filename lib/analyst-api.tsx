'use client'

import { createContext, useContext, useEffect, useState } from 'react'

export type Session = {
  subjectID: string
  workspaceId: string
  role: string
  displayName: string
  expiresAt: string
  csrfToken: string
}

export const sections = ['overview', 'discovery', 'cryptobom', 'graph', 'reports', 'risk', 'integrations'] as const
type Section = typeof sections[number]
const discoveryPaths = ['overview', 'scans', 'code', 'network', 'iam', 'cloud-kms', 'infrastructure', 'correlation']

export function sectionFor(path: string): Section | undefined {
  const [, section, child, ...extra] = path.split('/')
  if (extra.length || !sections.includes(section as Section)) return
  if (child && section !== 'cryptobom' && !(section === 'discovery' && discoveryPaths.includes(child))) return
  return section as Section
}

export function safeReturn(value: string | null) {
  if (!value?.startsWith('/') || value.startsWith('//') || value.includes('\\') || value.length > 2048) return '/'
  try {
    const url = new URL(value, 'https://internal.invalid')
    return url.origin === 'https://internal.invalid' && sectionFor(url.pathname) ? value : '/'
  } catch {
    return '/'
  }
}

export class BffError extends Error {
  constructor(readonly status: number) { super('Request failed') }
}

export async function request(path: string, options: RequestInit = {}) {
  const response = await fetch('/api/' + path, { ...options, credentials: 'same-origin', cache: 'no-store' })
  if (!response.ok) throw new BffError(response.status)
  return response
}

export const Access = createContext<{
  can: (section: string) => boolean
  read: typeof request
}>({ can: () => false, read: request })

export function useRead<T>(path: string | null) {
  const { read } = useContext(Access)
  const [version, setVersion] = useState(0)
  const key = path === null ? null : path + '#' + version
  const [result, setResult] = useState<{ key: string; data?: T; error?: number }>()

  useEffect(() => {
    if (path === null || key === null) return
    const controller = new AbortController()
    read(path, { signal: controller.signal })
      .then(response => response.json() as Promise<T>)
      .then(data => { if (!controller.signal.aborted) setResult({ key, data }) })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ key, error: error instanceof BffError ? error.status : 0 })
      })
    return () => controller.abort()
  }, [path, key, read])

  const current = result?.key === key ? result : undefined
  return { ...current, loading: key !== null && !current, reload: () => setVersion(value => value + 1) }
}

