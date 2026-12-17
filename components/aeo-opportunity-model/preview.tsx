'use client'
// The saved presentation (spec 5.5 saved view). The old long working page that lived here (OpportunityModelPreview) was
// retired in Task 16: a draft now walks the four steps (flow.tsx), and Results is step-results.tsx.
import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { markOpportunityPresentedAction } from '@/app/actions/aeo-opportunity-model'
import { ChevronDown } from 'lucide-react'
import { LineChart } from '@/components/charts/line-chart'
import { Button } from '@/components/ui/button'
import { CHART_COLORS } from '@/lib/constants'
import { cn } from '@/lib/utils'
import type { MarketCode } from '@/lib/aeo-opportunity-model/markets'
import { SCENARIOS, type Scenario } from '@/lib/aeo-opportunity-model/model'
import {
  OPPORTUNITY_PATH, roundShown, savedOnSuggested, showDollars, showEntered, tableFigure, type DisplayEvidence, type DisplayProjection, type Presentation,
  type StatValue,
} from '@/lib/aeo-opportunity-model/presentation'
import { numberInput } from '@/lib/aeo-opportunity-model/inputs'
import type { PanelEntry } from '@/lib/aeo-opportunity-model/contract'
import { ALL_OPPORTUNITIES } from './flow'
import {
  cappedLine, COMMERCIAL_VALUE, COMPARE_TITLE, COST_PER_CLICK, FINAL_VISIBILITY, INCREMENTAL_EXPOSURE, KPI_LABELS, LIFETIME_REVENUE, liftLabel,
  DEMAND_MAPPINGS, MODELED_CUSTOMERS, MODELED_VISITS, monthsLabel, NOT_ENTERED, PROJECTION_TITLE, pdfValueLine, resultsCaveat, EVIDENCE_NOTE, SEARCH_VALUE, shownHeadline,
} from './messages'
import { PdfOrReview, type Review } from './pdf-review'
import { panelEntries, SourcesPanel } from './sources-panel'
import { StaleNotes } from './stale-notes'
import { SuggestedLabel } from './suggested-label'
import { savedTopicRows, TopicsTable } from './topics-table'

const box = 'min-w-0 rounded-xl border border-white/10 bg-bg-surface'
const headCell = 'px-4 py-2.5 text-xs font-bold text-white/65'
const bodyCell = 'px-4 py-3 text-sm tabular-nums'

/** A blank amount on an older version reads Not entered, the rule sources-panel.tsx:28 uses (brief p.5). */
const enteredDollars = (value: number | null) => (value === null ? NOT_ENTERED : showDollars(value))

function Stat({ label, value, detail }: StatValue) {
  return (
    <div className="min-w-0">
      <dt className="text-sm font-semibold text-white/70">{label}</dt>
      <dd className="mt-1 wrap-break-word text-2xl font-extrabold tabular-nums text-white">{value}</dd>
      {detail && <dd className="mt-1 text-xs leading-relaxed text-white/65">{detail}</dd>}
    </div>
  )
}

function Details({ title, summary, children }: { title: string; summary: string; children: ReactNode }) {
  return (
    <details className={cn(box, 'group')}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl px-5 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block font-bold text-white">{title}</span>
          <span className="mt-0.5 block text-xs text-white/65">{summary}</span>
        </span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-white/70 group-open:rotate-180" />
      </summary>
      <div className="border-t border-white/10">{children}</div>
    </details>
  )
}

const compareMetrics = {
  visibility: FINAL_VISIBILITY, exposure: INCREMENTAL_EXPOSURE, visits: MODELED_VISITS,
  customers: MODELED_CUSTOMERS, revenue: COMMERCIAL_VALUE, search: SEARCH_VALUE,
} satisfies Record<keyof DisplayProjection['values'], string>

export function Comparison({ results, selected, months, market }: { results: Record<Scenario, DisplayProjection> | null; selected: Scenario; months: number; market: MarketCode }) {
  return (
    <section className={box} aria-labelledby="comparison-heading">
      <h2 id="comparison-heading" className="px-5 pb-3 pt-4 text-lg font-extrabold text-white">{COMPARE_TITLE}</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[26rem] text-left">
          <thead>
            <tr className="border-y border-white/10 bg-bg-subtle/70">
              <th scope="col" className={headCell}>{monthsLabel(months)}</th>
              {SCENARIOS.map((scenario) => <th key={scenario} scope="col" className={cn(headCell, 'text-right', scenario === selected && 'text-brand-cyan')}>{scenario}</th>)}
            </tr>
          </thead>
          <tbody>
            {(Object.keys(compareMetrics) as (keyof typeof compareMetrics)[]).map((key) => (
              <tr key={key} className="border-b border-white/10 last:border-0">
                <th scope="row" className={cn(bodyCell, 'font-semibold text-white/80')}>{compareMetrics[key]}</th>
                {SCENARIOS.map((scenario) => (
                  <td key={scenario} className={cn(bodyCell, 'text-right text-white', scenario === selected && 'bg-brand-cyan/5 font-bold')}>
                    {/* Dollars and counts whole (clarity round 2), customers one decimal (Paul review fix 5). */}
                    {tableFigure(key, results?.[scenario].values[key] ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Item B3: the caveat sits with every result it covers (brief p.4, Caveat-forward). */}
      <p className="px-5 py-3 text-xs text-white/70">{resultsCaveat(market)}</p>
    </section>
  )
}

/**
 * `suggested`: the version was saved on matches not yet checked (R33). Shown with the topics table only.
 * `panel`: the assumptions and sources panel, or null for a version that stores no panel data (audit finding 2).
 * `months`: the version's forecast length. `market`: the prospect's country, for the topics caveat.
 */
function Evidence({ evidence, suggested, panel, months, market }: {
  evidence: DisplayEvidence; suggested: boolean; panel: PanelEntry[] | null; months: number; market: MarketCode
}) {
  return (
    <div className="grid gap-4">
      <Details title={DEMAND_MAPPINGS} summary={`${evidence.promptCount} prompts · ${evidence.rows.length} demand groups`}>
        <dl className="grid gap-4 px-5 py-4 text-sm sm:grid-cols-3">
          {evidence.sourcePeriods.map((source) => (
            <div key={source.label}><dt className="font-bold text-white">{source.label}</dt><dd className="mt-1 text-white/70">{source.date}<br />{source.scope}</dd></div>
          ))}
        </dl>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-left">
            <thead><tr className="border-y border-white/10 bg-bg-subtle/70">
              <th scope="col" className={headCell}>Demand group</th>
              <th scope="col" className={cn(headCell, 'text-right')}>Prompts</th>
              <th scope="col" className={headCell}>Profound head term</th>
              <th scope="col" className={headCell}>Ahrefs keyword</th>
              <th scope="col" className={cn(headCell, 'text-right')}>Monthly AI demand</th>
            </tr></thead>
            <tbody>
              {evidence.rows.map((row) => (
                <tr key={row.label} className="border-b border-white/10 last:border-0">
                  <th scope="row" className={cn(bodyCell, 'font-semibold text-white')}>{row.label}</th>
                  <td className={cn(bodyCell, 'text-right text-white')}>{row.promptCount}</td>
                  <td className={cn(bodyCell, 'text-white/75')}>{row.profoundTerm}<span className="block text-xs">{row.profoundVolume}</span></td>
                  <td className={cn(bodyCell, 'text-white/75')}>{row.ahrefsTerm}<span className="block text-xs">{row.ahrefsVolume}</span></td>
                  <td className={cn(bodyCell, 'text-right font-bold text-white')}>
                    {row.monthlyDemand}
                    <span className="block text-xs font-normal text-white/70">{row.source}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Details>

      {/* Round A item 2: a version saved with topics shows Results' topics table in place of its priorities. A version
          saved before topics existed has none and shows its priorities as it always did (spec 5.5). */}
      {evidence.topics ? (
        <>
          {suggested && <SuggestedLabel />}
          <TopicsTable rows={savedTopicRows(evidence.topics)} months={months} market={market} />
        </>
      ) : (
        <Details title="Base topic priorities" summary="Directional ranking using the Base lift">
          <p className="px-5 pt-4 text-sm text-white/70">Starting demand × Base lift × average ramp across months 1–12.</p>
          <ol className="grid gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-3">
            {evidence.priorities.map(({ label, promptCount, score }) => (
              <li key={label} className="flex min-w-0 items-start justify-between gap-3 rounded-lg border border-white/10 bg-bg-subtle px-3 py-2.5">
                <div><span className="block text-sm font-bold text-white">{label}</span><span className="text-xs text-white/65">{promptCount} {promptCount === 1 ? 'prompt' : 'prompts'}</span></div>
                <span className="shrink-0 text-sm font-bold tabular-nums text-white">{score}</span>
              </li>
            ))}
          </ol>
        </Details>
      )}

      {/* Audit finding 2: the panel carries the methodology as "How it's calculated", so it never shows twice. A version
          without panel data keeps the Methodology details, the same pattern as the topics fallback above. */}
      {panel ? <SourcesPanel entries={panel} methodology={evidence.methodology} /> : (
        <Details title="Methodology" summary="Source scope, fixed rates, and model formulas">
          <div className="grid gap-4 px-5 py-4 text-sm leading-relaxed text-white/75 md:grid-cols-2">
            {evidence.methodology.map((note) => <p key={note}>{note}</p>)}
          </div>
        </Details>
      )}
    </div>
  )
}

/**
 * Item B1: the three cards carry Results' names (KPI_LABELS). Every version stores these three figures in this order
 * (presentationSchema's summary, length 3, since 2101eb88), and older ones store older labels, so the name comes from
 * the place, never from what was stored.
 */
export function Summary({ stats }: { stats: StatValue[] }) {
  return <dl className={cn(box, 'grid gap-4 p-5 sm:grid-cols-3')}>{stats.map((stat, index) => <Stat key={index} {...stat} label={KPI_LABELS[index] ?? stat.label} />)}</dl>
}

/**
 * `chartHeight`: the PDF's chart is shorter, so it fits under the headline figures on the first page. `everyYTick`: the
 * PDF's too, since a chart that short loses y labels otherwise. `ltv`: the PDF's too,
 * the version's own LTV, printed in the line under the value.
 */
export function Projection({ selected, scenario, months, market, chartHeight = 224, everyYTick, ltv }: {
  selected: DisplayProjection | undefined; scenario: Scenario; months: number; market: MarketCode; chartHeight?: number; everyYTick?: boolean; ltv?: number | null
}) {
  const headline = selected && shownHeadline(selected.headline)
  const detail = headline?.label === COMMERCIAL_VALUE && ltv != null ? pdfValueLine(showEntered(ltv)) : headline?.detail
  return (
    <section className={cn(box, 'space-y-4 p-5')} aria-labelledby="results-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="results-heading" className="text-lg font-extrabold">{PROJECTION_TITLE}</h2>
          <p className="mt-0.5 text-xs text-white/70">{months}-month ramp from observed visibility.</p>
        </div>
      </div>
      {selected && headline ? (
        <div>
          <dl aria-live="polite" className="grid gap-4 border-b border-white/10 pb-4 sm:grid-cols-3">
            <Stat label={FINAL_VISIBILITY} value={selected.values.visibility} detail={`${scenario} scenario`} />
            <Stat label={INCREMENTAL_EXPOSURE} value={selected.values.exposure} />
            <Stat label={headline.label} value={roundShown(selected.headline.value)} detail={detail} />
          </dl>
          <p className="mt-3 text-xs text-white/70">{resultsCaveat(market)}</p>
          <p className="mt-1 text-xs text-white/70">{EVIDENCE_NOTE}</p>
          {selected.capped && <p className="mt-3 text-sm text-brand-yellow">{cappedLine(scenario)}</p>}
          <figure className="mt-3 min-w-0" aria-label={`${scenario} visibility by month`}>
            <LineChart data={selected.points} xKey="month" yKeys={[{ key: 'visibility', label: 'Visibility (%)', color: CHART_COLORS.primary }]} height={chartHeight} everyYTick={everyYTick} frameless />
          </figure>
        </div>
      ) : (
        <p role="status" className="rounded-lg border border-white/10 bg-bg-subtle px-4 py-5 text-sm text-white/75">Enter valid Low, Base, and High lifts to see the projection.</p>
      )}
    </section>
  )
}

/**
 * Audit finding 2: the panel Results showed, from what the version stores. A live version keeps the source periods
 * (report.evidence.sourcePeriods, from buildReport), the observed counts (savedSource, presentation.ts) and the rates it
 * was built on (modelRates), and panelEntries reads nothing else. A sample, or a version saved without its rates, has no
 * panel: nothing is filled in by guess.
 */
const savedPanel = (presentation: Presentation) => presentation.version === 2 && presentation.modelRates
  ? panelEntries({ sourcePeriods: presentation.report.evidence.sourcePeriods, observed: presentation.source.observed }, presentation.inputs, presentation.modelRates.rates)
  : null

function SavedAssumptions({ inputs }: { inputs: Presentation['inputs'] }) {
  return (
    <section className={cn(box, 'p-5')} aria-labelledby="saved-assumptions">
      <h2 id="saved-assumptions" className="pb-3 text-lg font-extrabold">Saved assumptions</h2>
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {SCENARIOS.map((item) => <Stat key={item} label={liftLabel(item)} value={`${numberInput(inputs.lifts[item])} pp`} />)}
        <Stat label={LIFETIME_REVENUE} value={enteredDollars(inputs.lifetimeRevenue)} />
        <Stat label={COST_PER_CLICK} value={enteredDollars(inputs.costPerClick)} />
      </dl>
    </section>
  )
}

export function SavedOpportunityPresentation({ id, presentation, isPresented, review }: {
  id: string; presentation: Presentation; isPresented: boolean; review: Review | null
}) {
  const [presented, setPresented] = useState(isPresented)
  const [marking, setMarking] = useState(false)
  const [error, setError] = useState('')
  const { prospect, inputs, report } = presentation
  const suggested = savedOnSuggested(presentation)
  const panel = savedPanel(presentation)

  async function markPresented() {
    setMarking(true)
    setError('')
    try {
      const result = await markOpportunityPresentedAction(id)
      if (result.ok) setPresented(true)
      else setError(result.error)
    } catch {
      setError('Could not record the presentation. Try again.')
    } finally {
      setMarking(false)
    }
  }

  return (
    <div className="min-w-0 space-y-5 text-white">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Staging issue A: the hub's All tab, since a run with any version presented is on the Presented tab only
              (store.ts, listOpportunities), so the Saved tab hid it. /saved still redirects there for old bookmarks. */}
          <Link className="text-sm font-bold text-brand-cyan hover:underline" href={OPPORTUNITY_PATH}>{ALL_OPPORTUNITIES}</Link>
          <div className="flex flex-wrap items-center gap-3">
            <Link className="text-sm font-bold text-brand-cyan hover:underline" href={`${OPPORTUNITY_PATH}?from=${id}`} prefetch={false}>Make a new version</Link>
            <PdfOrReview id={id} presentation={presentation} stored={review} />
            {presented ? <p role="status" className="text-sm font-bold text-brand-cyan">Presented</p> : (
              <Button onClick={markPresented} disabled={marking}>{marking ? 'Recording…' : 'Mark presented'}</Button>
            )}
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{prospect.project}</h1>
        <p className="text-sm text-white/75">{prospect.brand} · {prospect.domain} · {report.market} · {report.months}-month model</p>
        <p className="text-sm font-semibold text-brand-cyan">Saved screenshare version · {report.label}</p>
      </header>
      {/* Staging issue B: Results' old-source warnings, measured from when the evidence was loaded, never today. A version
          is a snapshot, so it reads the same each time it is opened, and the server and the browser render the same
          text. A sample stores no source and shows none, as on Results. */}
      {presentation.version === 2 && <StaleNotes evidence={presentation.source} now={Date.parse(presentation.source.loadedAt)} />}
      <Summary stats={report.summary} />
      <Projection selected={report.results[inputs.scenario]} scenario={inputs.scenario} months={report.months} market={prospect.market} />
      <Comparison results={report.results} selected={inputs.scenario} months={report.months} market={prospect.market} />
      <SavedAssumptions inputs={inputs} />
      <Evidence evidence={report.evidence} suggested={suggested} panel={panel} months={report.months} market={prospect.market} />
    </div>
  )
}
