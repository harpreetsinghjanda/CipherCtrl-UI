'use client'

import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useStore } from '@/lib/store'

export function AskButton({ prompt = 'Generate an executive summary.', label = 'Summarize posture' }: { prompt?: string; label?: string }) {
  const { openAssistant } = useStore()
  return (
    <Button variant="outline" onClick={() => openAssistant(prompt)}>
      <Sparkles data-icon="inline-start" />
      {label}
    </Button>
  )
}
