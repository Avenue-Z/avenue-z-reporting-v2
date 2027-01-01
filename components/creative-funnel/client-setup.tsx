'use client'
// One client, from its first check to its settings. What shows comes from the client's record and its newest request, never from
// this browser, so leaving and coming back lands on the right step.
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { requestSetup, type SetupResult } from '@/app/actions/creative-funnel-setup'
import { ConfirmDialog } from '@/components/aeo-outbound/confirm-dialog'
import { btnCls, cardCls, inputCls, primaryBtnCls } from '@/components/aeo-outbound/ui'
import { useLeaveGuard } from '@/components/aeo-outbound/use-leave-guard'
import {
  allowed, blockedText, CLIENTS_PATH, codeSentence, compareRange, isOpen, KIND_NAMES, NAME_MAX, previewOpens, ranSince, REFUSED, requestLine, STATE_NAMES, stepOf,
  UNAVAILABLE, zeroDates, type SetupKind, type SetupRequest, type SetupState, type Step,
} from '@/lib/creative-funnel/setup'
import { SPENDING_LIMIT } from '@/lib/creative-funnel/refresh'
import { GOALS, goalFor, isPlainName, OPTIONS_VERSION, startView, type View, type ViewErrors } from '@/lib/creative-funnel/view'
import { CompareForm } from './compare-form'
import { PreviewFrame } from './preview'
import { ViewForm } from './view-form'

const STEPS: { key: Step; name: string }[] = [
  { key: 'account', name: 'Account' }, { key: 'view', name: 'Set up' }, { key: 'pull', name: 'Pull' },
  { key: 'compare', name: 'Compare' }, { key: 'live', name: 'Go live' },
]
const HOUR = 60 * 60_000
// What a person types into. When an earlier request of the same kind is still open, theirs was not the one that got saved.
const TYPED: SetupKind[] = ['view', 'compare', 'name']

function Steps({ at }: { at: Step }) {
  const now = STEPS.findIndex((s) => s.key === at)
  return (
    <ol className="my-6 grid gap-2 sm:grid-cols-5" aria-label="Steps">
      {STEPS.map((s, i) => (
        <li key={s.key} aria-current={i === now ? 'step' : undefined}
          className={`rounded-md border px-3 py-2 text-sm ${i === now ? 'border-white font-semibold text-white' : 'border-white/[0.08] text-text-muted'}`}>
          {i + 1}. {s.name}{i < now && <span className="ml-2 text-xs">Done</span>}
        </li>
      ))}
    </ol>
  )
}

/** A saved view as the form sends it: without the job's revision. */
const plainView = ({ goal, steps, cards, untracked, targets, minimum }: View): View => ({ goal, steps, cards, untracked, targets, minimum })

/** The sentence for a request that was turned down before it was saved. */
function refusal(r: Extract<SetupResult, { ok: false }>): string {
  if (r.reason === 'refused') return REFUSED
  if (r.reason === 'unavailable') return UNAVAILABLE
  if (r.reason === 'invalid') return r.viewErrors ? 'Some of this needs fixing.' : 'Check what you typed and try again.'
  return codeSentence(r.reason) ?? UNAVAILABLE
}

/** Starts again when the client's saved name changes, so an old one is never put back. */
function NameForm({ saved, busy, onSave }: { saved: string; busy: boolean; onSave: (name: string) => void }) {
  const [name, setName] = useState(saved)
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); onSave(name.trim()) }}>
      <label className="text-xs text-text-muted">Name
        <input className={`${inputCls} mt-1 block w-64 max-w-full`} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <button type="submit" className={btnCls} disabled={busy || name.trim() === saved || !isPlainName(name.trim(), NAME_MAX)}>Save name</button>
    </form>
  )
}

export type ClientSetupProps = { accountId: string; initial: SetupState; owner: boolean; history: SetupRequest[]; limit?: boolean }

export function ClientSetup({ accountId, initial, owner, history, limit = false }: ClientSetupProps) {
  const router = useRouter()
  const [state, setState] = useState(initial)
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  // What was on screen when the spending limit was found reached. Google has paused our job, so nothing moves until something runs.
  const [limitedAt, setLimitedAt] = useState(limit ? initial : null)
  const [viewErrors, setViewErrors] = useState<ViewErrors>({})
  const [confirm, setConfirm] = useState<{ title: string; label: string; kind: SetupKind; payload: unknown } | null>(null)
  const [leave, setLeave] = useState<(() => void) | null>(null)
  const [dirty, setDirty] = useState(false)
  useLeaveGuard(dirty, (go) => setLeave(() => go))

  const { client, request, preview, now } = state

  // Our job answers in its own time. Watch while something is open, or while the numbers for a saved setup are on their way.
  const waiting = isOpen(request) || (!!client?.draft && !preview && (client.state === 'checking' || client.state === 'live'))
  const busyRef = useRef(sending)
  useEffect(() => { busyRef.current = sending })
  useEffect(() => {
    if (!waiting) return
    const controller = new AbortController()
    let pending = false
    async function poll() {
      if (document.hidden || pending || busyRef.current) return
      pending = true
      try {
        const response = await fetch(`/api/creative-funnel/setup?${new URLSearchParams({ account: accountId })}`, { cache: 'no-store', signal: controller.signal })
        if (controller.signal.aborted || busyRef.current) return
        if (response.ok) {
          const next: SetupState = await response.json()
          // It can be answered after a press already brought something newer.
          setState((shown) => (next.now >= shown.now ? next : shown))
          setNotice('')
        }
        else setNotice(response.status === 403 || response.status === 404 ? REFUSED : UNAVAILABLE)
      } catch {
        if (!controller.signal.aborted) setNotice(UNAVAILABLE)
      } finally {
        pending = false
      }
    }
    const timer = window.setInterval(poll, 15_000)
    document.addEventListener('visibilitychange', poll)
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', poll) }
  }, [accountId, waiting])
  // The history below comes from the server. Fetch it again when a request ends.
  const open = isOpen(request)
  const wasOpen = useRef(open)
  useEffect(() => {
    if (wasOpen.current && !open) router.refresh()
    wasOpen.current = open
  }, [open, router])

  async function ask(kind: SetupKind, payload: unknown = {}) {
    setSending(true); setNotice(''); setViewErrors({})
    try {
      const result = await requestSetup(kind, accountId, client?.revision ?? null, payload)
      if (result.state) setState(result.state)
      if (result.ok) {
        setLimitedAt(null)
        if (result.joined && result.state.request?.kind !== kind) setNotice('Something else is already running for this client. Try yours again after it.')
        else if (result.joined && TYPED.includes(kind)) setNotice("An earlier one is still running, so yours wasn't saved. Try again after it.")
        else if (kind === 'view') setDirty(false)
      } else {
        // A start was tried, so the limit wasn't reached when this press asked.
        if (result.reason === 'spending_limit') setLimitedAt(state)
        else if (result.reason === 'start_failed') setLimitedAt(null)
        // A failed start is already the newest request, so its own line says it.
        if (result.reason !== 'start_failed' || result.state?.request?.status !== 'failed') setNotice(refusal(result))
        if (result.viewErrors) setViewErrors(result.viewErrors)
      }
    } catch {
      setNotice(UNAVAILABLE)
    } finally {
      setSending(false)
    }
  }
  const saveView = (view: View) => void ask('view', { view, options_version: OPTIONS_VERSION })

  const line = requestLine(request, now)
  const busy = sending || line.busy
  const limited = !!limitedAt && !ranSince(limitedAt, state)
  const text = notice || (limited ? SPENDING_LIMIT : line.text)
  const status = <p role="status" aria-atomic="true" className="min-h-6 text-sm text-white">{text}</p>
  const check = <button type="button" className={primaryBtnCls} disabled={busy} onClick={() => void ask('check')}>Check again</button>

  function body() {
    if (state.broken) return <p className="text-sm text-white">Can&apos;t load this client right now.</p>
    if (!client) {
      if (request?.kind === 'add' && request.status === 'failed' && request.code === 'name_taken') {
        return <Link className="text-sm text-white underline underline-offset-4" href={`${CLIENTS_PATH}/new`}>Use another name</Link>
      }
      return request?.kind === 'add' && !line.busy && request.name !== null
        ? <button type="button" className={primaryBtnCls} disabled={busy} onClick={() => void ask('add', { display_name: request.name, confirmed: true })}>Try again</button>
        : null
    }
    const step = stepOf(client, now)
    const current = client.draft ?? client.view
    const goal = goalFor(state.found?.goal)
    const form = (label: string) => (
      <ViewForm key={current?.revision ?? 'new'} initial={current ?? startView(goal ?? GOALS[0])} suggested={goal?.key} noCounts={state.found?.noCounts ?? []}
        saveLabel={label} busy={busy} onSave={saveView} onDirty={setDirty} serverErrors={viewErrors} />
    )
    const again = client.draft && (
      <button type="button" className={primaryBtnCls} disabled={busy} onClick={() => saveView(plainView(client.draft!))}>Make a new preview</button>
    )
    const range = preview?.ranges.find((r) => r.key === compareRange(client))
    const compare = preview && range && current
      ? <CompareForm key={preview.loadId} accountId={accountId} goal={current.goal} range={range} busy={busy}
          onSend={(spend, results) => void ask('compare', { load_id: preview.loadId, spend, results })} />
      : <><p className="mb-3 text-sm text-white">There are no numbers to compare yet. Make a new preview.</p>{again}</>
    const publish = (label: string) => preview && (
      <button type="button" className={primaryBtnCls} disabled={busy}
        onClick={() => setConfirm({ title: `Put this live for everyone at Avenue Z?`, label, kind: 'publish', payload: { load_id: preview.loadId } })}>{label}</button>
    )
    const reopen = owner && allowed('reopen', client) && (
      <button type="button" className={primaryBtnCls} disabled={busy} onClick={() => void ask('reopen')}>{client.state === 'removed' ? 'Bring it back' : 'Let them compare again'}</button>
    )
    // Everyone past the pull can still change what they set up. It makes a new preview.
    const change = <details className="mt-8"><summary className="cursor-pointer text-sm text-white">Change the setup</summary><div className="mt-4">{form('Save and pull the numbers')}</div></details>
    // The newest request was about this pull and it isn't coming: it failed, never started, or only opened the client again.
    const stuck = !!request && !line.busy && ['add', 'check', 'view', 'reopen'].includes(request.kind) && (request.status !== 'done' || request.kind === 'reopen')
    const late = !!request && now - request.requestedAt > HOUR
    const off = "These don't match, so this client stays off the list. An owner will look."

    if (step === 'account') return <><p className="mb-3 text-sm text-white">{client.name} isn&apos;t ready. {blockedText(client)}</p>{check}</>
    if (step === 'view') {
      // Its first check hasn't finished, or didn't make it.
      if (request && ['add', 'check'].includes(request.kind) && request.status !== 'done') return line.busy ? null : check
      return form('Save and pull the numbers')
    }
    if (step === 'pull') {
      if (client.state === 'blocked') return <><p className="mb-3 text-sm text-white">{client.name} isn&apos;t ready. {blockedText(client)}</p><div className="mb-6">{check}</div>{form('Save and pull the numbers')}</>
      if (request?.kind === 'view' && request.status !== 'done') return line.busy ? null : form('Save and pull the numbers')
      if (line.busy && request?.kind === 'check') return null
      if (stuck) return <><p className="mb-3 text-sm text-white">No numbers are on their way. Check again to pull them.</p>{check}</>
      return (
        <>
          {!limited && <p className="text-sm text-white">Pulling ads. About 20 minutes. You can close this page.</p>}
          {late && <div className="mt-3"><p className="mb-3 text-sm text-white">This is taking longer than usual.</p>{check}</div>}
        </>
      )
    }
    if (step === 'compare') {
      if (client.state === 'blocked') return <><p className="mb-3 text-sm text-white">{off}</p>{reopen}</>
      return <>{compare}{preview && range && <div className="mt-4">{again}</div>}{change}</>
    }
    if (step === 'live') {
      return preview?.opens
        ? <><PreviewFrame key={preview.loadId} preview={preview} name={client.name} /><div className="mt-4 flex flex-wrap gap-3">{publish('Go live')}{again}</div>{change}</>
        : <>{again}{change}</>
    }

    // In use, paused or removed: its settings.
    if (client.state === 'removed') return <><p className="mb-3 text-sm text-white">{codeSentence('removed')}</p>{reopen}</>
    const zero = zeroDates(client)
    const failed = client.state === 'live' && !!client.compare && !client.compare.matched && client.compare.goal === (client.draft ?? client.view)?.goal
    const discard = client.draft && allowed('discard', client) && (
      <button type="button" className={btnCls} disabled={busy}
        onClick={() => setConfirm({ title: 'Discard this new setup? The live report stays as it is.', label: 'Discard', kind: 'discard', payload: {} })}>Discard</button>
    )
    return (
      <div className="space-y-6">
        {zero && (
          <section className={cardCls} aria-label="Zero results">
            <p className="text-sm text-white">{zero}. Meta shows no results for these dates. Look in Ads Manager. Is it really 0?</p>
            <button type="button" className={`${primaryBtnCls} mt-3`} disabled={busy} onClick={() => void ask('zero')}>Yes, it&apos;s really 0</button>
          </section>
        )}
        {client.state === 'paused' && <p className="text-sm text-white">This client is paused. Its report shows its last numbers. Start it to change its setup.</p>}
        {client.state === 'live' && client.draft && (
          <section className={cardCls} aria-label="New setup">
            <h2 className="mb-3 text-base font-semibold text-white">New setup, not live yet</h2>
            {failed ? <><p className="mb-3 text-sm text-white">These don&apos;t match, so the new setup stays off. An owner will look.</p>{reopen}</>
              : !preview && (late || stuck) ? <><p className="mb-3 text-sm text-white">The preview hasn&apos;t come through.</p>{again}</>
              : !preview ? !limited && <p className="text-sm text-white">Making the preview. About 6 minutes, or about 20 when the goal or the minimum changed. You can close this page.</p>
                : previewOpens(client, now) ? <PreviewFrame key={preview.loadId} preview={preview} name={client.name} /> : compare}
            <div className="mt-4 flex flex-wrap gap-3">{!failed && preview && previewOpens(client, now) && publish('Publish')}{preview && again}{discard}</div>
          </section>
        )}
        {client.state === 'live' && form('Save and preview')}
        <section className={cardCls} aria-label="Name and pause">
          <NameForm key={client.name} saved={client.name} busy={busy} onSave={(name) => void ask('name', { display_name: name })} />
          <div className="mt-4 flex flex-wrap gap-3">
            {client.state === 'live' && (
              <button type="button" className={btnCls} disabled={busy}
                onClick={() => setConfirm({ title: `Pause ${client.name}? Its numbers stop updating. Everyone still sees the last ones.`, label: 'Pause', kind: 'pause', payload: {} })}>Pause</button>
            )}
            {client.state === 'paused' && <button type="button" className={primaryBtnCls} disabled={busy} onClick={() => void ask('start')}>Start</button>}
          </div>
        </section>
      </div>
    )
  }

  const step = client ? stepOf(client, now) : 'account'
  const notes = client?.checks.filter((c) => c.result === 'note' && c.id !== 'compare') ?? []
  return (
    <div>
      <h1 className="text-2xl font-bold text-white [overflow-wrap:anywhere]">{client?.name ?? request?.name ?? 'Client'}</h1>
      <p className="mt-1 text-sm text-text-muted">Account {accountId}{client && ` · ${STATE_NAMES[client.state]}`}</p>
      <div className="my-4">{status}</div>
      {step && !state.broken && <Steps at={step} />}
      {/* Read out when it changes. The steps above say it to everyone who can see them. */}
      {step && !state.broken && <p role="status" className="sr-only">Step {STEPS.findIndex((s) => s.key === step) + 1} of {STEPS.length}: {STEPS.find((s) => s.key === step)!.name}.</p>}
      {body()}
      {notes.length > 0 && (
        <section className={`${cardCls} mt-6`} aria-label="Good to know">
          <h2 className="mb-2 text-sm font-semibold text-white">Good to know</h2>
          <ul className="space-y-1 text-sm text-text-muted">{notes.map((c) => <li key={c.id}>{c.text}</li>)}</ul>
        </section>
      )}
      {owner && client && (
        <section className={`${cardCls} mt-6`} aria-label="For owners">
          <h2 className="mb-2 text-sm font-semibold text-white">History</h2>
          <ul className="space-y-1 text-xs text-text-muted">
            {history.map((h) => <li key={h.id}>{when(h.requestedAt)}: {h.requestedBy}. {KIND_NAMES[h.kind]}{h.status === 'failed' && ". It didn't work"}.</li>)}
          </ul>
          {allowed('remove', client) && (
            <button type="button" className={`${btnCls} mt-4`} disabled={busy}
              onClick={() => setConfirm({ title: `Remove ${client.name}? It leaves the menu for everyone. An owner can bring it back.`, label: 'Remove', kind: 'remove', payload: {} })}>Remove this client</button>
          )}
        </section>
      )}
      {confirm && (
        <ConfirmDialog title={confirm.title} confirmLabel={confirm.label} cancelLabel="Cancel" onCancel={() => setConfirm(null)}
          onConfirm={() => { const { kind, payload } = confirm; setConfirm(null); void ask(kind, payload) }} />
      )}
      {leave && <ConfirmDialog title="Leave without saving?" confirmLabel="Leave" cancelLabel="Stay" onCancel={() => setLeave(null)} onConfirm={() => { const go = leave; setLeave(null); go() }} />}
    </div>
  )
}

const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const when = (at: number) => clock.format(at)
