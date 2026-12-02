'use client'
// The staff status bar for a Paid Ads Sentiment run (spec 2026-12-02-paid-ads-sentiment-design.md, section 4, D21). It shows
// only what the server answered: the bar moves when work finishes, never on a timer. While a run works it asks for more
// work 5 s after each answer, so a tab never has two passes in flight, and while a pass is in flight it reads the progress
// (GET, no work) every 3 s, so the bar moves as each step finishes rather than once a pass ends. Staff only; never in the
// client view or the PDF.
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ERROR_TEXT } from '@/lib/organic-social/paid-sentiment/messages'
import { PHASE_ORDER, phaseLine, type PhaseName } from '@/lib/organic-social/paid-sentiment/progress'
import type { PaidErrorCode } from '@/lib/organic-social/paid-sentiment/types'
import s from '../design/kit.module.css'
import p from './paid.module.css'

export type PaidStatusResult = {
  runId: string | null; status: 'running' | 'ready' | 'failed'; phase: PhaseName; done: number; total: number; percent: number
  error: PaidErrorCode | null; waitingSeconds: number | null; lastUpdateSeconds?: number | null
}

const POLL_MS = 5000
const READ_MS = 3000
// The full brand gradient, inline as the brand system asks.
const BRAND = 'linear-gradient(90deg, #FFFC60, #60FF80, #60FDFF, #39A0FF, #6034FF)'
const STAGE: Record<PhaseName, string> = { read: 'Read', label: 'Label', propose: 'Themes', tag: 'Tag', examples: 'Examples', takeaways: 'Takeaways', finish: 'Save' }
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
  // True while a work pass (POST) is in flight: no second pass starts, and progress reads (GET) only run then.
  const inFlight = useRef(false)

  const running = result?.status === 'running'

  useEffect(() => {
    if (!result) return
    const k = `${result.status}:${result.phase}:${result.done}:${result.percent}`
    if (started.current === null) started.current = Date.now()
    if (k !== lastKey.current) { lastKey.current = k; lastChange.current = Date.now() }
    serverLast.current = result.lastUpdateSeconds != null ? { secs: result.lastUpdateSeconds, at: Date.now() } : null
  }, [result])

  useEffect(() => {
    if (!running || !result?.runId || inFlight.current) return
    const runId = result.runId
    const t = setTimeout(async () => {
      inFlight.current = true
      try {
        const r = await fetch('/api/social-listening/paid/work', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runId }) })
        inFlight.current = false
        // A refused or failed pass keeps the bar and asks again after the next wait.
        if (!r.ok) { setResult((prev) => (prev ? { ...prev } : prev)); return }
        const next = (await r.json()) as PaidStatusResult
        if (next.status === 'ready') { setFinished(true); routerRef.current.refresh() }
        setResult(next)
      } catch {
        inFlight.current = false
        setResult((prev) => (prev ? { ...prev } : prev))
      }
    }, POLL_MS)
    return () => clearTimeout(t)
  }, [result, running])

  useEffect(() => {
    if (!running || !result?.runId) return
    const runId = result.runId
    const i = setInterval(async () => {
      if (!inFlight.current) return
      try {
        const r = await fetch(`/api/social-listening/paid/work?runId=${runId}`, { cache: 'no-store' })
        if (!r.ok || !inFlight.current) return
        const next = (await r.json()) as PaidStatusResult
        // Only a running answer for this run, and never backwards: the pass's own answer settles ready or failed.
        if (next.runId !== runId || next.status !== 'running') return
        setResult((prev) => (prev && prev.status === 'running' && next.percent >= prev.percent ? next : prev))
      } catch {
        // A missed read changes nothing; the next one or the pass's answer catches up.
      }
    }, READ_MS)
    return () => clearInterval(i)
  }, [running, result?.runId])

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
    const at = PHASE_ORDER.indexOf(result.phase)
    const pct = Math.max(0, Math.min(100, result.percent))
    return (
      <section className={p.status} aria-label="Paid Ads Sentiment draft">
        <div className={p.accent} style={{ background: BRAND }} />
        <div className={p.head}>
          <p className={p.eyebrow}>Drafting Paid Ads Sentiment</p>
          <p className={p.pct}>{pct}%</p>
        </div>
        <p className={p.now} aria-live="polite">{phaseLine({ phase: result.phase, done: result.done, total: result.total })}</p>
        <div className={p.track} role="progressbar" aria-label="Paid Ads Sentiment draft" aria-valuemin={0} aria-valuemax={100} aria-valuenow={result.percent}>
          <div className={p.fill} style={{ width: `${pct}%`, background: BRAND, backgroundSize: `${Math.round(10000 / Math.max(pct, 1))}% 100%` }} />
        </div>
        <ol className={p.stages}>
          {PHASE_ORDER.map((ph, n) => {
            const state = n < at ? 'done' : n === at ? 'now' : 'todo'
            return (
              <li key={ph} className={p.stage} data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
                <span className={p.dot} aria-hidden="true" />{STAGE[ph]}
              </li>
            )
          })}
        </ol>
        {clock && <p className={p.meta}>Running for {ago(clock.elapsed)}. Last update {ago(clock.since)} ago.</p>}
        {result.waitingSeconds ? <p className={p.warn}>OpenAI is busy, trying again in {result.waitingSeconds} seconds</p> : null}
      </section>
    )
  }

  const failed = result?.status === 'failed'
  return (
    <section className={p.status} aria-label="Paid Ads Sentiment draft">
      {finished && <p className={p.ready} aria-live="polite"><span className={p.check} aria-hidden="true" />Draft ready. Review it below.</p>}
      {failed && result?.error && <p className={p.error}>{ERROR_TEXT[result.error] ?? ERROR_TEXT.db}</p>}
      {message && <p className={p.error}>{message}</p>}
      {canGenerate ? (
        <div className={p.row}>
          <button type="button" className={`${s.btn} ${s.primary}`} onClick={generate}>{failed ? 'Try again' : 'Generate draft'}</button>
          <label className={p.option}>
            <input type="checkbox" checked={newThemes} onChange={(e) => setNewThemes(e.target.checked)} /> Find new themes (otherwise this month&apos;s themes are reused)
          </label>
        </div>
      ) : (
        blockedText && <p className={p.small}>{blockedText}</p>
      )}
    </section>
  )
}
