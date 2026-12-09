'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import {
  listPitchesAction, loadOpportunityEvidenceAction, openPitchAction, readPromptsAction, saveMatchesAction,
} from '@/app/actions/aeo-opportunity-model'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Evidence } from '@/lib/aeo-opportunity-model/evidence'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { defaultScope, MAX_CHANNELS, type Match, type MatchInput, type SetupScope } from '@/lib/aeo-opportunity-model/setup'

export type LoadedEvidence = { evidence: Evidence; token: string; promptText: Record<string, string> }
export type EvidenceState =
  | { kind: 'sample' }
  | { kind: 'pitch'; pitch: { id: string; name: string; brand: { name: string; domains: string[] } }; loaded: LoadedEvidence | null; stale: boolean }

type Opened = Extract<Awaited<ReturnType<typeof openPitchAction>>, { ok: true }>
type PromptRow = Extract<Awaited<ReturnType<typeof readPromptsAction>>, { ok: true }>['rows'][number]
type Setup = { scope: SetupScope; matches: Match[]; revision: number; updatedBy: string | null; updatedAt: string | null }
type Terms = { profoundTerm: string; ahrefsKeyword: string }

// Copied from the Messages table. Thrown calls (a lost connection) get the generic message for their step.
const LOAD_FAILED = 'Could not load the evidence. Try again.'
const SAVE_MATCHES_FAILED = 'Could not save the matches. Try again.'
const CONFLICT = 'Someone else changed these matches. Reload them before saving.'
const SETUP_CHANGED = 'These matches changed. Reload them.'

const SAMPLE_VALUE = ''
const SAMPLE_STATE: EvidenceState = { kind: 'sample' }
const box = 'min-w-0 rounded-xl border border-white/10 bg-bg-surface'
const field = 'w-full rounded-lg border border-white/15 bg-bg-subtle px-3 py-2 text-sm text-white focus-visible:outline-brand-cyan disabled:opacity-60'
const headCell = 'px-4 py-2.5 text-xs font-bold text-white/65'
const bodyCell = 'px-4 py-3 text-sm'
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 })
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const showVisibility = (value: number | null) => value === null ? 'No observation' : percent.format(value)
const showVolume = (value: number | null) => value === null ? 'No observation' : whole.format(value)

const byPrompt = (a: MatchInput, b: MatchInput) => (a.promptId < b.promptId ? -1 : a.promptId > b.promptId ? 1 : 0)
const toDraft = (matches: Match[]): Record<string, Terms> =>
  Object.fromEntries(matches.map((match) => [match.promptId, { profoundTerm: match.profoundTerm ?? '', ahrefsKeyword: match.ahrefsKeyword ?? '' }]))
const orNull = (text: string) => text.trim() === '' ? null : text.trim()
/** The matches the screen holds, in the shape the setup stores: trimmed, blank as null, rows with no term left out. */
const fromDraft = (draft: Record<string, Terms>): MatchInput[] => Object.entries(draft)
  .map(([promptId, terms]) => ({ promptId, profoundTerm: orNull(terms.profoundTerm), ahrefsKeyword: orNull(terms.ahrefsKeyword) }))
  .filter((match) => match.profoundTerm !== null || match.ahrefsKeyword !== null)
  .sort(byPrompt)
const matchesKey = (matches: Match[]) => JSON.stringify(fromDraft(toDraft(matches)))
const scopeKey = (scope: SetupScope) => JSON.stringify([scope.startDate, scope.endDate, [...scope.channelIds].sort(), scope.profoundMonth])
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const droppedNote = (n: number) => `${n} saved ${n === 1 ? 'match belongs' : 'matches belong'} to prompts no longer in this pitch.`
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

function ScopeField({ id, label, type, value, disabled, onChange }: {
  id: string; label: string; type: 'date' | 'month'; value: string; disabled: boolean; onChange: (value: string) => void
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold text-white/85">{label}</label>
      <input id={id} type={type} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className={field} />
    </div>
  )
}

/**
 * The scope fields: Peec dates, the Profound month and the engines. Step 2 shows it under "Change what's included"
 * (spec 5.3); this file's EvidenceStep still uses it until the old long page is retired (plan Task 16). `emptyHint`
 * shows above the engines when none is picked.
 */
export function ScopeEditor({ scope, channels, disabled, emptyHint, onChange }: {
  scope: SetupScope
  channels: { id: string; description: string }[]
  disabled: boolean
  emptyHint: string | null
  onChange: (change: Partial<SetupScope>) => void
}) {
  const ids = useId()
  return (
    <fieldset className="space-y-3">
      <legend className="mb-3 text-sm font-bold text-white">Scope</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        <ScopeField id={`${ids}-start`} label="Peec start date" type="date" value={scope.startDate} disabled={disabled} onChange={(startDate) => onChange({ startDate })} />
        <ScopeField id={`${ids}-end`} label="Peec end date" type="date" value={scope.endDate} disabled={disabled} onChange={(endDate) => onChange({ endDate })} />
        <ScopeField id={`${ids}-month`} label="Profound month" type="month" value={scope.profoundMonth} disabled={disabled} onChange={(profoundMonth) => onChange({ profoundMonth })} />
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold text-white/85">Engines</legend>
        {scope.channelIds.length === 0 && emptyHint && <p className="mb-2 text-xs text-white/65">{emptyHint}</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {channels.map((channel) => (
            <label key={channel.id} className="inline-flex items-center gap-2 text-sm text-white/85">
              <input type="checkbox" className="accent-brand-cyan" checked={scope.channelIds.includes(channel.id)} disabled={disabled}
                onChange={(event) => {
                  const next = new Set(scope.channelIds)
                  if (event.target.checked) next.add(channel.id)
                  else next.delete(channel.id)
                  onChange({ channelIds: channels.map(({ id }) => id).filter((id) => next.has(id)) })
                }} />
              {channel.description}
            </label>
          ))}
        </div>
      </fieldset>
    </fieldset>
  )
}

/**
 * The Evidence step: pick the sample or a Peec pitch, set its scope, match prompts to demand terms, and load signed
 * evidence. Holds all pitch, scope and match state, and reports what the report needs through onChange.
 */
export function EvidenceStep({ lockedTo, onChange }: {
  lockedTo?: 'sample' | { pitchId: string }; onChange: (state: EvidenceState) => void
}) {
  const ids = useId()
  const lockedPitchId = typeof lockedTo === 'object' ? lockedTo.pitchId : null
  const [selected, setSelected] = useState(lockedPitchId ?? SAMPLE_VALUE)
  const [pitches, setPitches] = useState<{ id: string; name: string }[]>([])
  const [listError, setListError] = useState('')
  const [opened, setOpened] = useState<Opened['pitch'] | null>(null)
  const [openError, setOpenError] = useState('')
  const [setup, setSetup] = useState<Setup | null>(null)
  const [scope, setScope] = useState<SetupScope | null>(null)
  const [draft, setDraft] = useState<Record<string, Terms>>({})
  const [rows, setRows] = useState<PromptRow[] | null>(null)
  const [reading, setReading] = useState(false)
  const [savingMatches, setSavingMatches] = useState(false)
  const [matchError, setMatchError] = useState('')
  const [matchNote, setMatchNote] = useState('')
  const [loaded, setLoaded] = useState<LoadedEvidence | null>(null)
  const [loadDropped, setLoadDropped] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(false)
  // Set before the await, so a second click in the same tick cannot start a second charged load.
  const loadingRef = useRef(false)
  // Bumped whenever the pitch changes, so an answer for an earlier pitch is ignored.
  const pitchSeq = useRef(0)
  // The scope on screen, kept beside the state so a prompt read can tell when it finishes whether the scope moved on.
  const scopeKeyRef = useRef<string | null>(null)

  function changeScope(next: SetupScope | null) {
    scopeKeyRef.current = next && scopeKey(next)
    setScope(next)
  }

  async function open(projectId: string, keepLoaded = false) {
    const seq = ++pitchSeq.current
    setOpenError('')
    setRows(null)
    setMatchError('')
    setMatchNote('')
    if (!keepLoaded) {
      setOpened(null)
      setSetup(null)
      changeScope(null)
      setDraft({})
      setLoaded(null)
      setLoadDropped(0)
    }
    setLoadError('')
    let result: Awaited<ReturnType<typeof openPitchAction>>
    try {
      result = await openPitchAction(projectId)
    } catch {
      result = { ok: false, error: LOAD_FAILED }
    }
    if (seq !== pitchSeq.current) return
    if (!result.ok) {
      setOpenError(result.error)
      return
    }
    const channels = new Set(result.pitch.channels.map((channel) => channel.id))
    const saved = result.setup
    const base = saved?.scope ?? defaultScope(result.pitch.channels.map((channel) => channel.id))
    setOpened(result.pitch)
    setSetup(saved ? { scope: saved.scope, matches: saved.matches, revision: saved.revision, updatedBy: saved.updatedBy, updatedAt: saved.updatedAt } : null)
    // An engine the pitch no longer has can't be loaded, so it leaves the scope and the matches need saving again.
    changeScope({ ...base, channelIds: base.channelIds.filter((id) => channels.has(id)) })
    setDraft(toDraft(saved?.matches ?? []))
  }

  const locked = lockedTo !== undefined
  useEffect(() => {
    if (locked) return
    let live = true
    listPitchesAction().then(
      (result) => {
        if (!live) return
        if (result.ok) setPitches(result.pitches)
        else setListError(result.error)
      },
      () => { if (live) setListError(LOAD_FAILED) },
    )
    return () => { live = false }
  }, [locked])

  useEffect(() => {
    // Opens the locked pitch once, on mount.
    if (lockedPitchId) void open(lockedPitchId)
  }, [lockedPitchId])

  function pick(value: string) {
    setSelected(value)
    if (value !== SAMPLE_VALUE) {
      void open(value)
      return
    }
    pitchSeq.current += 1
    setOpened(null)
    setOpenError('')
    setLoaded(null)
    setLoadError('')
  }

  function editScope(change: Partial<SetupScope>) {
    if (!scope) return
    changeScope({ ...scope, ...change })
    // The prompt list belongs to the scope it was read for.
    setRows(null)
    setMatchNote('')
  }

  const draftMatches = useMemo(() => fromDraft(draft), [draft])
  const dirty = setup === null || scope === null
    || scopeKey(scope) !== scopeKey(setup.scope) || JSON.stringify(draftMatches) !== matchesKey(setup.matches)
  const stale = loaded !== null && (dirty || loaded.evidence.setupRevision !== setup?.revision)
  const busy = loading || savingMatches || reading
  const canLoad = opened !== null && setup !== null && !dirty && !busy

  async function editMatches() {
    if (!opened || !scope || reading) return
    const seq = pitchSeq.current
    const readFor = scopeKey(scope)
    // An answer for another pitch or an earlier scope is dropped: its rows belong to a scope no longer on screen.
    const current = () => seq === pitchSeq.current && scopeKeyRef.current === readFor
    setReading(true)
    setMatchError('')
    try {
      const result = await readPromptsAction({ projectId: opened.id, scope })
      if (!current()) return
      if (result.ok) setRows(result.rows)
      else setMatchError(result.error)
    } catch {
      if (current()) setMatchError(LOAD_FAILED)
    } finally {
      setReading(false)
    }
  }

  async function saveMatches() {
    if (!opened || !scope || !rows || savingMatches) return
    const matches = draftMatches
    const seq = pitchSeq.current
    setSavingMatches(true)
    setMatchError('')
    setMatchNote('')
    try {
      const result = await saveMatchesAction({ projectId: opened.id, expectedRevision: setup?.revision ?? null, scope, matches })
      if (seq !== pitchSeq.current) return
      if (!result.ok) {
        setMatchError(result.error)
        return
      }
      // The server keeps only matches for prompts in its own fresh Peec read, so take what it stored.
      const kept = result.matches
      setSetup({ scope, matches: kept, revision: result.revision, updatedBy: null, updatedAt: new Date().toISOString() })
      setDraft(toDraft(kept))
      if (result.dropped > 0) setMatchNote(droppedNote(result.dropped))
    } catch {
      if (seq === pitchSeq.current) setMatchError(SAVE_MATCHES_FAILED)
    } finally {
      setSavingMatches(false)
    }
  }

  async function load() {
    if (loadingRef.current || !opened || !setup || dirty) return
    loadingRef.current = true
    const seq = pitchSeq.current
    setLoading(true)
    setLoadError('')
    try {
      const result = await loadOpportunityEvidenceAction({ projectId: opened.id, revision: setup.revision })
      if (seq !== pitchSeq.current) return
      if (!result.ok) {
        setLoadError(result.error)
        return
      }
      setLoaded({ evidence: result.evidence, token: result.token, promptText: result.promptText })
      setLoadDropped(result.droppedMatches)
    } catch {
      if (seq === pitchSeq.current) setLoadError(LOAD_FAILED)
    } finally {
      loadingRef.current = false
      setLoading(false)
    }
  }

  const listedName = pitches.find((pitch) => pitch.id === selected)?.name
  const state = useMemo<EvidenceState>(() => selected === SAMPLE_VALUE ? SAMPLE_STATE : {
    kind: 'pitch',
    pitch: opened
      ? { id: opened.id, name: opened.name, brand: opened.brand }
      : { id: selected, name: listedName ?? '', brand: { name: '', domains: [] } },
    loaded,
    stale,
  }, [selected, opened, listedName, loaded, stale])
  useEffect(() => { onChange(state) }, [state, onChange])

  const options = selected === SAMPLE_VALUE || pitches.some((pitch) => pitch.id === selected)
    ? pitches
    : [{ id: selected, name: opened?.name ?? listedName ?? selected }, ...pitches]
  const savedMatchCount = setup ? fromDraft(toDraft(setup.matches)).length : 0
  const offerReload = opened !== null && (matchError === CONFLICT || loadError === SETUP_CHANGED)

  return (
    <section className={cn(box, 'space-y-4 p-5')} aria-labelledby={`${ids}-heading`}>
      <h2 id={`${ids}-heading`} className="text-lg font-extrabold">Evidence</h2>
      <div className="max-w-md space-y-1.5">
        <label htmlFor={`${ids}-source`} className="block text-sm font-semibold text-white/85">Evidence source</label>
        <select id={`${ids}-source`} className={field} value={selected} disabled={locked || busy}
          onChange={(event) => pick(event.target.value)}>
          <option value={SAMPLE_VALUE}>Sample: {SAMPLE_SOURCE.label}</option>
          {options.map((pitch) => <option key={pitch.id} value={pitch.id}>{pitch.name}</option>)}
        </select>
      </div>
      {listError && <p role="alert" className="text-sm text-red-300">{listError}</p>}
      {openError && <p role="alert" className="text-sm text-red-300">{openError}</p>}
      {selected !== SAMPLE_VALUE && !opened && !openError && <p role="status" className="text-sm text-white/70">Opening the pitch.</p>}

      {opened && scope && (
        <>
          <div className="border-t border-white/10 pt-4">
            <ScopeEditor scope={scope} channels={opened.channels} disabled={busy} emptyHint={`Pick up to ${MAX_CHANNELS} engines.`} onChange={editScope} />
          </div>

          <div className="space-y-3 border-t border-white/10 pt-4">
            <h3 className="text-sm font-bold text-white">Matches</h3>
            <p className="text-sm text-white/70">
              {setup
                ? `${plural(savedMatchCount, 'matched prompt', 'matched prompts')} saved, revision ${setup.revision}${setup.updatedBy && setup.updatedAt ? ` · saved by ${setup.updatedBy} on ${shortDate(setup.updatedAt)}` : ''}`
                : 'No matches saved for this pitch yet.'}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="ghost" onClick={editMatches} disabled={busy}>Edit matches</Button>
              {offerReload && <Button type="button" variant="ghost" onClick={() => void open(opened.id, true)} disabled={busy}>Reload matches</Button>}
            </div>
            {reading && <p role="status" className="text-sm text-white/70">Reading the prompts from Peec.</p>}
            {rows && (
              <div className="space-y-3">
                <div className="overflow-x-auto rounded-lg border border-white/10">
                  <table aria-label="Prompt matches" className="w-full min-w-[52rem] text-left">
                    <thead>
                      <tr className="border-b border-white/10 bg-bg-subtle/70">
                        <th scope="col" className={headCell}>Prompt</th>
                        <th scope="col" className={headCell}>Topic</th>
                        <th scope="col" className={cn(headCell, 'text-right')}>Visibility</th>
                        <th scope="col" id={`${ids}-profound`} className={headCell}>Profound term</th>
                        <th scope="col" id={`${ids}-ahrefs`} className={headCell}>Ahrefs keyword</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, index) => {
                        const terms = draft[row.promptId] ?? { profoundTerm: '', ahrefsKeyword: '' }
                        const setTerms = (change: Partial<Terms>) => setDraft((current) => ({
                          ...current, [row.promptId]: { ...(current[row.promptId] ?? { profoundTerm: '', ahrefsKeyword: '' }), ...change },
                        }))
                        return (
                          <tr key={row.promptId} className="border-b border-white/10 align-top last:border-0">
                            <th scope="row" id={`${ids}-prompt-${index}`} className={cn(bodyCell, 'max-w-md font-normal text-white')}>{row.text}</th>
                            <td className={cn(bodyCell, 'text-white/75')}>{row.topic}</td>
                            <td className={cn(bodyCell, 'text-right tabular-nums text-white/75')}>{showVisibility(row.visibility)}</td>
                            <td className={bodyCell}>
                              <input className={field} maxLength={200} value={terms.profoundTerm} disabled={busy}
                                aria-labelledby={`${ids}-profound ${ids}-prompt-${index}`}
                                onChange={(event) => setTerms({ profoundTerm: event.target.value })} />
                            </td>
                            <td className={bodyCell}>
                              <input className={field} maxLength={200} value={terms.ahrefsKeyword} disabled={busy}
                                aria-labelledby={`${ids}-ahrefs ${ids}-prompt-${index}`}
                                onChange={(event) => setTerms({ ahrefsKeyword: event.target.value })} />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <Button type="button" onClick={saveMatches} disabled={busy || (setup !== null && !dirty)}>Save matches</Button>
              </div>
            )}
            {matchError && <p role="alert" className="text-sm text-red-300">{matchError}</p>}
            {matchNote && <p role="status" className="text-sm text-white/75">{matchNote}</p>}
          </div>

          <div className="space-y-2 border-t border-white/10 pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" onClick={load} disabled={!canLoad}>Load evidence</Button>
              {loaded && (
                <p className="text-sm text-white/70">
                  Loaded {clock(loaded.evidence.loadedAt)} · Profound {monthName(loaded.evidence.profound.month)} · {loaded.evidence.ahrefs.retrievedAt === null
                    ? 'Ahrefs not needed'
                    : `Ahrefs ${plural(loaded.evidence.ahrefs.requests.length, 'request', 'requests')}${loaded.evidence.ahrefs.units === null ? '' : `, ${whole.format(loaded.evidence.ahrefs.units)} units`}`}
                </p>
              )}
            </div>
            {dirty && <p className="text-xs text-white/65">{rows
              ? 'Save the matches for this scope before loading evidence.'
              : 'Edit and save the matches for this scope before loading evidence.'}</p>}
            {loading && <p role="status" className="text-sm text-white/70">Loading the evidence. This can take up to three minutes.</p>}
            {stale && <p role="status" className="text-sm text-brand-yellow">{dirty
              ? 'The loaded evidence is out of date. Save the matches and load it again.'
              : 'The loaded evidence is out of date. Load it again.'}</p>}
            {loadError && <p role="alert" className="text-sm text-red-300">{loadError}</p>}
            {loaded && loadDropped > 0 && <p className="text-sm text-white/75">{droppedNote(loadDropped)}</p>}
          </div>

          {loaded && (
            <details className="group rounded-lg border border-white/10">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan [&::-webkit-details-marker]:hidden">
                <span className="text-sm font-bold text-white">Loaded prompts</span>
                <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-white/70 group-open:rotate-180" />
              </summary>
              <div className="overflow-x-auto border-t border-white/10">
                <table aria-label="Loaded prompts" className="w-full min-w-[52rem] text-left">
                  <thead>
                    <tr className="border-b border-white/10 bg-bg-subtle/70">
                      <th scope="col" className={headCell}>Prompt</th>
                      <th scope="col" className={headCell}>Topic</th>
                      <th scope="col" className={cn(headCell, 'text-right')}>Visibility</th>
                      <th scope="col" className={headCell}>Profound term</th>
                      <th scope="col" className={headCell}>Ahrefs keyword</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loaded.evidence.rows.map((row) => (
                      <tr key={row.promptId} className="border-b border-white/10 align-top last:border-0">
                        <th scope="row" className={cn(bodyCell, 'max-w-md font-normal text-white')}>{loaded.promptText[row.promptId] ?? row.promptId}</th>
                        <td className={cn(bodyCell, 'text-white/75')}>{row.topic}</td>
                        <td className={cn(bodyCell, 'text-right tabular-nums text-white/75')}>{showVisibility(row.visibility)}</td>
                        <td className={cn(bodyCell, 'text-white/75')}>
                          {row.profoundTerm}
                          {row.profoundTerm !== null && <span className="block text-xs tabular-nums">{showVolume(row.profoundVolume)}</span>}
                        </td>
                        <td className={cn(bodyCell, 'text-white/75')}>
                          {row.ahrefsKeyword}
                          {row.ahrefsKeyword !== null && row.ahrefsQueried && <span className="block text-xs tabular-nums">{showVolume(row.ahrefsVolume)}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </>
      )}
    </section>
  )
}
