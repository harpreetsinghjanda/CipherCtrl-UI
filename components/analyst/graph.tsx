'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/shared/page-header'
import { useRead } from '@/lib/analyst-api'
import { Demo, Panel, ReadStatus } from './shared'

interface GraphData {
  assets: { id: string; name: string }[]
  algorithms: string[]
  relationships: { assetId: string; algorithm: string }[]
  partial: boolean
  demo: boolean
}

export function Graph() {
  const result = useRead<GraphData>('graph')
  const [selected, setSelected] = useState<{ group: 'asset' | 'algorithm'; id: string; name: string }>()
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const graph = result.data
  const assets = graph?.assets ?? []
  const algorithms = graph?.algorithms ?? []
  const assetIndices = new Map(assets.map((asset, index) => [asset.id, index]))
  const algorithmIndices = new Map(algorithms.map((name, index) => [name, index]))
  const edges = (graph?.relationships ?? []).filter(edge => assetIndices.has(edge.assetId) && algorithmIndices.has(edge.algorithm))
  const visible = edges.filter(edge => !selected || (selected.group === 'asset' ? edge.assetId === selected.id : edge.algorithm === selected.id))
  const count = Math.max(assets.length, algorithms.length, 1)
  const rowHeight = 44

  function node(group: 'asset' | 'algorithm', id: string, name: string) {
    const key = group + ':' + id
    const active = selected?.group === group && selected.id === id
    const related = visible.some(edge => group === 'asset' ? edge.assetId === id : edge.algorithm === id)
    return <div key={key} className="flex h-11 items-center">
      <button type="button" title={name} aria-pressed={active} ref={element => {
        if (element) buttons.current.set(key, element)
        else buttons.current.delete(key)
      }} onClick={() => setSelected({ group, id, name })}
        className={'w-full truncate rounded-md border px-2 py-1.5 text-left text-xs font-medium sm:text-sm ' +
          (group === 'asset' ? 'border-primary bg-card text-primary ' : 'border-violet-600 bg-card text-violet-700 dark:border-violet-400 dark:text-violet-300 ') +
          (active ? 'ring-2 ring-current ' : '') + (selected && !active && !related ? 'opacity-60' : '')}>{name}</button>
    </div>
  }

  return <>
    <PageHeader title="Crypto Graph" description="Inspect relationships between cryptographic assets and algorithms." />
    <ReadStatus {...result} />
    {graph && <>
      <Demo enabled={graph.demo} />
      {graph.partial && <p role="status">Some relationships are unavailable.</p>}
      {!edges.length && <p role="status">No relationships reported.</p>}
      {(assets.length > 0 || algorithms.length > 0) && <Panel title="Asset uses algorithm">
        <p className="flex flex-wrap gap-4 text-sm"><span className="font-semibold text-primary">Asset</span><span className="font-semibold text-violet-700 dark:text-violet-300">Algorithm</span></p>
        {selected && <div className="flex flex-wrap items-center gap-3">
          <p role="status">{selected.name} · {visible.length} relationships</p>
          <Button variant="outline" onClick={() => {
            buttons.current.get(selected.group + ':' + selected.id)?.focus()
            setSelected(undefined)
          }}>Clear selection</Button>
        </div>}
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(2rem,1fr)_minmax(0,1fr)] gap-1">
          <h3 className="font-medium">Crypto assets</h3><span /><h3 className="font-medium">Algorithms</h3>
          <div aria-label="Crypto asset nodes">{assets.map(asset => node('asset', asset.id, asset.name))}</div>
          <svg aria-hidden="true" className="w-full" height={count * rowHeight} viewBox={`0 0 100 ${count * rowHeight}`} preserveAspectRatio="none">
            {edges.map(edge => {
              const start = (assetIndices.get(edge.assetId)! + .5) * rowHeight
              const end = (algorithmIndices.get(edge.algorithm)! + .5) * rowHeight
              const active = visible.includes(edge)
              return <path key={edge.assetId + ':' + edge.algorithm} d={`M 0 ${start} C 50 ${start}, 50 ${end}, 100 ${end}`}
                vectorEffect="non-scaling-stroke" fill="none" className={active && selected ? 'stroke-primary stroke-2' : active ? 'stroke-muted-foreground' : 'stroke-border'} />
            })}
          </svg>
          <div aria-label="Algorithm nodes">{algorithms.map(name => node('algorithm', name, name))}</div>
        </div>
      </Panel>}
      <Panel title="Relationships">{visible.length
        ? <ul className="grid gap-1 sm:grid-cols-2">{visible.map(edge => <li key={edge.assetId + ':' + edge.algorithm}>{assets[assetIndices.get(edge.assetId)!].name} uses {edge.algorithm}</li>)}</ul>
        : <p>No relationships to display.</p>}</Panel>
    </>}
  </>
}

