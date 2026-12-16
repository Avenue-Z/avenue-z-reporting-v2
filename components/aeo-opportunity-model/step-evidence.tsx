'use client'
// Step 2, Evidence (spec 5.3). One button, Get evidence, runs two server actions in a row: suggest (auto matching,
// spec 6) then the load, which writes the evidence and its token to the draft itself and answers the draft's new
// revision (spec 9). Two revisions are kept apart here and never mixed:
//   - the draft's (`revision`): every draft write compares it, and the next write carries whichever answer came last.
//   - the pitch setup's (`setupRevision`): the matches' revision, which suggest answers, the load takes, and the
//     evidence records as `setupRevision`. Continue's draft write compares the two on the server (spec 5.3,
//     updateDraftAction, ruling R22), so Continue makes no Peec call.
// The step never writes the draft while Get evidence runs: everything that writes waits on one busy guard.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  loadOpportunityEvidenceAction, openPitchAction, readPromptsAction, saveMatchesAction, suggestMatchesAction, updateDraftAction,
} from '@/app/actions/aeo-opportunity-model'
import { ACTION_FAILED } from '@/components/aeo-outbound/messages'
import { btnCls, cardCls, primaryBtnCls } from '@/components/aeo-outbound/ui'
import { showsSuggestedLabel } from '@/lib/aeo-opportunity-model/contract'
import type { Draft } from '@/lib/aeo-opportunity-model/drafts-store'
import { liveReportSource, type Evidence } from '@/lib/aeo-opportunity-model/evidence'
import { allocateDemand, type ModelRates } from '@/lib/aeo-opportunity-model/model'
import { buildReport, type ReportSource } from '@/lib/aeo-opportunity-model/presentation'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { defaultScope, MAX_CHANNELS, type Match, type MatchInput, type SetupScope } from '@/lib/aeo-opportunity-model/setup'
import { MatchTable, type PromptRow, type RowDemand } from './match-table'
import { writeDraft } from './draft-save-queue'
import {
  CHECK_MATCHES, CHECKS_SAVED_DONE, CHECKS_SAVED_UPDATING, CONTINUE, DAY_OLD, DRAFT_CONFLICT, droppedNote, EVIDENCE_MAX_AGE_MS, GET_EVIDENCE, GET_EVIDENCE_AI, KPI_LABELS, noDemandLine, NOT_AVAILABLE, PICK_ENGINES,
  SAMPLE_DATA, TERMS_CHANGED,
} from './messages'
import { SuggestedLabel } from './suggested-label'
import { ScopeEditor } from './scope-editor'
import { draftHref } from './step-prospect'
import { StaleNotes } from './stale-notes'

// Spec 5.3, word for word.
export const CHECKLIST = [
  'How often AI mentions them',
  'A search term for each question',
  'How many people ask AI about it',
  'Google search volume where AI demand is missing',
] as const
export const SCOPE_SUMMARY = "Change what's included (dates, AI engines, demand month)"
const checkMatches = (n: number) => `Check matches (${n})`
// The approved mockup (.superpowers/mockups/opportunity-hub-v1.html:109-113).
export const WHAT_CAME_BACK = 'What came back'
// Spec 5.3 asks the section to say a scope change applies to every draft on the pitch, without giving the words.
// UNVERIFIED copy: Thomas decides the final words.
export const SCOPE_NOTE = 'This applies to every draft on this pitch.'

const LINES_BY_CALL = [0, 0, 1, 1] as const
type Phase = 'suggest' | 'load' | 'done'
type LineState = 'waiting' | 'running' | 'done'
type Channel = { id: string; description: string }
type Table = { rows: PromptRow[]; matches: Match[]; scope: SetupScope; revision: number | null }

/** 1 to MAX_CHANNELS engines, as scopeSchema (setup.ts) allows. Outside that the page asks staff to pick engines. */
const enginesInRange = (scope: SetupScope) => scope.channelIds.length >= 1 && scope.channelIds.length <= MAX_CHANNELS
const scopeKey = (scope: SetupScope) => JSON.stringify([scope.startDate, scope.endDate, [...scope.channelIds].sort(), scope.profoundMonth])
const toInput = ({ promptId, profoundTerm, ahrefsKeyword }: Match): MatchInput => ({ promptId, profoundTerm, ahrefsKeyword })

/** Line `index` of the checklist: lines 1 and 2 tick when suggest answers, lines 3 and 4 when the load does. */
function lineState(index: number, phase: Phase | null, stopped: boolean): LineState {
  const call = LINES_BY_CALL[index]
  const reached = phase === 'done' ? 2 : phase === 'load' ? 1 : 0
  if (call < reached) return 'done'
  if (call === reached && phase !== null && phase !== 'done' && !stopped) return 'running'
  return 'waiting'
}
const GLYPH: Record<LineState, string> = { done: '✓', running: '●', waiting: '○' }
const GLYPH_CLS: Record<LineState, string> = { done: 'text-[#60FF80]', running: 'text-[#60FDFF]', waiting: 'text-text-muted' }

/** Each question's monthly AI demand from the evidence: its demand group's total, and how many questions share the group. */
function demandByPrompt(evidence: Evidence, source: ReportSource, rates: ModelRates): Map<string, RowDemand> {
  const groups = allocateDemand(source.groups, rates).rows
  return new Map(evidence.rows.map((row, index) => {
    const group = source.prompts?.[index]?.group ?? null
    const pooled = group === null ? undefined : groups[group]
    return [row.promptId, { value: pooled?.monthlyDemand ?? null, sharedBy: pooled?.promptCount ?? 1 }]
  }))
}

/** `suggestOn`: whether AEO_OPPORTUNITY_SUGGEST lets Get evidence suggest terms with AI (Paul review fix 1). The server
 * enforces the switch in suggestMatches. This only hides the line that says AI is used. Off unless the page says so. */
/** `onPickEngines` hears whether engines must be picked, so the page's What to do line can say so (flow.tsx). */
/** `onEvidenceReady` hears whether the evidence is in and Continue would take it, so the What to do line can say so (flow.tsx). */
/** `openMatchesOnOpen`: the page was opened by Results' Check matches link (`matches=1`), so the table opens by itself once. */
export function StepEvidence({ draft, rates, suggestOn = false, onPickEngines, onEvidenceReady, openMatchesOnOpen = false }: {
  draft: Draft; rates: ModelRates; suggestOn?: boolean; onPickEngines?: (pick: boolean) => void
  onEvidenceReady?: (ready: boolean) => void; openMatchesOnOpen?: boolean
}) {
  const router = useRouter()
  const ids = useId()
  const pitchId = draft.source.kind === 'pitch' ? draft.source.pitchId : null
  const { market } = draft.prospect
  const [evidence, setEvidence] = useState<Evidence | null>(draft.evidence)
  // The pitch setup's revision as last read: undefined until read, null when the pitch has no setup yet.
  const [setupRevision, setSetupRevision] = useState<number | null | undefined>(undefined)
  const [channels, setChannels] = useState<Channel[] | null>(null)
  // Engines with answers, as the step's first open read them. Only that effect sets it: Get evidence and Check matches
  // read the pitch again but do not replace it (review log item 3).
  const [enginesWithData, setEnginesWithData] = useState<string[] | null>(null)
  // The scope as the screen first showed it (on file, or defaultScope, less any engine the pitch no longer has), and
  // the scope on screen. The pitch's scope is written only when the two differ: the user changed it.
  const [baseScope, setBaseScope] = useState<SetupScope | null>(null)
  const [scope, setScope] = useState<SetupScope | null>(null)
  const [openError, setOpenError] = useState('')
  const [phase, setPhase] = useState<Phase | null>(null)
  const [stopped, setStopped] = useState(false)
  const [note, setNote] = useState('')
  // Matches dropped because their prompts left the pitch, by the scope save and by the load (today's lines, R23).
  const [scopeDropped, setScopeDropped] = useState(0)
  const [loadDropped, setLoadDropped] = useState(0)
  const [error, setError] = useState('')
  const [moveError, setMoveError] = useState('')
  const [askEngines, setAskEngines] = useState(false)
  const [table, setTable] = useState<Table | null>(null)
  const [tableError, setTableError] = useState('')
  const [busy, setBusy] = useState(false)
  // Save checks on a draft with evidence asks for Get evidence to run once the save's state is on screen (the effect
  // below), so it reads the revision and scope the save left. `afterSave` is the line that says so: null, running, done.
  const [refreshQueued, setRefreshQueued] = useState(false)
  const [afterSave, setAfterSave] = useState<'running' | 'done' | null>(null)
  // Set before any await and cleared when the call ends (or, after a successful Continue, never), so no two writes overlap.
  const busyRef = useRef(false)
  // The draft's revision. Taken from the draft, then from each answer that changes the draft (the load, Continue).
  const revision = useRef(draft.revision)
  // When the page opened: evidence loaded before this by more than a day is old (spec 5.3).
  const [openedAt] = useState(() => Date.now())

  useEffect(() => {
    if (!pitchId) return
    let live = true
    void (async () => {
      try {
        const result = await openPitchAction(pitchId)
        if (!live) return
        if (!result.ok) {
          setOpenError(result.error)
          return
        }
        const channelIds = result.pitch.channels.map((channel) => channel.id)
        const known = new Set(channelIds)
        // Scope uses the saved setup if there is one, else the server's default: the days Peec has data for the pitch
        // (openPitchAction). The local defaultScope is only a fallback for an answer without one.
        const base = result.setup?.scope ?? result.defaultScope ?? defaultScope(channelIds)
        setChannels(result.pitch.channels)
        setEnginesWithData(result.pitch.enginesWithData)
        setSetupRevision(result.setup?.revision ?? null)
        // An engine the pitch no longer has can't be loaded, so it leaves the scope on screen (today's rule, evidence-step.tsx).
        const shown = { ...base, channelIds: base.channelIds.filter((id) => known.has(id)) }
        setBaseScope(shown)
        setScope(shown)
      } catch {
        if (live) setOpenError(ACTION_FAILED)
      }
    })()
    return () => { live = false }
  }, [pitchId])

  // Runs Get evidence once after a Save checks asked for it. An effect, not a call from saveChecks: there the revision and
  // scope are still the ones from before the save, and Get evidence must read the ones the save left (followSaved).
  // saveChecks keeps the lock for it, so no click can start anything in between.
  useEffect(() => {
    if (!refreshQueued) return
    setRefreshQueued(false)
    void getEvidence(true)
    // getEvidence is a new function each render. Only the queued flag decides when this runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshQueued])

  // Paul's review of #754 (issue #756). The page holds three copies of the pitch's state: the setup's revision, the scope
  // as saved (baseScope) and the scope on screen. Every time it learns the saved state again (a re-read after a lost
  // first save, Check matches, Save checks), all three follow it, so the picker shows the scope suggest and the load will
  // use (suggestMatchesAction reads the saved one). Two exceptions keep today's rules: a picker edit not saved yet stays,
  // and Get evidence saves it; with no scope saved there is nothing to follow, so the picker keeps what it shows and Get
  // evidence saves that. An engine the pitch no longer has leaves the scope, as on the first open.
  function followSaved(setupAt: number | null, saved: SetupScope | null, known: Channel[] | null) {
    setSetupRevision(setupAt)
    if (!saved) return
    const ids = known ? new Set(known.map((channel) => channel.id)) : null
    const shown = ids ? { ...saved, channelIds: saved.channelIds.filter((id) => ids.has(id)) } : saved
    // The picker is disabled while any call runs, so scope and baseScope here are what the screen showed when it started.
    const edited = scope !== null && baseScope !== null && scopeKey(scope) !== scopeKey(baseScope)
    setBaseScope(shown)
    if (!edited) setScope(shown)
  }

  function lock() {
    if (busyRef.current) return false
    busyRef.current = true
    setBusy(true)
    return true
  }
  function unlock() {
    busyRef.current = false
    setBusy(false)
  }

  /** `fromSave`: run by Save checks (the effect below), not by a click. Only it shows the saved line. */
  async function getEvidence(fromSave = false) {
    if (!pitchId) return
    // A run from Save checks takes over the lock saveChecks kept (no gap a click could take). Any other run locks here.
    if (!fromSave && !lock()) return
    setAfterSave(fromSave ? 'running' : null)
    setError('')
    setNote('')
    setMoveError('')
    setScopeDropped(0)
    setLoadDropped(0)
    setAskEngines(false)
    setStopped(false)
    setPhase('suggest')
    const stop = (message: string) => {
      setError(message === 'conflict' ? DRAFT_CONFLICT : message)
      setStopped(true)
      setAfterSave(null)
    }
    try {
      // A scope changed under "Change what's included" is saved to the pitch first, so suggest and the load read it
      // (scope is stored once per pitch, spec 5.3). The pitch's matches go back as they are, read fresh, so none is lost.
      // A pitch with no setup saves the scope on screen first, with no matches and no re-open (preselect spec 3.2, review log
      // item 14), so suggest finds a saved scope and never builds a default that could differ from the ticked engines. The
      // revision it answers makes a second Get evidence with the same scope save nothing (item 15). A save that loses to
      // another tab answers its conflict message and suggest does not run.
      // No engine ticked asks for engines before anything is saved or suggested: on a pitch with no setup, suggest would build
      // its own default from a fresh Peec read and could tick engines staff never saw. A saved scope is never empty
      // (scopeSchema, setup.ts), so this only meets a default scope. More than MAX_CHANNELS ticked asks the same way, before any
      // call: the server would refuse that scope (staging, 2026-12-14).
      if (scope && !enginesInRange(scope)) {
        setAskEngines(true)
        setPhase(null)
        setAfterSave(null)
        return
      }
      if (setupRevision === null && scope) {
        const saved = await saveMatchesAction({ projectId: pitchId, market, expectedRevision: null, scope, matches: [], confirmedPromptIds: [] })
        if (!saved.ok) {
          // Usually someone saved first. Read the pitch again and follow what is saved, so the next press works and the
          // picker shows the scope it will use. The save's own message stays: a failed re-read changes nothing, and the
          // next press saves again, which is right for a save that failed for another reason.
          try {
            const fresh = await openPitchAction(pitchId)
            if (fresh.ok) followSaved(fresh.setup?.revision ?? null, fresh.setup?.scope ?? null, fresh.pitch.channels)
          } catch {
            // Nothing to follow.
          }
          return stop(saved.error)
        }
        setScopeDropped(saved.dropped)
        setBaseScope(scope)
        setSetupRevision(saved.revision)
      } else if (scope && baseScope && scopeKey(scope) !== scopeKey(baseScope)) {
        const fresh = await openPitchAction(pitchId)
        if (!fresh.ok) return stop(fresh.error)
        const saved = await saveMatchesAction({
          projectId: pitchId, market, expectedRevision: fresh.setup?.revision ?? null, scope,
          matches: (fresh.setup?.matches ?? []).map(toInput), confirmedPromptIds: [],
        })
        if (!saved.ok) return stop(saved.error)
        setScopeDropped(saved.dropped)
        setBaseScope(scope)
        setSetupRevision(saved.revision)
      }
      const suggested = await suggestMatchesAction({ draftId: draft.id, pitchId })
      if (!suggested.ok) {
        if (suggested.error === PICK_ENGINES) {
          setAskEngines(true)
          setPhase(null)
          setAfterSave(null)
          return
        }
        return stop(suggested.error)
      }
      if (suggested.revision === null) return stop(ACTION_FAILED)
      setSetupRevision(suggested.revision)
      // Spec 6.3: some questions got no term. The load still runs for the rest.
      if (suggested.failed) setNote(suggested.failed)
      setPhase('load')
      // The load writes the draft on the server, so it waits for this tab's earlier draft writes and its answer's draft
      // revision is recorded (writeDraft, ruling R24). Its `revision` is the setup's, and `draftRevision` the newest
      // draft revision this tab knows, which the evidence is written at (Paul review fix 3).
      const setupAt = suggested.revision
      const loaded = await writeDraft(draft.id, revision.current, (latest) =>
        loadOpportunityEvidenceAction({ projectId: pitchId, revision: setupAt, draftId: draft.id, draftRevision: latest }))
      if (!loaded.ok) return stop(loaded.error)
      revision.current = loaded.revision
      setLoadDropped(loaded.droppedMatches)
      setEvidence(loaded.evidence)
      setSetupRevision(loaded.evidence.setupRevision)
      setTable(null)
      setPhase('done')
      if (fromSave) setAfterSave('done')
    } catch {
      stop(ACTION_FAILED)
    } finally {
      unlock()
    }
  }

  async function onContinue() {
    if (!lock()) return
    setMoveError('')
    setAfterSave(null)
    let moved = false
    try {
      // The server refuses the move with TERMS_CHANGED when the stored evidence is not on the pitch's current matches
      // (spec 5.3, ruling R22), from the database only.
      const result = await writeDraft(draft.id, revision.current, (latest) => updateDraftAction({ draftId: draft.id, revision: latest, step: 'assumptions' }))
      if (!result.ok) {
        // A stale write answers 'conflict' and nothing is overwritten (spec 9). Nothing on screen is cleared.
        setMoveError(result.error === 'conflict' ? DRAFT_CONFLICT : result.error)
        return
      }
      revision.current = result.revision
      moved = true
      router.push(draftHref(draft.id, 'assumptions'))
    } catch {
      setMoveError(ACTION_FAILED)
    } finally {
      // After a success the step stays busy while the next page loads, so nothing writes twice (step-prospect.tsx).
      if (!moved) unlock()
    }
  }

  async function openMatches() {
    if (!pitchId || !lock()) return
    setTableError('')
    setAfterSave(null)
    try {
      // The matches are read fresh (suggest may have changed them), and the question text is read again from Peec (spec 9).
      // With no evidence yet the table gets no demand, so every row reads Not loaded yet (clarity round 4).
      const fresh = await openPitchAction(pitchId)
      if (!fresh.ok) {
        setTableError(fresh.error)
        return
      }
      const current = fresh.setup?.revision ?? null
      followSaved(current, fresh.setup?.scope ?? null, fresh.pitch.channels)
      const tableScope = fresh.setup?.scope ?? fresh.defaultScope ?? defaultScope(fresh.pitch.channels.map((channel) => channel.id))
      // No engine ticked, or more than MAX_CHANNELS: the pick-engines line shows and the section opens, and the prompts read is
      // not made (spec 3.4). Neither a saved scope (scopeSchema) nor a default (defaultScope, setup.ts) goes over the cap, so
      // that half only guards.
      // The finally below unlocks.
      if (!enginesInRange(tableScope)) {
        setAskEngines(true)
        return
      }
      const prompts = await readPromptsAction({ projectId: pitchId, market, scope: tableScope })
      if (!prompts.ok) {
        setTableError(prompts.error)
        return
      }
      setTable({
        rows: prompts.rows.map(({ promptId, text }) => ({ promptId, text })),
        matches: fresh.setup?.matches ?? [], scope: tableScope, revision: current,
      })
    } catch {
      setTableError(ACTION_FAILED)
    } finally {
      unlock()
    }
  }

  async function saveChecks(matches: MatchInput[], confirmedPromptIds: string[]): Promise<string | null> {
    if (!pitchId || !table) return null
    if (!lock()) return null
    setAfterSave(null)
    // True once Get evidence is queued: the lock then stays held and passes to it (getEvidence's fromSave).
    let handedOff = false
    try {
      const result = await saveMatchesAction({ projectId: pitchId, market, expectedRevision: table.revision, scope: table.scope, matches, confirmedPromptIds })
      if (!result.ok) return result.error
      // The setup moved on, so the loaded evidence is now out of date and the step asks to Get evidence again (spec 5.3).
      // The scope saved is the table's, so the picker follows it (issue #756).
      followSaved(result.revision, table.scope, channels)
      setTable({ ...table, matches: result.matches, revision: result.revision })
      // Every save moves the revision, a tick of Looks right included, so evidence already loaded is now out of date.
      // Get it again straight away rather than leave Continue locked (click-through 2026-12-14). With no evidence yet
      // there is nothing out of date and Get evidence stays the user's click.
      if (evidence !== null) {
        setAfterSave('running')
        setRefreshQueued(true)
        handedOff = true
      }
      return null
    } catch {
      return ACTION_FAILED
    } finally {
      if (!handedOff) unlock()
    }
  }

  const source = useMemo<ReportSource | null>(
    () => (draft.source.kind === 'sample' ? SAMPLE_SOURCE : evidence ? liveReportSource(evidence) : null),
    [draft.source.kind, evidence],
  )
  const came = useMemo(() => {
    if (!source) return null
    // Today's three summary stats (buildReport, presentation.ts), with a missing demand shown as Not available.
    const { summary } = buildReport(source, null, rates)
    const demand = allocateDemand(source.groups, rates)
    return {
      stats: [summary[0].value, demand.monthlyDemand === null ? NOT_AVAILABLE : summary[1].value, summary[2].value],
      // Audit finding 3: missing (no term or no observation) and measured zeros are counted apart.
      noDemand: noDemandLine(demand.totalPrompts - demand.positivePrompts - demand.zeroPrompts, demand.zeroPrompts),
    }
  }, [source, rates])
  const demand = useMemo(
    () => (evidence && source && draft.source.kind === 'pitch' ? demandByPrompt(evidence, source, rates) : new Map<string, RowDemand>()),
    [evidence, source, rates, draft.source.kind],
  )

  // Check matches counts the questions: the ones read for the table, else the evidence's. Before either there is no count.
  const promptCount = table?.rows.length ?? evidence?.rows.length ?? null
  // R27 (spec 5.3 :125, mockup :116): one Check matches, in the Get evidence card while the draft has no evidence, then
  // beside Continue in What came back.
  const checkMatchesButton = (
    <button type="button" className={btnCls} disabled={busy} onClick={() => void openMatches()}>
      {promptCount === null ? CHECK_MATCHES : checkMatches(promptCount)}
    </button>
  )
  const stale = evidence !== null && setupRevision !== undefined && setupRevision !== evidence.setupRevision
  const loadedAt = evidence ? Date.parse(evidence.loadedAt) : null
  const dayOld = loadedAt !== null && (!Number.isFinite(loadedAt) || openedAt - loadedAt > EVIDENCE_MAX_AGE_MS)
  const needsEngines = askEngines
    || (channels !== null && channels.length > MAX_CHANNELS && scope !== null && scope.channelIds.length === 0)
  // Opens the section each time engines must be picked. Never closes it: the first engine ticked would otherwise shut it.
  // A layout effect, so the section is open in the same commit that shows the line inside it. A plain effect runs
  // later, and in that gap the line sat inside a closed section, hidden (it made the pick-engines test flaky on CI).
  const scopeRef = useRef<HTMLDetailsElement>(null)
  useLayoutEffect(() => {
    if (needsEngines && scopeRef.current) scopeRef.current.open = true
  }, [needsEngines])
  useEffect(() => {
    onPickEngines?.(needsEngines)
  }, [needsEngines, onPickEngines])
  // Ready: evidence is on screen, its matches are the pitch's current ones (Continue is not locked by `stale`), it is not a
  // day old (DAY_OLD says to get it again), no engines must be picked, and Get evidence is not running. `setupRevision`
  // is undefined until the pitch is read, so nothing is ready before that read.
  const loading = busy && (phase === 'suggest' || phase === 'load')
  const evidenceReady = evidence !== null && setupRevision !== undefined && !stale && !dayOld && !needsEngines && !loading
  useEffect(() => {
    onEvidenceReady?.(evidenceReady)
  }, [evidenceReady, onEvidenceReady])
  // Issue map finding 12: opened from Results' Check matches link, the table opens as if Check matches were clicked, once.
  // It waits for the first read of the pitch (setupRevision is undefined until then), so openMatches never races it, and
  // does nothing when that read failed (its error is on screen) or on a sample (no pitch). The ref keeps it to one run for
  // the life of the step, whatever renders after.
  const openedMatches = useRef(false)
  useEffect(() => {
    if (!openMatchesOnOpen || !pitchId || openedMatches.current || setupRevision === undefined) return
    openedMatches.current = true
    void openMatches()
    // openMatches is a new function each render. Only the first read decides when this runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openMatchesOnOpen, pitchId, setupRevision])

  return (
    <div className="space-y-4">
      {/* A sample makes no calls (spec 11), so it has no Get evidence card: Sample data labels the figures, as on Results
          (step-results.tsx). Click-through item 2: a card holding only this label read as empty. */}
      {pitchId === null && <p className="text-sm font-semibold text-white">{SAMPLE_DATA}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {pitchId !== null && (
          <section className={`${cardCls} min-w-0 space-y-4`} aria-labelledby={`${ids}-get`}>
              <h2 id={`${ids}-get`} className="text-lg font-bold text-white">{GET_EVIDENCE}</h2>
              {phase !== null && (
                <ul aria-labelledby={`${ids}-get`} className="space-y-1.5">
                  {CHECKLIST.map((line, index) => {
                    const state = lineState(index, phase, stopped)
                    return (
                      <li key={line} data-state={state} className={`flex gap-2 text-sm ${state === 'waiting' ? 'text-text-muted' : 'text-white'}`}>
                        <span aria-hidden="true" className={GLYPH_CLS[state]}>{GLYPH[state]}</span>
                        <span>{line}</span>
                      </li>
                    )
                  })}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className={primaryBtnCls} disabled={busy} onClick={() => void getEvidence()}>{GET_EVIDENCE}</button>
                {/* Reachable before any evidence (final review C1): the refusals that name Check matches must be actionable. */}
                {evidence === null && checkMatchesButton}
              </div>
              {afterSave && <p role="status" className="text-sm text-white">{afterSave === 'running' ? CHECKS_SAVED_UPDATING : CHECKS_SAVED_DONE}</p>}
              {suggestOn && <p className="text-xs text-text-muted">{GET_EVIDENCE_AI}</p>}
              {tableError && <p role="alert" className="text-sm text-[#FF6B6B]">{tableError}</p>}
              {note && <p role="status" className="text-sm text-[#FFFC60]">{note}</p>}
              {scopeDropped > 0 && <p className="text-sm text-white/75">{droppedNote(scopeDropped)}</p>}
              {loadDropped > 0 && <p className="text-sm text-white/75">{droppedNote(loadDropped)}</p>}
              {error && <p role="alert" className="text-sm text-[#FF6B6B]">{error}</p>}
              {openError && <p role="alert" className="text-sm text-[#FF6B6B]">{openError}</p>}
              {/* Closed by default and opened by the effect above when engines must be picked (spec 5.3). */}
              <details ref={scopeRef} className="rounded-md border border-white/[0.06]">
                <summary className="cursor-pointer px-3 py-2 text-xs text-text-muted hover:text-white">{SCOPE_SUMMARY}</summary>
                <div className="space-y-3 border-t border-white/[0.06] p-3">
                  <p className="text-xs text-text-muted">{SCOPE_NOTE}</p>
                  {needsEngines && <p className="text-sm text-[#FFFC60]">{PICK_ENGINES}</p>}
                  {scope && channels && (
                    <ScopeEditor scope={scope} channels={channels} withData={enginesWithData} disabled={busy} emptyHint={null}
                      onChange={(change) => {
                        setScope({ ...scope, ...change })
                        setAskEngines(false)
                      }} />
                  )}
                </div>
              </details>
          </section>
        )}

        {came && (
          <section className={`${cardCls} min-w-0 space-y-4`} aria-labelledby={`${ids}-came`}>
            <h2 id={`${ids}-came`} className="text-lg font-bold text-white">{WHAT_CAME_BACK}</h2>
            <dl className="grid gap-3 sm:grid-cols-3">
              {KPI_LABELS.map((label, index) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs text-text-muted">{label}</dt>
                  <dd className="text-xl font-bold tabular-nums text-white">{came.stats[index]}</dd>
                </div>
              ))}
            </dl>
            {evidence && pitchId !== null && showsSuggestedLabel(evidence.rows) && <SuggestedLabel />}
            {came.noDemand && <p className="text-xs text-text-muted">{came.noDemand}</p>}
            {stale && <p role="status" className="text-sm text-[#FFFC60]">{TERMS_CHANGED}</p>}
            {dayOld && <p role="status" className="text-sm text-[#FFFC60]">{DAY_OLD}</p>}
            {evidence && pitchId !== null && <StaleNotes evidence={evidence} now={openedAt} />}
            <div className="flex flex-wrap items-center gap-3">
              {/* Check matches first, then Continue (mockup opportunity-hub-v1.html:116, spec 5.3). */}
              {evidence !== null && pitchId !== null && checkMatchesButton}
              <button type="button" className={primaryBtnCls} disabled={busy || stale} onClick={() => void onContinue()}>{CONTINUE}</button>
            </div>
            {moveError && !(stale && moveError === TERMS_CHANGED) && <p role="alert" className="text-sm text-[#FF6B6B]">{moveError}</p>}
          </section>
        )}
      </div>

      {table && (
        <div className={`${cardCls} min-w-0`}>
          {/* The table stays on screen, locked, while Save checks gets the evidence again, so the line shows here too. */}
          {/* Not a second status region: the Get evidence card's line is the one read out. */}
          {afterSave === 'running' && <p className="mb-3 text-sm text-white">{CHECKS_SAVED_UPDATING}</p>}
          {/* Keyed by the setup revision: after Save checks the table starts again from what the server stored. */}
          <MatchTable key={table.revision ?? 'none'} rows={table.rows} matches={table.matches} demand={evidence === null ? null : demand} disabled={busy} onSave={saveChecks} />
        </div>
      )}
    </div>
  )
}
