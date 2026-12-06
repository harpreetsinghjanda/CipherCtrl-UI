import { Suspense } from 'react'
import { Discovery } from './discovery'

export function DiscoveryPage() {
  return <Suspense fallback={<p role="status">Loading Discovery Center…</p>}><Discovery /></Suspense>
}
