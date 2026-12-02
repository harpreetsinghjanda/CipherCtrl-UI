'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowUp, Sparkles } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useStore } from '@/lib/store'
import { SUGGESTED_PROMPTS, answer, type AssistantReply } from '@/lib/assistant'
import { cn } from '@/lib/utils'

type Msg = { role: 'user'; text: string } | { role: 'assistant'; reply: AssistantReply }

export function AssistantPanel() {
  const { assistantOpen, assistantPrompt, closeAssistant } = useStore()
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [thinking, setThinking] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const lastPrompt = useRef<string | null>(null)

  function ask(q: string) {
    const text = q.trim()
    if (!text || thinking) return
    setMessages((m) => [...m, { role: 'user', text }])
    setInput('')
    setThinking(true)
    setTimeout(() => {
      setMessages((m) => [...m, { role: 'assistant', reply: answer(text) }])
      setThinking(false)
    }, 600)
  }

  useEffect(() => {
    if (assistantOpen && assistantPrompt && assistantPrompt !== lastPrompt.current) {
      lastPrompt.current = assistantPrompt
      ask(assistantPrompt)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assistantOpen, assistantPrompt])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, thinking])

  return (
    <Sheet open={assistantOpen} onOpenChange={(o) => !o && closeAssistant()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            Ask CipherCtrl
          </SheetTitle>
          <SheetDescription>Simulated assistant. Answers are generated from the sample dataset in this prototype.</SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-4" aria-live="polite">
          {messages.length === 0 ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">Try asking:</p>
              {SUGGESTED_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => ask(p)}
                  className="rounded-lg border bg-card px-3 py-2 text-left text-sm transition-colors hover:border-primary/40 hover:bg-accent"
                >
                  {p}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {messages.map((m, i) =>
                m.role === 'user' ? (
                  <div key={i} className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground">
                    {m.text}
                  </div>
                ) : (
                  <div key={i} className="flex max-w-[95%] flex-col gap-2 rounded-2xl rounded-bl-sm border bg-card px-3 py-2.5 text-sm">
                    <p className="text-pretty">{m.reply.text}</p>
                    {m.reply.bullets && (
                      <ul className="flex flex-col gap-1 text-muted-foreground">
                        {m.reply.bullets.map((b) => (
                          <li key={b} className="flex gap-2">
                            <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground" />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {m.reply.links && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {m.reply.links.map((l) => (
                          <Button key={l.href} variant="outline" size="sm" render={<Link href={l.href} onClick={closeAssistant} />} nativeButton={false}>
                            {l.label}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                ),
              )}
              {thinking && (
                <div className="flex w-fit gap-1 rounded-2xl border bg-card px-3 py-3" aria-label="Assistant is thinking">
                  {[0, 1, 2].map((d) => (
                    <span key={d} className="size-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: `${d * 120}ms` }} />
                  ))}
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}
        </div>

        <form
          className="border-t p-3"
          onSubmit={(e) => {
            e.preventDefault()
            ask(input)
          }}
        >
          <div className="relative">
            <Textarea
              aria-label="Ask a question"
              placeholder="Ask about risk, assets, certificates..."
              value={input}
              rows={2}
              className="resize-none pr-11"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  ask(input)
                }
              }}
            />
            <Button type="submit" size="icon-sm" className={cn('absolute right-2 bottom-2')} disabled={!input.trim() || thinking} aria-label="Send">
              <ArrowUp />
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  )
}
