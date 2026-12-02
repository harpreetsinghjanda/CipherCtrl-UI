'use client'

import { useState } from 'react'
import { PageHeader } from '@/components/shared/page-header'
import { useRead } from '@/lib/analyst-api'
import { Demo, GridTable, Panel, ReadStatus, linkClass } from './shared'

interface RiskData {
  items: { id: string; name: string; score: number | null; factors: { name: string; value: number }[] }[]
  scale: { min: number; max: number; higherIsRiskier: boolean }
  demo: boolean
}

export function Risk() {
  const result = useRead<RiskData>('risk')
  const [selected, setSelected] = useState<string>()
  const data = result.data
  const items = data ? [...data.items].sort((a, b) => {
    if (a.score == null) return b.score == null ? 0 : 1
    if (b.score == null) return -1
    return data.scale.higherIsRiskier ? b.score - a.score : a.score - b.score
  }) : []
  const asset = items.find(item => item.id === selected) ?? items[0]

  return <>
    <PageHeader title="Risk Prioritization" description="Compare reported scores and factors for individual cryptographic assets." />
    <ReadStatus {...result} />
    {data && <>
      <Demo enabled={data.demo} />
      <p>Scale {data.scale.min}–{data.scale.max}. {data.scale.higherIsRiskier ? 'Higher scores mean greater risk.' : 'Lower scores mean greater risk.'}</p>
      {asset ? <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <GridTable label="Asset risk scores" columns={['Crypto asset', 'Risk score']} rows={items.map(item => ({ id: item.id, cells: [
          <button type="button" className={linkClass} aria-pressed={asset.id === item.id} onClick={() => setSelected(item.id)} key={item.id}>{item.name}</button>,
          item.score ?? 'Unavailable',
        ] }))} />
        <Panel title="Reported factors">
          <p className="font-semibold">{asset.name}</p><p>Risk score {asset.score ?? 'Unavailable'}</p>
          {asset.factors.length ? <dl className="divide-y">{asset.factors.map(factor => <div className="flex justify-between gap-3 py-2" key={factor.name}><dt>{factor.name}</dt><dd>{factor.value}</dd></div>)}</dl> : <p>No factors reported.</p>}
        </Panel>
      </div> : <p role="status">No asset risk scores reported.</p>}
    </>}
  </>
}

