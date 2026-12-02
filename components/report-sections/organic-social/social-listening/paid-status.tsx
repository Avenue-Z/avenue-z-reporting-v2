'use client'
// The staff status bar for a Paid Ads Sentiment run (spec 2026-12-02-paid-ads-sentiment-design.md, section 4, D21). It shows
// only what the server answered: the bar moves when work finishes, never on a timer. While a run works it asks for more
// work 5 s after each answer, so a tab never has two passes in flight. Staff only; never in the client view or the PDF.
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ERROR_TEXT } from '@/lib/organic-social/paid-sentiment/messages'
import { phaseLine, type PhaseName } from '@/lib/organic-social/paid-sentiment/progress'
import type { PaidErrorCode } from '@/lib/organic-social/paid-sentiment/types'
import s from '../design/kit.module.css'
import p from './paid.module.css'

export type PaidStatusResult = {
  runId: string | null; status: 'running' | 'ready' | 'failed'; phase: PhaseName; done: number; total: number; percent: number
  error: PaidErrorCode | null; waitingSeconds: number | null; lastUpdateSeconds?: number | null
}

const POLL_MS = 5000
const ago = (ms: number) => {
  const sec = Math.max(0, Math.round(ms / 1000))
  if (sec < 60) return `${sec} second${sec === 1 ? '' : 's'}`
  const min = Math.round(sec / 60)
  return `${min} minute${min === 1 ? '' : 's'}`
}

export function PaidStatus({ clientSlug, range, canGenerate, blockedText, initial, startedAt }: {
  clientSlug: string; range: string; canGenerate: boolean; blockedText: string | null; initial: PaidStatusResult | null; startedAt: string | null
}) {
  const router = useRouter()
  // The poll timer must not restart on every render, so it reads the router through a ref.
  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })
  const [result, setResult] = useState<PaidStatusResult | null>(initial)
  const [message, setMessage] = useState<string | null>(null)
  const [newThemes, setNewThemes] = useState(false)
  const [finished, setFinished] = useState(false)
  // The clock is read in effects and the interval only, never while rendering.
  const [clock, setClock] = useState<{ elapsed: number; since: number } | null>(null)
  const started = useRef<number | null>(startedAt ? Date.parse(startedAt) : null)
  const lastChange = useRef<number | null>(null)
  // The server's own last step change, and when that answer arrived, so 'Last update' follows the database, not this page.
  const serverLast = useRef<{ secs: number; at: number } | null>(null)
  const lastKey = useRef<string>('')

  const running = result?.status === 'running'

  useEffect(() => {
    if (!result) return
    const k = `${result.status}:${result.phase}:${result.done}:${result.percent}`
    if (started.current === null) started.current = Date.now()
    if (k !== lastKey.current) { lastKey.current = k; lastChange.current = Date.now() }
    serverLast.current = result.lastUpdateSeconds != null ? { secs: result.lastUpdateSeconds, at: Date.now() } : null
  }, [result])

  useEffect(() => {
    if (!running || !result?.runId) return
    const runId = result.runId
    const t = setTimeout(async () => {
      try {
        const r = await fetch('/api/social-listening/paid/work', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runId }) })
        // A refused or failed pass keeps the bar and asks again after the next wait.
        if (!r.ok) { setResult((prev) => (prev ? { ...prev } : prev)); return }
        const next = (await r.json()) as PaidStatusResult
        if (next.status === 'ready') { setFinished(true); routerRef.current.refresh() }
        setResult(next)
      } catch {
        setResult((prev) => (prev ? { ...prev } : prev))
      }
    }, POLL_MS)
    return () => clearTimeout(t)
  }, [result, running])

  useEffect(() => {
    if (!running) return
    const i = setInterval(() => {
      const t = Date.now()
      const sl = serverLast.current
      setClock({ elapsed: t - (started.current ?? t), since: sl ? sl.secs * 1000 + (t - sl.at) : t - (lastChange.current ?? t) })
    }, 1000)
    return () => clearInterval(i)
  }, [running])

  async function generate() {
    setMessage(null)
    setFinished(false)
    try {
      const r = await fetch('/api/social-listening/paid/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientSlug, range, newThemes }) })
      const j = (await r.json().catch(() => ({}))) as { runId?: string; error?: string; message?: string }
      if (r.status === 202 && j.runId) {
        started.current = Date.now()
        setResult({ runId: j.runId, status: 'running', phase: 'read', done: 0, total: 0, percent: 5, error: null, waitingSeconds: null })
        return
      }
      setMessage(j.message ?? j.error ?? ERROR_TEXT.db)
    } catch {
      setMessage(ERROR_TEXT.db)
    }
  }

  if (running && result) {
    return (
      <div className={p.panel}>
        <div className={p.bar} role="progressbar" aria-label="Paid Ads Sentiment draft" aria-valuemin={0} aria-valuemax={100} aria-valuenow={result.percent}>
          <div className={p.fill} style={{ width: `${result.percent}%` }} />
        </div>
        <p className={p.line} aria-live="polite">{phaseLine({ phase: result.phase, done: result.done, total: result.total })}</p>
        {clock && <p className={p.small}>Running for {ago(clock.elapsed)}. Last update {ago(clock.since)} ago.</p>}
        {result.waitingSeconds ? <p className={p.warn}>OpenAI is busy, trying again in {result.waitingSeconds} seconds</p> : null}
      </div>
    )
  }

  const failed = result?.status === 'failed'
  return (
    <div className={p.panel}>
      {finished && <p className={p.line} aria-live="polite">Draft ready. Review it below.</p>}
      {failed && result?.error && <p className={p.error}>{ERROR_TEXT[result.error] ?? ERROR_TEXT.db}</p>}
      {message && <p className={p.error}>{message}</p>}
      {canGenerate ? (
        <div className={p.row}>
          <button type="button" className={`${s.btn} ${s.primary}`} onClick={generate}>{failed ? 'Try again' : 'Generate draft'}</button>
          <label className={p.small}>
            <input type="checkbox" checked={newThemes} onChange={(e) => setNewThemes(e.target.checked)} /> Find new themes (otherwise this month&apos;s themes are reused)
          </label>
        </div>
      ) : (
        blockedText && <p className={p.small}>{blockedText}</p>
      )}
    </div>
  )
}
