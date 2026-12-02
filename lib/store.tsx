'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  CONNECTORS,
  CORRELATIONS,
  MIGRATION_PROJECTS,
  NOTIFICATIONS,
  REMEDIATION,
  SCAN_HISTORY,
} from './ops'
import { NOW } from './data'
import type {
  AppNotification,
  Connector,
  CorrelationRecord,
  MigrationProject,
  RemediationItem,
  ScanRun,
  Source,
} from './types'

interface Store {
  remediation: RemediationItem[]
  migrations: MigrationProject[]
  connectors: Connector[]
  scans: ScanRun[]
  correlations: CorrelationRecord[]
  notifications: AppNotification[]
  sidebarCollapsed: boolean
  environment: string
  setEnvironment: (v: string) => void
  assistantOpen: boolean
  assistantPrompt: string | null
  setSidebarCollapsed: (v: boolean) => void
  openAssistant: (prompt?: string) => void
  closeAssistant: () => void
  updateRemediation: (id: string, patch: Partial<RemediationItem>) => void
  addRemediation: (item: Omit<RemediationItem, 'id'>) => string
  addMigration: (item: Omit<MigrationProject, 'id'>) => string
  updateMigration: (id: string, patch: Partial<MigrationProject>) => void
  updateConnector: (id: string, patch: Partial<Connector>) => void
  startScan: (connectorId: string, source: Source, scope: string) => string
  updateCorrelation: (id: string, patch: Partial<CorrelationRecord>) => void
  markAllRead: () => void
  markRead: (id: string) => void
}

const StoreContext = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [remediation, setRemediation] = useState(REMEDIATION)
  const [migrations, setMigrations] = useState(MIGRATION_PROJECTS)
  const [connectors, setConnectors] = useState(CONNECTORS)
  const [scans, setScans] = useState(SCAN_HISTORY)
  const [correlations, setCorrelations] = useState(CORRELATIONS)
  const [notifications, setNotifications] = useState(NOTIFICATIONS)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [environment, setEnvironment] = useState('All')
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [assistantPrompt, setAssistantPrompt] = useState<string | null>(null)
  const seq = useRef({ rem: 2500, mig: 200, scan: 7800 })

  const running = scans.some((s) => s.status === 'Running')
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => {
      setScans((prev) =>
        prev.map((s) => {
          if (s.status !== 'Running') return s
          const progress = Math.min(100, s.progress + 7 + Math.round(Math.random() * 9))
          if (progress >= 100) {
            const findings = 12 + Math.round(Math.random() * 30)
            const newAssets = Math.round(Math.random() * 4)
            setTimeout(() => {
              toast.success(`Scan ${s.id} completed`, { description: `${findings} findings, ${newAssets} new assets correlated to CryptoBOM` })
              setNotifications((n) => [
                { id: `N-${s.id}`, title: `Scan ${s.id} completed`, body: `${findings} findings, ${newAssets} new assets in ${s.scope}`, time: new Date().toISOString(), severity: 'info', read: false, href: '/discovery?tab=scans' },
                ...n,
              ])
            }, 0)
            return { ...s, progress: 100, status: 'Completed', findings, newAssets, duration: `${Math.round(8 + Math.random() * 20)}s (simulated)` }
          }
          return { ...s, progress, findings: Math.round((progress / 100) * 30) }
        }),
      )
    }, 900)
    return () => clearInterval(t)
  }, [running])

  const updateRemediation = useCallback((id: string, patch: Partial<RemediationItem>) => {
    setRemediation((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }, [])

  const addRemediation = useCallback((item: Omit<RemediationItem, 'id'>) => {
    const id = `REM-${++seq.current.rem}`
    setRemediation((prev) => [{ ...item, id }, ...prev])
    return id
  }, [])

  const addMigration = useCallback((item: Omit<MigrationProject, 'id'>) => {
    const id = `MIG-${++seq.current.mig}`
    setMigrations((prev) => [...prev, { ...item, id }])
    return id
  }, [])

  const updateMigration = useCallback((id: string, patch: Partial<MigrationProject>) => {
    setMigrations((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  }, [])

  const updateConnector = useCallback((id: string, patch: Partial<Connector>) => {
    setConnectors((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  }, [])

  const startScan = useCallback((connectorId: string, source: Source, scope: string) => {
    const id = `SCN-${++seq.current.scan}`
    setScans((prev) => [
      { id, connectorId, source, scope, startedAt: new Date(Math.max(Date.now(), NOW.getTime())).toISOString(), duration: '-', status: 'Running', findings: 0, newAssets: 0, progress: 2 },
      ...prev,
    ])
    return id
  }, [])

  const updateCorrelation = useCallback((id: string, patch: Partial<CorrelationRecord>) => {
    setCorrelations((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  }, [])

  const value = useMemo<Store>(
    () => ({
      remediation,
      migrations,
      connectors,
      scans,
      correlations,
      notifications,
      sidebarCollapsed,
      environment,
      setEnvironment,
      assistantOpen,
      assistantPrompt,
      setSidebarCollapsed,
      openAssistant: (prompt?: string) => {
        setAssistantPrompt(prompt ?? null)
        setAssistantOpen(true)
      },
      closeAssistant: () => setAssistantOpen(false),
      updateRemediation,
      addRemediation,
      addMigration,
      updateMigration,
      updateConnector,
      startScan,
      updateCorrelation,
      markAllRead: () => setNotifications((n) => n.map((x) => ({ ...x, read: true }))),
      markRead: (id: string) => setNotifications((n) => n.map((x) => (x.id === id ? { ...x, read: true } : x))),
    }),
    [remediation, migrations, connectors, scans, correlations, notifications, sidebarCollapsed, environment, assistantOpen, assistantPrompt, updateRemediation, addRemediation, addMigration, updateMigration, updateConnector, startScan, updateCorrelation],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used within StoreProvider')
  return ctx
}
