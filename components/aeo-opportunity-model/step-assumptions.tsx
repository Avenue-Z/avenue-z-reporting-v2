'use client'
// Step 3, Assumptions (spec 5.4, with the competitor line from 5.5). The user sets the three lifts and the two required
// dollar figures (audit finding 4). The four fixed rates show read only with their sources. Every value saves to the draft as typed,
// through one DraftSaveQueue (800 ms debounce, one save at a time, each carrying the revision the last answer returned).
// Autosave sends only `inputs`, never `step`, so a pitch whose terms changed can't block saving what was typed (R22).
// See results waits for those saves, then moves the draft to results, which is where the server checks the terms.
// Validation and meaning are today's (preview.tsx): a half typed or invalid value is saved as typed and never blocks
// saving, it only keeps See results off.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { updateDraftAction } from '@/app/actions/aeo-opportunity-model'
import { ACTION_FAILED } from '@/components/aeo-outbound/messages'
import { cardCls, inputCls, primaryBtnCls } from '@/components/aeo-outbound/ui'
import { cn } from '@/lib/utils'
import { RATE_CELLS, RATE_SOURCES } from '@/lib/aeo-opportunity-model/contract'
import type { Draft, DraftInputs } from '@/lib/aeo-opportunity-model/drafts-store'
import { competitorRoom, liveReportSource, type CompetitorRoom } from '@/lib/aeo-opportunity-model/evidence'
import { numberInput, parseLift, parseMoney } from '@/lib/aeo-opportunity-model/inputs'
import { HORIZONS, horizonOf, SCENARIOS, type ModelRates, type Scenario } from '@/lib/aeo-opportunity-model/model'
import { liftsSchema, percent } from '@/lib/aeo-opportunity-model/presentation'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import type { ModelConfig } from '@/lib/aeo-opportunity-model/sheet/config'
import { suggestedLifts } from '@/lib/aeo-opportunity-model/suggested-lifts'
import {
  DraftSaveQueue, draftWritesSettled, knownDraftRevision, refreshOnce, refreshRetryOnce, registerDraftFlush, writeDraft, type DraftSaveState,
  type SendResult,
} from './draft-save-queue'
import {
  competitorLine, COMPETITORS_UNAVAILABLE, COST_PER_CLICK, CPC_REQUIRED, DRAFT_CONFLICT, DRAFT_DELETED, ENTER_USD, FIXED_NOTE, FIXED_RATES, FORECAST_LENGTH, GET_EVIDENCE, HELD_LOADING, HELD_RELOAD, LIFETIME_REVENUE,
  LTV_REQUIRED, LIFT_ORDER, LIFT_RANGE, LIFT_UNIT, liftHeading, liftLine, monthsLabel, liftRequired, liftSuggestion, overCompetitorLine, overRoomLine, MONEY_INVALID, NO_COMPETITORS, NO_COMPETITORS_SEEN, REQUIRED, SEE_RESULTS, SET_BY_MODEL,
  TERMS_CHANGED, YOU_SET,
} from './messages'
import { Guidance, guidanceFor } from './guidance'
import { draftHref } from './step-prospect'

type Mark = 'room' | 'competitor'
const RATE_ORDER = Object.keys(RATE_CELLS) as (keyof ModelRates)[]

/**
 * Item A: a lift field's error. Blank asks for the lift (brief p.2 "User-entered", p.4 step 3 "Make clear which values are
 * required"), and anything else parseLift refuses keeps the range line. Step 3 and Results both use it.
 */
export const liftError = (raw: string, scenario: Scenario) =>
  !raw.trim() ? liftRequired(scenario) : parseLift(raw) === null ? LIFT_RANGE : undefined

/** Step 3's competitor line for each state (spec 5.5, H16). Only an observed competitor has a top and a room. */
function rivalLine(rival: CompetitorRoom): string {
  if (rival.status === 'none-tracked') return NO_COMPETITORS
  if (rival.status === 'unavailable') return COMPETITORS_UNAVAILABLE
  if (rival.top === null) return NO_COMPETITORS_SEEN
  return competitorLine(percent.format(rival.top), numberInput(rival.points))
}

/** Points to one decimal, the rounding competitorRoom uses (evidence.ts:168), so 14.39% today leaves 85.6 (mockup :140). */
const roomToGrow = (today: number) => Math.round(Math.max(0, 1 - today) * 1000) / 10

export function Field({ id, label, value, unit, onChange, onBlur, error, mark, describedBy, readOnly, after, maxLength }: {
  id: string; label: string; value: string; unit?: string; onChange: (value: string) => void; onBlur?: () => void; error?: string
  mark?: Mark; describedBy?: string; readOnly: boolean; after?: string; maxLength: number
}) {
  const described = [describedBy, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  return (
    <div className="min-w-0">
      {/* Wraps so a mark such as "required" drops under its label in a narrow column (three lifts at 375 px). */}
      <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
        <label htmlFor={id} className="text-sm font-semibold text-white">{label}</label>
        {after && <span className="text-xs text-text-muted">{after}</span>}
      </div>
      <div className="flex items-center gap-2">
        <input id={id} inputMode="decimal" value={value} readOnly={readOnly} maxLength={maxLength} data-mark={mark}
          aria-invalid={error ? true : undefined} aria-describedby={described}
          onChange={(event) => onChange(event.target.value)} onBlur={onBlur}
          className={cn(inputCls, 'w-full min-w-0', mark && 'border-[#FFFC60]', error && 'border-[#FF6B6B]')} />
        {unit && <span className="shrink-0 text-xs text-text-muted">{unit}</span>}
      </div>
      {error && <p id={`${id}-error`} className="mt-1 text-xs text-[#FF6B6B]">{error}</p>}
    </div>
  )
}

/** inputsSchema's limit for each typed string (drafts-store.ts:18), so nothing typed can be refused for its length. */
export const TYPED_MAX = 200

/** What a step's draft write answers, without sending anything, when the step has fallen behind the draft (ruling R26). */
export const BEHIND = { ok: false, error: 'behind' } as const

/** A step's draft write answer as the save queue reads it: a conflict or BEHIND stops it, and so does a deleted draft (C1). */
export function sendResultOf(result: { ok: true; revision: number } | { ok: false; error: string }): SendResult {
  if (result.ok) return { kind: 'ok', revision: result.revision }
  if (result.error === DRAFT_DELETED) return { kind: 'deleted' }
  return result.error === 'conflict' || result.error === BEHIND.error ? { kind: 'conflict' } : { kind: 'bad', error: result.error }
}

/** The line a stopped queue shows: the draft is gone, or someone else changed it. */
export const stoppedLine = (save: DraftSaveState) => (save.deleted ? DRAFT_DELETED : DRAFT_CONFLICT)

/**
 * The step body's props from useFreshDraft: `held` while the step waits for a newer row, `onBehind` to ask for one, and
 * `heldLine`, the one line a held step shows (R29), null when not held.
 */
export type Freshness = { held: boolean; onBehind: (revision: number) => void; heldLine: string | null }

/**
 * R29: how long a held step waits for the refresh to bring the newer row before it refreshes once more, and again before
 * it asks for a reload. UNVERIFIED value: neither the spec nor Thomas names one.
 */
export const HELD_WAIT_MS = 5_000

/**
 * Ruling R26 (final review I1). A step left inside its save window (Results, say, by the browser's Back) sends what was
 * waiting as it unmounts, after the next step's page was rendered from the older row. So the Assumptions and Results
 * bodies are keyed on the draft revision they started from. On mount this waits for this tab's writes on the draft, and
 * when this tab knows a newer revision than the page rendered, the body is held (it takes no edit and sends nothing)
 * and the page is refreshed, at most once per newer revision. The refreshed draft starts the body again from the newer
 * row. A revision that rises from the body's own saves (each action's revalidation renders the page again) never
 * restarts it: only a revision this hook waits for does.
 *
 * Round A, R29. While held the step shows HELD_LOADING. A refresh can fail or not bring the row (router.refresh gives
 * no answer), so after HELD_WAIT_MS still held it refreshes once more (refreshRetryOnce, once per newer revision, so
 * never a loop), and after another HELD_WAIT_MS still held it shows HELD_RELOAD and stops trying.
 */
export function useFreshDraft(draft: Draft): Freshness & { key: string } {
  const router = useRouter()
  // The router as first seen: Next's is stable, and a stable `behind` keeps the check below to one run per start.
  const [nav] = useState(router)
  const [fresh, setFresh] = useState<{ base: number; waiting: number | null }>({ base: draft.revision, waiting: null })
  // The newer row has arrived: start the body again from it (state adjusted while rendering, React's pattern).
  if (fresh.waiting !== null && draft.revision >= fresh.waiting) setFresh({ base: draft.revision, waiting: null })
  const onBehind = useCallback((revision: number) => {
    setFresh((now) => (now.waiting !== null && now.waiting >= revision ? now : { ...now, waiting: revision }))
    if (refreshOnce(draft.id, revision)) nav.refresh()
  }, [draft.id, nav])
  const { base, waiting } = fresh
  useEffect(() => {
    let live = true
    // Registered before any write the body makes, so it runs before them and sees only writes made before it started.
    void draftWritesSettled(draft.id).then(() => {
      const known = knownDraftRevision(draft.id, base)
      if (live && known > base) onBehind(known)
    })
    return () => { live = false }
  }, [draft.id, base, onBehind])
  // R29: the revision whose refresh and retry both ran out, so the line asks for a reload. Two timers at most per revision.
  const [late, setLate] = useState<number | null>(null)
  useEffect(() => {
    if (waiting === null) return
    let timer = setTimeout(() => {
      if (!refreshRetryOnce(draft.id, waiting)) {
        setLate(waiting)
        return
      }
      nav.refresh()
      timer = setTimeout(() => setLate(waiting), HELD_WAIT_MS)
    }, HELD_WAIT_MS)
    return () => clearTimeout(timer)
  }, [draft.id, waiting, nav])
  const heldLine = waiting === null ? null : late !== null && late >= waiting ? HELD_RELOAD : HELD_LOADING
  return { key: `${draft.id}:${base}`, held: waiting !== null, onBehind, heldLine }
}

/**
 * `fromResults`: the page sent this draft back from Results because a required figure is blank (audit finding 4), the
 * same as clicking See results with it blank, so every blank field asks for its value at once (clarity round 1).
 */
export function StepAssumptions({ draft, config, fromResults = false }: { draft: Draft; config: ModelConfig; fromResults?: boolean }) {
  const { key, ...freshness } = useFreshDraft(draft)
  return <AssumptionsBody key={key} draft={draft} config={config} fromResults={fromResults} {...freshness} />
}

/** Lifts as the fields show them. */
const liftsText = (lifts: Record<Scenario, number>) => ({ Low: numberInput(lifts.Low), Base: numberInput(lifts.Base), High: numberInput(lifts.High) })

const ALL_FIELDS = [...SCENARIOS, 'ltv', 'cpc']

function AssumptionsBody({ draft, config, fromResults, held, onBehind, heldLine }: { draft: Draft; config: ModelConfig; fromResults: boolean } & Freshness) {
  const router = useRouter()
  const ids = useId()
  // The evidence the lines read: the sample's, or the draft's own. A pitch draft with no evidence yet has no lines.
  const source = useMemo(
    () => (draft.source.kind === 'sample' ? SAMPLE_SOURCE : draft.evidence ? liveReportSource(draft.evidence) : null),
    [draft.source.kind, draft.evidence],
  )
  const today = source?.observed.meanVisibility ?? null
  const room = today === null ? null : roomToGrow(today)
  // A pitch reads its evidence (spec 5.5). The sample tracks no competitors, so it shows no competitor line (Round A, C5).
  const rival = draft.source.kind === 'pitch' && draft.evidence ? competitorRoom(draft.evidence) : null
  // New business call, 2026-12-16: what the lifts open with. Null only when there is no evidence to read.
  const suggested = today === null ? null : suggestedLifts(rival, today, config.lifts)
  // The draft's inputs as typed. Only three blank lifts are filled in, so nothing typed or copied from a version is ever
  // replaced. Opening the step writes nothing: the filled lifts are saved with the first edit, or by See results.
  const [inputs, setInputs] = useState<DraftInputs>(() => (
    suggested && SCENARIOS.every((scenario) => !draft.inputs.lifts[scenario].trim())
      ? { ...draft.inputs, lifts: liftsText(suggested.lifts) } : draft.inputs
  ))
  const [save, setSave] = useState<DraftSaveState>({ saving: false, unsaved: false, revision: draft.revision, error: null, stopped: false, deleted: false })
  // One queue for the life of the step. Its answers update `save`, so the screen shows the newest error or the conflict.
  // Each save goes through this tab's record of the draft's writes (writeDraft), which sends the newest revision known.
  // A newer revision than the queue's own means another write in this tab changed the draft since this step rendered
  // (R26): what is on screen may be older, so nothing is sent and the queue stops as for a conflict.
  const [queue] = useState(() => new DraftSaveQueue<DraftInputs>(async (value, revision): Promise<SendResult> => {
    const result = await writeDraft(draft.id, revision, async (latest) => {
      if (latest <= revision) return updateDraftAction({ draftId: draft.id, revision: latest, inputs: value })
      onBehind(latest)
      return BEHIND
    })
    return sendResultOf(result)
  }, draft.revision, setSave, ACTION_FAILED))
  // Clarity round 1: the fields left at least once. A blank field's required line waits for this, so a fresh draft does
  // not open in red. An invalid value still shows its line as it is typed. See results stays off while anything is blank.
  const [left, setLeft] = useState<ReadonlySet<string>>(() => new Set(fromResults ? ALL_FIELDS : []))
  const leave = (field: string) => setLeft((now) => (now.has(field) ? now : new Set(now).add(field)))
  const [moveError, setMoveError] = useState('')
  const [busy, setBusy] = useState(false)
  // Set before the first await and cleared only when the move fails, so a second click never writes twice, before the
  // answer or while Results is loading (step-evidence.tsx onContinue).
  const busyRef = useRef(false)

  // Leaving the step (the header's Back, the hub link) sends what is still waiting at once rather than dropping it.
  useEffect(() => () => { void queue.flush() }, [queue])
  // The header's Back sends what is waiting and waits for it before it opens the step before (R26).
  useEffect(() => registerDraftFlush(draft.id, () => queue.flush()), [draft.id, queue])
  // Held for a newer row: nothing waiting is sent, now or when this body unmounts (R26).
  useEffect(() => {
    if (held) queue.stop()
  }, [held, queue])

  const stopped = save.stopped
  function change(next: DraftInputs) {
    // After a conflict nothing typed could be saved, so the fields are read only and what is on screen stays (spec 9).
    if (stopped || held || busyRef.current) return
    setInputs(next)
    queue.edit(next)
  }

  const months = horizonOf(inputs)
  const values = { Low: parseLift(inputs.lifts.Low), Base: parseLift(inputs.lifts.Base), High: parseLift(inputs.lifts.High) }
  const ltv = parseMoney(inputs.lifetimeRevenue)
  const cpc = parseMoney(inputs.costPerClick)
  const checked = liftsSchema.safeParse(values)
  const invalidOrder = SCENARIOS.every((s) => values[s] !== null) && !checked.success
  // Audit finding 4: LTV and CPC are required, so a blank blocks See results as an invalid amount does.
  const valid = checked.success && ltv !== undefined && cpc !== undefined && ltv !== null && cpc !== null

  function markOf(scenario: Scenario): Mark | undefined {
    const value = values[scenario]
    if (value === null) return undefined
    if (room !== null && value > room) return 'room'
    // A gap of 0 means the brand is level or ahead, so no lift would "pass" a competitor it is already past.
    if (rival?.status === 'observed' && rival.points !== null && rival.points > 0 && value > rival.points) return 'competitor'
    return undefined
  }

  async function seeResults() {
    if (busyRef.current || !valid || stopped || held) return
    busyRef.current = true
    setBusy(true)
    setMoveError('')
    let moved = false
    try {
      const flushed = await queue.flush()
      if (flushed.stopped) return
      // The step write carries the inputs on screen too, so nothing typed since the last save is left behind.
      const result = await writeDraft(draft.id, flushed.revision, async (latest) => {
        if (latest <= flushed.revision) return updateDraftAction({ draftId: draft.id, revision: latest, step: 'results', inputs })
        onBehind(latest)
        return BEHIND
      })
      // Behind a newer row (R26): the step is held and starts again from it. Nothing was sent.
      if (!result.ok && result.error === BEHIND.error) return
      if (!result.ok) {
        // A stale write answers 'conflict' and nothing is overwritten (spec 9). Saving stops, as for an autosave
        // conflict, so nothing typed afterwards can look saved. A deleted draft stops it the same way (Round A, C1).
        // Nothing on screen is cleared.
        if (result.error === 'conflict' || result.error === DRAFT_DELETED) queue.stop(result.error === DRAFT_DELETED)
        setMoveError(result.error === 'conflict' ? DRAFT_CONFLICT : result.error)
        return
      }
      moved = true
      router.push(draftHref(draft.id, 'results'))
    } catch {
      setMoveError(ACTION_FAILED)
    } finally {
      if (!moved) {
        busyRef.current = false
        setBusy(false)
      }
    }
  }

  const lineId = `${ids}-room`
  const rivalId = `${ids}-rival`
  const suggestionId = `${ids}-suggestion`
  // While held for a newer row the stopped queue is not a conflict, so no error shows (R26), only the held line (R29).
  const saveError = held ? null : stopped ? stoppedLine(save) : save.error
  const locked = stopped || busy || held

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={`${cardCls} min-w-0 space-y-4`} aria-labelledby={`${ids}-set`}>
        <span id={`${ids}-set`} className="text-xs font-bold uppercase tracking-wide text-[#60FDFF]">{YOU_SET}</span>
        {/* The first choice, since the lift below is the lift by its last month. */}
        <fieldset disabled={locked} className="space-y-2">
          <legend className="text-lg font-bold text-white">{FORECAST_LENGTH}</legend>
          <div className="inline-flex flex-wrap gap-1 rounded-2xl bg-bg-subtle p-1">
            {HORIZONS.map((horizonMonths) => (
              <label key={horizonMonths} className="cursor-pointer">
                <input className="peer sr-only" type="radio" name={`${ids}-length`} value={horizonMonths} checked={months === horizonMonths}
                  onChange={() => change({ ...inputs, horizonMonths })} />
                <span className="block rounded-full px-3 py-1 text-xs font-semibold text-text-muted hover:text-white peer-checked:bg-bg-surface peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-white">{monthsLabel(horizonMonths)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-lg font-bold text-white">{liftHeading(months)}</legend>
          {today !== null && room !== null && (
            <p id={lineId} className="text-xs text-text-muted">{liftLine(percent.format(today), numberInput(room))}</p>
          )}
          {rival && (
            <p id={rivalId} className="text-xs text-text-muted">
              {rivalLine(rival)}
            </p>
          )}
          <div className="grid grid-cols-3 gap-2">
            {SCENARIOS.map((scenario) => {
              const mark = markOf(scenario)
              return (
                <Field key={scenario} id={`${ids}-${scenario}`} label={scenario} after={REQUIRED} value={inputs.lifts[scenario]} unit={LIFT_UNIT}
                  readOnly={locked} maxLength={TYPED_MAX} mark={mark}
                  describedBy={mark === undefined ? suggestionId : `${mark === 'room' ? lineId : rivalId} ${suggestionId}`}
                  error={inputs.lifts[scenario].trim() || left.has(scenario) ? liftError(inputs.lifts[scenario], scenario) : undefined}
                  onBlur={() => leave(scenario)}
                  onChange={(value) => change({ ...inputs, lifts: { ...inputs.lifts, [scenario]: value } })} />
              )
            })}
          </div>
          {SCENARIOS.flatMap((scenario) => {
            const mark = markOf(scenario)
            if (mark === undefined) return []
            return [<p key={scenario} className="text-sm text-[#FFFC60]">{mark === 'room' ? overRoomLine(scenario) : overCompetitorLine(scenario)}</p>]
          })}
          {invalidOrder && <p role="alert" className="text-sm text-[#FF6B6B]">{LIFT_ORDER}</p>}
          <p id={suggestionId} className="text-xs text-text-muted">{liftSuggestion(suggested ?? { from: 'model', capped: false }, liftsText(suggested?.lifts ?? config.lifts))}</p>
          <Guidance text={guidanceFor(config.guidance.lift, months)} />
        </fieldset>
        <div className="space-y-3 border-t border-white/[0.06] pt-3">
          {draft.prospect.market !== 'US' && <p className="text-sm text-white">{ENTER_USD}</p>}
          <div>
            <Field id={`${ids}-ltv`} label={LIFETIME_REVENUE} after={REQUIRED} value={inputs.lifetimeRevenue}
              readOnly={locked} maxLength={TYPED_MAX} error={ltv === undefined ? MONEY_INVALID : ltv === null && left.has('ltv') ? LTV_REQUIRED : undefined}
              onBlur={() => leave('ltv')} onChange={(value) => change({ ...inputs, lifetimeRevenue: value })} />
            <Guidance text={config.guidance.ltv} className="mt-1" />
          </div>
          <div>
            <Field id={`${ids}-cpc`} label={COST_PER_CLICK} after={REQUIRED} value={inputs.costPerClick}
              readOnly={locked} maxLength={TYPED_MAX} error={cpc === undefined ? MONEY_INVALID : cpc === null && left.has('cpc') ? CPC_REQUIRED : undefined}
              onBlur={() => leave('cpc')} onChange={(value) => change({ ...inputs, costPerClick: value })} />
            <Guidance text={config.guidance.cpc} className="mt-1" />
          </div>
        </div>
        {saveError && <p role="alert" className="text-sm text-[#FF6B6B]">{saveError}</p>}
        {held && heldLine && <p role="status" className="text-sm text-[#FFFC60]">{heldLine}</p>}
      </section>

      <section className={`${cardCls} min-w-0 space-y-4`} aria-labelledby={`${ids}-fixed`}>
        <span id={`${ids}-fixed`} className="text-xs font-bold uppercase tracking-wide text-text-muted">{SET_BY_MODEL}</span>
        <div>
          <h2 className="text-lg font-bold text-white">{FIXED_RATES}</h2>
          <p className="text-xs text-text-muted">{FIXED_NOTE}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <tbody>
              {RATE_ORDER.map((rate) => (
                <tr key={rate} className="border-b border-white/[0.06] last:border-0">
                  <th scope="row" className="py-2 pr-3 font-normal text-white/80">{RATE_CELLS[rate].label}</th>
                  <td className="py-2 text-white">
                    <b className="tabular-nums">{percent.format(config.rates[rate])}</b>
                    <span className="block text-xs text-text-muted">{RATE_SOURCES[rate]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className={primaryBtnCls} disabled={busy || !valid || stopped || held} onClick={() => void seeResults()}>{SEE_RESULTS}</button>
        {moveError && moveError !== saveError && (
          <p role="alert" className="text-sm text-[#FF6B6B]">
            <span>{moveError}</span>
            {moveError === TERMS_CHANGED && (
              <> <Link href={draftHref(draft.id, 'evidence')} className="font-semibold text-white underline">{GET_EVIDENCE}</Link></>
            )}
          </p>
        )}
      </section>
    </div>
  )
}
