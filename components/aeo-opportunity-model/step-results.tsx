'use client'
// Step 4, Results (spec 5.5, 8, 10). The screenshare view, in spec 5.5's order: the suggested label, three KPI cards, the
// projection card full width (bug 1: no side column), the comparison, top topics, the assumptions and sources panel, then
// Save version.
// - The lifts are edited here behind Edit, with step 3's fields and checks, and the scenario switch sits on the projection
//   card. Both save to the draft as `inputs` through one DraftSaveQueue, never with `step` (ruling R22).
// - While a field is invalid the numbers and the chart stay on the last valid lifts, the chart stays mounted with its
//   animation off, and "Showing the last valid lifts" says so (bug 3). Save version is off until every field is valid, so
//   the last valid numbers are never what gets saved (Review Focus 3).
// - The runtime gate runs on the raw numbers before anything renders. An error replaces the numbers with spec 10's line and
//   logs the rule codes only. A warning blocks nothing.
// - Save version flushes the queue, then saves through writeDraft with the draft id (the save deletes the draft), then
//   opens the saved page. A refusal shows the action's error and leaves everything on screen.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { saveOpportunityVersionAction, updateDraftAction } from '@/app/actions/aeo-opportunity-model'
import { ACTION_FAILED } from '@/components/aeo-outbound/messages'
import { cardCls, primaryBtnCls } from '@/components/aeo-outbound/ui'
import { LineChart } from '@/components/charts/line-chart'
import { CHART_COLORS } from '@/lib/constants'
import { cn } from '@/lib/utils'
import { showsSuggestedLabel } from '@/lib/aeo-opportunity-model/contract'
import type { Draft, DraftInputs } from '@/lib/aeo-opportunity-model/drafts-store'
import { liveReportSource } from '@/lib/aeo-opportunity-model/evidence'
import { resultGateInput, runGate } from '@/lib/aeo-opportunity-model/gate'
import { blankDollars, numberInput, parseLift, parseMoney } from '@/lib/aeo-opportunity-model/inputs'
import { allocateDemand, SCENARIOS, type Scenario } from '@/lib/aeo-opportunity-model/model'
import {
  buildReport, liftsSchema, makePresentation, OPPORTUNITY_PATH, percent, presentationFingerprint, prospectSchema, roundShown, savedSource, tableFigure,
  type Assumptions, type DisplayProjection, type Prospect, type ReportSource,
} from '@/lib/aeo-opportunity-model/presentation'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { DraftSaveQueue, markDraftLeaving, registerDraftFlush, writeDraft, type DraftSaveState, type SendResult } from './draft-save-queue'
import type { ToolModel } from './flow'
import {
  CHECK_MATCHES, COMMERCIAL_VALUE, COMPARE_TITLE, cappedLine, CPC_REQUIRED, DAY_OLD, DRAFT_DELETED, EDIT, EVIDENCE_MAX_AGE_MS, FINAL_VISIBILITY, INCREMENTAL_EXPOSURE,
  gateMissing, GET_EVIDENCE, KPI_DEMAND_DETAIL, KPI_LABELS, kpiQuestions, coverageDetail, LIFT_ORDER, LIFT_UNIT, liftSummary,
  LTV_REQUIRED, MODELED_CUSTOMERS, MODELED_VISITS, MONEY_INVALID, monthsLabel, NOT_AVAILABLE, PROJECTION_TITLE, PROSPECT_INVALID, RESULTS_CAVEAT, resultsCaveat, EVIDENCE_NOTE,
  SAMPLE_DATA, SAVE_FAILED, SAVE_VERSION, SCENARIO_LEGEND, SEARCH_VALUE, SELECTED_MARK, SHOWING_LAST_VALID, STEP_LABELS, TERMS_CHANGED,
} from './messages'
import { panelEntries, SourcesPanel } from './sources-panel'
import { BEHIND, Field, liftError, sendResultOf, stoppedLine, TYPED_MAX, useFreshDraft, type Freshness } from './step-assumptions'
import { TopicsTable } from './topics-table'
import { SuggestedLabel } from './suggested-label'
import { draftHref } from './step-prospect'
import { StaleNotes } from './stale-notes'

type Values = Omit<Assumptions, 'scenario'>

/** The typed inputs as numbers, or null while any field is invalid (today's checks, preview.tsx and step 3). */
function valuesOf(inputs: DraftInputs): Values | null {
  const lifts = liftsSchema.safeParse({ Low: parseLift(inputs.lifts.Low), Base: parseLift(inputs.lifts.Base), High: parseLift(inputs.lifts.High) })
  const lifetimeRevenue = parseMoney(inputs.lifetimeRevenue)
  const costPerClick = parseMoney(inputs.costPerClick)
  if (!lifts.success || lifetimeRevenue === undefined || costPerClick === undefined) return null
  // The length is picked, so it is always valid. Without it a longer forecast would show and save as 12 months.
  return { lifts: lifts.data, lifetimeRevenue, costPerClick, ...(inputs.horizonMonths === undefined ? {} : { horizonMonths: inputs.horizonMonths }) }
}

const or = (raw: number | null, shown: string) => (raw === null ? NOT_AVAILABLE : shown)
// The brand gradient, only as the 2px top accent of the three KPI cards (plan global constraint, mockup :34).
const ACCENT = 'linear-gradient(135deg, #FFFC60, #60FF80, #60FDFF, #39A0FF, #6034FF)'
const COMPARE_ROWS: [string, keyof DisplayProjection['values']][] = [
  [FINAL_VISIBILITY, 'visibility'], [INCREMENTAL_EXPOSURE, 'exposure'], [MODELED_VISITS, 'visits'],
  [MODELED_CUSTOMERS, 'customers'], [COMMERCIAL_VALUE, 'revenue'], [SEARCH_VALUE, 'search'],
]
const headCell = 'px-3 py-2 text-xs font-semibold text-text-muted'
const bodyCell = 'px-3 py-2 text-sm tabular-nums'

export function StepResults({ draft, model }: { draft: Draft; model: ToolModel }) {
  // Keyed on the draft revision it started from, held while a newer row is fetched (ruling R26, step-assumptions.tsx).
  const { key, ...freshness } = useFreshDraft(draft)
  return <ResultsBody key={key} draft={draft} model={model} {...freshness} />
}

function ResultsBody({ draft, model, held, onBehind, heldLine }: { draft: Draft; model: ToolModel } & Freshness) {
  const { rates } = model.config
  const router = useRouter()
  const ids = useId()
  // Item A: the draft's inputs as typed. A draft with a blank lift opens with the fields, asking for it (step 3's rule).
  const [inputs, setInputs] = useState<DraftInputs>(draft.inputs)
  const current = useMemo(() => valuesOf(inputs), [inputs])
  // The newest valid values, kept while a field is invalid (bug 3). Set where an edit lands, never during render.
  const [lastValid, setLastValid] = useState<Values | null>(current)
  const [editing, setEditing] = useState(current === null)
  const [save, setSave] = useState<DraftSaveState>({ saving: false, unsaved: false, revision: draft.revision, error: null, stopped: false, deleted: false })
  // One queue for the life of the step, as step 3's (step-assumptions.tsx): every write goes through writeDraft (R24), and
  // a write that finds the draft moved on by another write in this tab sends nothing (R26).
  const [queue] = useState(() => new DraftSaveQueue<DraftInputs>(async (value, revision): Promise<SendResult> => {
    const result = await writeDraft(draft.id, revision, async (latest) => {
      if (latest <= revision) return updateDraftAction({ draftId: draft.id, revision: latest, inputs: value })
      onBehind(latest)
      return BEHIND
    })
    return sendResultOf(result)
  }, draft.revision, setSave, ACTION_FAILED))
  const [saveError, setSaveError] = useState('')
  const [busy, setBusy] = useState(false)
  // Set before the first await and cleared only when the save fails, so a second click never saves twice (step 3's guard).
  const busyRef = useRef(false)
  // One request id per reviewed result, so a retry after a lost answer reuses it (the old preview's rule, 1ed7ce0a:components/aeo-opportunity-model/preview.tsx:265).
  const request = useRef<{ fingerprint: string; id: string } | null>(null)

  // Leaving the step sends what is still waiting at once rather than dropping it (step 3).
  useEffect(() => () => { void queue.flush() }, [queue])
  // The header's Back sends what is waiting and waits for it, and a held body sends nothing (R26, step 3).
  useEffect(() => registerDraftFlush(draft.id, () => queue.flush()), [draft.id, queue])
  useEffect(() => {
    if (held) queue.stop()
  }, [held, queue])

  const stopped = save.stopped
  function change(next: DraftInputs) {
    if (stopped || held || busyRef.current) return
    setInputs(next)
    queue.edit(next)
    const valid = valuesOf(next)
    if (valid) setLastValid(valid)
  }

  // A sample draft computes on the sample with no vendor call (spec 11). A pitch draft needs its own evidence.
  const evidence = draft.source.kind === 'pitch' ? draft.evidence : null
  // When the page opened, for the old-source notes: fixed so a render never flips a note mid-call.
  const [openedAt] = useState(() => Date.now())
  // Issue map finding 5: evidence loaded more than a day before the page opened is old, and an unreadable load time counts
  // as old. The same rule as Evidence's line (step-evidence.tsx, dayOld) and Save's refusal (saveOpportunityVersionAction),
  // said here so Tina learns it before Save refuses. A sample has no evidence, so it never shows.
  const loadedAt = evidence ? Date.parse(evidence.loadedAt) : null
  const dayOld = loadedAt !== null && (!Number.isFinite(loadedAt) || openedAt - loadedAt > EVIDENCE_MAX_AGE_MS)
  const source = useMemo<ReportSource | null>(
    () => (draft.source.kind === 'sample' ? SAMPLE_SOURCE : evidence ? liveReportSource(evidence) : null),
    [draft.source.kind, evidence],
  )
  const prospect = useMemo<Prospect>(() => {
    const parsed = prospectSchema.safeParse(draft.prospect)
    return parsed.success ? parsed.data : draft.prospect
  }, [draft.prospect])
  const shown = current ?? lastValid
  const scenario = inputs.scenario
  // Audit finding 4: LTV and CPC are required. Results has no dollar fields, so a blank one (a draft typed before the
  // rule, reached by ?step=results) can only be fixed on Assumptions. While one is blank the gate does not run, so its
  // log (the signal for a real contract break) stays quiet (finding 4 review).
  const blank = blankDollars(inputs)
  const anyBlank = blank.ltv || blank.cpc

  const result = useMemo(() => {
    if (!source || !shown || anyBlank) return null
    const assumptions: Assumptions = { scenario, ...shown }
    const panel = panelEntries(source, shown, rates)
    const gate = resultGateInput({ prospect, evidence: evidence ?? 'sample', inputs: assumptions, rates, panel, caveat: RESULTS_CAVEAT })
    const errors = [...new Set(runGate(gate).filter((v) => v.severity === 'error').map((v) => v.code))]
    if (errors.length) return { errors, gate, view: null }
    return { errors, gate, view: { panel, report: buildReport(source, shown, rates), demand: allocateDemand(source.groups, rates) } }
  }, [source, shown, scenario, rates, prospect, evidence, anyBlank])

  const codes = result?.errors.join(',') ?? ''
  // Codes only, never a value (spec 10).
  useEffect(() => {
    if (codes) console.error(`[aeo-opportunity-model] result gate failed codes=${codes}`)
  }, [codes])

  const suggested = result ? result.gate.suggestedLabel : evidence ? showsSuggestedLabel(evidence.rows) : false
  const canSave = Boolean(result?.view) && current !== null && !stopped && !busy && !held

  async function saveVersion() {
    if (busyRef.current || !canSave || !source || !current) return
    const checked = prospectSchema.safeParse(draft.prospect)
    if (!checked.success) {
      setSaveError(PROSPECT_INVALID)
      return
    }
    busyRef.current = true
    // R28: marked before the first await, so a Back clicked during the flush or the fingerprint waits for this save.
    const leave = markDraftLeaving(draft.id)
    setBusy(true)
    setSaveError('')
    let moved = false
    try {
      const flushed = await queue.flush()
      // A conflict stopped the queue: someone else changed this draft, and saving would delete it (spec 9).
      if (flushed.stopped) return
      const assumptions: Assumptions = { scenario, ...current }
      const live = evidence && draft.token ? { evidence, token: draft.token } : null
      // The server rebuilds this presentation from the same evidence and rates and compares the hash (save action).
      const presentation = makePresentation(checked.data, assumptions, buildReport(source, assumptions, rates),
        live ? savedSource(live.evidence, rates) : undefined, { id: model.id, rates })
      const reviewed = await presentationFingerprint(presentation)
      if (request.current?.fingerprint !== reviewed) request.current = { fingerprint: reviewed, id: crypto.randomUUID() }
      const requestId = request.current.id
      // A new version of a saved opportunity names it by its run id: a run's id is its first version's id (store.ts saveVersion).
      const answer = await writeDraft(draft.id, flushed.revision, async (latest) => {
        // Another write in this tab moved the draft on (R26): this result may be older than it, so nothing is saved.
        if (latest > flushed.revision) {
          onBehind(latest)
          return BEHIND
        }
        return saveOpportunityVersionAction({
          requestId, ...(draft.runId ? { previousVersionId: draft.runId } : {}), prospect: checked.data, inputs: assumptions, reviewed,
          modelId: model.id, draftId: draft.id, draftRevision: latest, ...(live ?? {}),
        })
      })
      if (!answer.ok && answer.error === BEHIND.error) return
      // Round A (C1): the draft is gone. Saving stops and the stopped line says so, once.
      if (!answer.ok && answer.error === DRAFT_DELETED) {
        queue.stop(true)
        return
      }
      if (answer.ok) {
        moved = true
        router.push(`${OPPORTUNITY_PATH}/saved/${answer.id}`)
        return
      }
      setSaveError(answer.error)
    } catch {
      setSaveError(SAVE_FAILED)
    } finally {
      // R28: only a save that moved the user keeps the mark. A refused, failed or thrown save clears it, so Back works.
      leave(moved)
      // After a success the step stays busy while the saved page loads, so nothing writes twice.
      if (!moved) {
        busyRef.current = false
        setBusy(false)
      }
    }
  }

  const evidenceHref = draftHref(draft.id, 'evidence')
  // Issue map finding 12: the suggested label's Check matches asks Evidence to open its matches table (`matches=1`, read by
  // the draft page), so it lands on the table rather than on a second Check matches button.
  const matchesHref = `${evidenceHref}&matches=1`
  const view = result?.view ?? null
  const raw = result ? result.gate.results[scenario] : null
  const selected = view?.report.results?.[scenario]
  const lifts = { Low: parseLift(inputs.lifts.Low), Base: parseLift(inputs.lifts.Base), High: parseLift(inputs.lifts.High) }
  const invalidOrder = SCENARIOS.every((s) => lifts[s] !== null) && !liftsSchema.safeParse(lifts).success
  const moneyInvalid = parseMoney(inputs.lifetimeRevenue) === undefined || parseMoney(inputs.costPerClick) === undefined
  // While held for a newer row the stopped queue is not a conflict (R26). A deleted draft says so (Round A, C1).
  const conflict = stopped && !held ? stoppedLine(save) : ''

  return (
    <div className="min-w-0 space-y-4">
      {!source ? (
        // A pitch draft with no evidence (reachable only by typing ?step=results): no numbers and no Save.
        <section className={cardCls}>
          <Link href={evidenceHref} className={primaryBtnCls}>{GET_EVIDENCE}</Link>
        </section>
      ) : anyBlank ? (
        // Audit finding 4, the same shape as the no-evidence card above: no numbers and no Save, one way on.
        <section className={`${cardCls} space-y-3`}>
          {blank.ltv && <p role="alert" className="text-sm text-[#FF6B6B]">{LTV_REQUIRED}</p>}
          {blank.cpc && <p role="alert" className="text-sm text-[#FF6B6B]">{CPC_REQUIRED}</p>}
          <Link href={draftHref(draft.id, 'assumptions')} className={primaryBtnCls}>{STEP_LABELS.assumptions}</Link>
        </section>
      ) : (
        <>
          {draft.source.kind === 'sample' ? (
            <p className="text-sm font-semibold text-white">{SAMPLE_DATA}</p>
          ) : suggested && (
            <SuggestedLabel><Link href={matchesHref} className="underline">{CHECK_MATCHES}</Link></SuggestedLabel>
          )}
          {/* Beside the other warnings, above the numbers. A warning only: the numbers stay and nothing is blocked. */}
          {dayOld && (
            <p role="status" className="text-sm text-[#FFFC60]">
              <span>{DAY_OLD}</span> <Link href={evidenceHref} className="font-semibold text-white underline">{GET_EVIDENCE}</Link>
            </p>
          )}
          {evidence && <StaleNotes evidence={evidence} now={openedAt} />}

          {result && result.errors.length > 0 && (
            <p role="alert" className="rounded-md border border-[#FF6B6B]/30 px-3 py-2 text-sm text-[#FF6B6B]">{gateMissing(result.errors.join(', '))}</p>
          )}

          {view && (
            <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-3">
              {KPI_LABELS.map((label, index) => {
                const { report, demand } = view
                const value = index === 1 && demand.monthlyDemand === null ? NOT_AVAILABLE : report.summary[index].value
                // Audit finding 3: the same text as the saved summary's coverage detail (presentation.ts buildReport).
                const missing = demand.totalPrompts - demand.positivePrompts - demand.zeroPrompts
                const detail = [kpiQuestions(source.observed.promptCount, demand.totalPrompts), KPI_DEMAND_DETAIL, coverageDetail(demand.positivePrompts, demand.totalPrompts, missing, demand.zeroPrompts)][index]
                return (
                  <div key={label} className={cn(cardCls, 'relative min-w-0 overflow-hidden')}>
                    <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px]" style={{ backgroundImage: ACCENT }} />
                    <p className="text-xs text-text-muted">{label}</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-white">{value}</p>
                    <p className="mt-1 text-xs text-text-muted">{detail}</p>
                  </div>
                )
              })}
            </section>
          )}

          {(view || !shown) && (
            <section className={cn(cardCls, 'min-w-0 space-y-4')} aria-labelledby={`${ids}-projection`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 id={`${ids}-projection`} className="text-lg font-bold text-white">{PROJECTION_TITLE}</h2>
                  <p className="text-xs text-text-muted">
                    {shown && (
                      <span>{liftSummary(percent.format(source.observed.meanVisibility), numberInput(shown.lifts.Low), numberInput(shown.lifts.Base), numberInput(shown.lifts.High))}</span>
                    )}{' '}
                    <button type="button" aria-expanded={editing} className="font-semibold text-white underline" onClick={() => setEditing((open) => !open)}>{EDIT}</button>
                  </p>
                </div>
                <fieldset disabled={stopped || busy || held} className="inline-flex flex-wrap gap-1 rounded-full bg-bg-base p-1">
                  <legend className="sr-only">{SCENARIO_LEGEND}</legend>
                  {SCENARIOS.map((item) => (
                    <label key={item} className="cursor-pointer">
                      <input className="peer sr-only" type="radio" name={`${ids}-scenario`} value={item} checked={scenario === item}
                        onChange={() => change({ ...inputs, scenario: item as Scenario })} />
                      <span className="block rounded-full px-3 py-1 text-xs font-semibold text-text-muted hover:text-white peer-checked:bg-bg-surface peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-white">{item}</span>
                    </label>
                  ))}
                </fieldset>
              </div>

              {editing && (
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-2">
                    {SCENARIOS.map((item) => (
                      <Field key={item} id={`${ids}-${item}`} label={item} value={inputs.lifts[item]} unit={LIFT_UNIT}
                        readOnly={stopped || busy || held} maxLength={TYPED_MAX} error={liftError(inputs.lifts[item], item)}
                        onChange={(value) => change({ ...inputs, lifts: { ...inputs.lifts, [item]: value } })} />
                    ))}
                  </div>
                  {invalidOrder && <p role="alert" className="text-sm text-[#FF6B6B]">{LIFT_ORDER}</p>}
                  {moneyInvalid && <p role="alert" className="text-sm text-[#FF6B6B]">{MONEY_INVALID}</p>}
                </div>
              )}

              {view && selected && raw && (
                <>
                  <dl aria-live="polite" className="grid gap-4 sm:grid-cols-3">
                    <div className="min-w-0"><dt className="text-xs text-text-muted">{FINAL_VISIBILITY}</dt><dd className="text-2xl font-bold tabular-nums text-white">{or(raw.finalVisibility, selected.values.visibility)}</dd></div>
                    <div className="min-w-0"><dt className="text-xs text-text-muted">{INCREMENTAL_EXPOSURE}</dt><dd className="text-2xl font-bold tabular-nums text-white">{or(raw.exposure, selected.values.exposure)}</dd></div>
                    <div className="min-w-0"><dt className="text-xs text-text-muted">{selected.headline.label}</dt><dd className="text-2xl font-bold tabular-nums text-white">{or(raw.commercialValue ?? raw.equivalentSearchValue ?? raw.visits, roundShown(selected.headline.value))}</dd>{selected.headline.detail && <dd className="mt-1 text-xs text-text-muted">{selected.headline.detail}</dd>}</div>
                  </dl>
                  <figure className="min-w-0" aria-label={`${scenario} visibility by month`}>
                    <LineChart data={selected.points} xKey="month" yKeys={[{ key: 'visibility', label: 'Visibility (%)', color: CHART_COLORS.primary }]} height={224} frameless animate={false} />
                  </figure>
                  <p className="text-xs text-white/70">{resultsCaveat(prospect.market)}</p>
                  <p className="text-xs text-white/70">{EVIDENCE_NOTE}</p>
                  {selected.capped && <p className="text-sm text-[#FFFC60]">{cappedLine(scenario)}</p>}
                  {current === null && <p role="status" className="text-sm text-[#FFFC60]">{SHOWING_LAST_VALID}</p>}
                </>
              )}
            </section>
          )}

          {view && (
            <section className={cn(cardCls, 'min-w-0 p-0')} aria-labelledby={`${ids}-compare`}>
              <h2 id={`${ids}-compare`} className="px-5 pb-2 pt-4 text-lg font-bold text-white">{COMPARE_TITLE}</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-y border-white/[0.06]">
                      <th scope="col" className={headCell}>{monthsLabel(view.report.months)}</th>
                      {SCENARIOS.map((item) => (
                        <th key={item} scope="col" className={cn(headCell, 'text-right', item === scenario && 'text-[#60FDFF]')}>
                          {item === scenario ? `${item} ${SELECTED_MARK}` : item}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {COMPARE_ROWS.map(([label, key]) => (
                      <tr key={key} className="border-b border-white/[0.06] last:border-0">
                        <th scope="row" className={cn(bodyCell, 'font-normal text-white/80')}>{label}</th>
                        {SCENARIOS.map((item) => (
                          <td key={item} className={cn(bodyCell, 'text-right text-white', item === scenario && 'font-bold')}>
                            {/* Dollars and counts whole (clarity round 2), customers one decimal (Paul review fix 5). */}
                            {tableFigure(key, view.report.results?.[item].values[key] ?? '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* Item B3: the caveat sits with every result it covers (brief p.4, Caveat-forward). */}
              <p className="px-5 py-3 text-xs text-white/70">{resultsCaveat(prospect.market)}</p>
            </section>
          )}

          {view && result && (
            <TopicsTable months={view.report.months} market={prospect.market} rows={result.gate.topics.map((row, index) => {
              // The display strings of the same rows, in the same order (both from reportTopics, presentation.ts).
              const shownRow = view.report.evidence.topics?.[index]
              return {
                topic: row.topic, promptCount: row.promptCount,
                visibility: or(row.visibility, shownRow?.visibility ?? ''), demand: or(row.demand, shownRow?.demand ?? ''),
                exposure: or(row.exposure, shownRow?.exposure ?? ''), value: or(row.value, shownRow?.value ?? ''),
              }
            })} />
          )}

          {view && <SourcesPanel entries={view.panel} methodology={view.report.evidence.methodology} />}

          <div className="space-y-2">
            <button type="button" className={primaryBtnCls} disabled={!canSave} onClick={() => void saveVersion()}>{SAVE_VERSION}</button>
            {conflict && <p role="alert" className="text-sm text-[#FF6B6B]">{conflict}</p>}
            {held && heldLine && <p role="status" className="text-sm text-[#FFFC60]">{heldLine}</p>}
            {!conflict && !held && save.error && <p role="alert" className="text-sm text-[#FF6B6B]">{save.error}</p>}
            {saveError && (
              <p role="alert" className="text-sm text-[#FF6B6B]">
                <span>{saveError}</span>
                {(saveError === TERMS_CHANGED || saveError === DAY_OLD) && (
                  <> <Link href={evidenceHref} className="font-semibold text-white underline">{GET_EVIDENCE}</Link></>
                )}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  )
}
