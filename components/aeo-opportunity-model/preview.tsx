'use client'

import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { LineChart } from '@/components/charts/line-chart'
import { Button } from '@/components/ui/button'
import { CHART_COLORS } from '@/lib/constants'
import { cn } from '@/lib/utils'
import {
  allocateDemand, baseTopicPriority, DEFAULT_LIFTS, MODEL_MONTHS, MODEL_RATES, projectScenario, SCENARIOS, type Scenario,
} from '@/lib/aeo-opportunity-model/model'
import { parseLift, parseMoney } from '@/lib/aeo-opportunity-model/inputs'
import type { PreviewExample } from '@/lib/aeo-opportunity-model/preview-example'

const box = 'min-w-0 rounded-xl border border-white/10 bg-bg-surface'
const headCell = 'px-4 py-2.5 text-xs font-bold text-white/65'
const bodyCell = 'px-4 py-3 text-sm tabular-nums'
const count = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 })
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

type Result = ReturnType<typeof projectScenario>

function display(value: number | null, formatter: Intl.NumberFormat) {
  return value === null ? '—' : formatter.format(value)
}

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm font-semibold text-white/70">{label}</dt>
      <dd className="mt-1 wrap-break-word text-2xl font-extrabold tabular-nums text-white">{value}</dd>
      {detail && <dd className="mt-1 text-xs leading-relaxed text-white/65">{detail}</dd>}
    </div>
  )
}

function NumberField({ id, label, value, onChange, unit, error }: {
  id: string; label: string; value: string; onChange: (value: string) => void; unit: string; error?: string
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-white/85">{label}</label>
      <div className={cn('flex items-center rounded-lg border bg-bg-subtle focus-within:ring-1',
        error ? 'border-red-400 focus-within:ring-red-400' : 'border-white/15 focus-within:border-brand-cyan focus-within:ring-brand-cyan')}>
        <input id={id} inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : `${id}-unit`}
          placeholder="—" className="w-full min-w-0 bg-transparent px-3 py-2 text-sm text-white outline-none" />
        <span id={`${id}-unit`} className="shrink-0 pr-3 text-xs text-white/60">{unit}</span>
      </div>
      {error && <p id={`${id}-error`} className="mt-1 text-xs text-red-300">{error}</p>}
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

const compareMetrics: { label: string; key: 'finalVisibility' | 'exposure' | 'visits' | 'customers' | 'commercialValue' | 'equivalentSearchValue'; format: Intl.NumberFormat }[] = [
  { label: 'Final visibility', key: 'finalVisibility', format: percent },
  { label: 'Incremental AI exposure', key: 'exposure', format: count },
  { label: 'Modeled visits', key: 'visits', format: decimal },
  { label: 'Modeled customers', key: 'customers', format: decimal },
  { label: 'Modeled commercial value', key: 'commercialValue', format: money },
  { label: 'Equivalent search value', key: 'equivalentSearchValue', format: money },
]

function Comparison({ results, selected }: { results: Record<Scenario, Result> | null; selected: Scenario }) {
  return (
    <section className={box} aria-labelledby="comparison-heading">
      <h2 id="comparison-heading" className="px-5 pb-3 pt-4 text-lg font-extrabold text-white">Scenario comparison</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[26rem] text-left">
          <thead>
            <tr className="border-y border-white/10 bg-bg-subtle/70">
              <th scope="col" className={headCell}>12-month result</th>
              {SCENARIOS.map((scenario) => <th key={scenario} scope="col" className={cn(headCell, 'text-right', scenario === selected && 'text-brand-cyan')}>{scenario}</th>)}
            </tr>
          </thead>
          <tbody>
            {compareMetrics.map(({ label, key, format }) => (
              <tr key={key} className="border-b border-white/10 last:border-0">
                <th scope="row" className={cn(bodyCell, 'font-semibold text-white/80')}>{label}</th>
                {SCENARIOS.map((scenario) => (
                  <td key={scenario} className={cn(bodyCell, 'text-right text-white', scenario === selected && 'bg-brand-cyan/5 font-bold')}>
                    {display(results?.[scenario][key] ?? null, format)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Evidence({ example, demand, baseLift }: {
  example: PreviewExample; demand: ReturnType<typeof allocateDemand>; baseLift: number | null
}) {
  const priorities = demand.rows.map((row) => ({
    label: row.label,
    count: row.promptCount,
    score: baseLift === null ? null : baseTopicPriority(row.monthlyDemand, baseLift),
  })).sort((a, b) => (b.score ?? -1) - (a.score ?? -1))

  return (
    <div className="grid gap-4">
      <Details title="Evidence and demand mappings" summary={`${demand.totalPrompts} prompts · ${demand.rows.length} demand groups`}>
        <dl className="grid gap-4 px-5 py-4 text-sm sm:grid-cols-3">
          <div><dt className="font-bold text-white">Peec Instant Pitch</dt><dd className="mt-1 text-white/70">{example.peecDate}<br />{example.peecEngines}</dd></div>
          <div><dt className="font-bold text-white">Profound Prompt Volumes</dt><dd className="mt-1 text-white/70">{example.profoundPeriod}<br />ChatGPT · Phrase match</dd></div>
          <div><dt className="font-bold text-white">Ahrefs Keywords Explorer</dt><dd className="mt-1 text-white/70">Checked {example.ahrefsDate}<br />U.S. average monthly search volume</dd></div>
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
              {demand.rows.map((row) => (
                <tr key={row.label} className="border-b border-white/10 last:border-0">
                  <th scope="row" className={cn(bodyCell, 'font-semibold text-white')}>{row.label}</th>
                  <td className={cn(bodyCell, 'text-right text-white')}>{row.promptCount}</td>
                  <td className={cn(bodyCell, 'text-white/75')}>{row.profound.keyword}<span className="block text-xs">{row.profound.volume === null ? 'No observation' : count.format(row.profound.volume)}</span></td>
                  <td className={cn(bodyCell, 'text-white/75')}>{row.ahrefs.keyword}<span className="block text-xs">{display(row.ahrefs.volume, count)}</span></td>
                  <td className={cn(bodyCell, 'text-right font-bold text-white')}>
                    {display(row.monthlyDemand, decimal)}
                    <span className="block text-xs font-normal text-white/70">{row.source ?? 'Unavailable'}{row.source === 'Ahrefs' ? ' fallback' : ''}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Details>

      <Details title="Base topic priorities" summary="Directional ranking using the Base lift">
        <p className="px-5 pt-4 text-sm text-white/70">Starting demand × Base lift × average ramp across months 1–12.</p>
        <ol className="grid gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-3">
          {priorities.map(({ label, count: promptCount, score }) => (
            <li key={label} className="flex min-w-0 items-start justify-between gap-3 rounded-lg border border-white/10 bg-bg-subtle px-3 py-2.5">
              <div><span className="block text-sm font-bold text-white">{label}</span><span className="text-xs text-white/65">{promptCount} {promptCount === 1 ? 'prompt' : 'prompts'}</span></div>
              <span className="shrink-0 text-sm font-bold tabular-nums text-white">{display(score, count)}</span>
            </li>
          ))}
        </ol>
      </Details>

      <Details title="Methodology" summary="Source scope, fixed rates, and model formulas">
        <div className="grid gap-4 px-5 py-4 text-sm leading-relaxed text-white/75 md:grid-cols-2">
          <p>Observed visibility averages the per-prompt values, including measured zeros. Peec’s pooled view counts {example.observed.visibleChats} visible chats out of {example.observed.totalChats}, or {percent.format(example.observed.visibleChats / example.observed.totalChats)} before dashboard rounding.</p>
          <p>Profound measures ChatGPT demand for this example. A missing Profound observation uses {percent.format(MODEL_RATES.ahrefsDemandFactor)} of the matched Ahrefs volume. That workbook assumption is close to Similarweb’s ratio of AI chatbot to search audiences. Prompts sharing a demand pool split that volume evenly.</p>
          <p>Demand grows at {percent.format(MODEL_RATES.annualDemandGrowth)} annually, using Gartner’s spending forecast as a demand proxy. Visibility increases linearly to the selected lift across {MODEL_MONTHS} months, capped at 100%. Incremental exposure uses each month’s demand and the gain over observed visibility.</p>
          <p>The {percent.format(MODEL_RATES.visitRate)} modeled visit rate is consistent with the observed visit rate in Profound’s study of ChatGPT-introduced brand mentions. Modeled customers use an {percent.format(MODEL_RATES.conversionRate)} conversion rate based on Similarweb’s ecommerce benchmark. Commercial value uses lifetime revenue per customer. Equivalent search value uses cost per click.</p>
        </div>
      </Details>
    </div>
  )
}

export function OpportunityModelPreview({ example }: { example: PreviewExample }) {
  const [scenario, setScenario] = useState<Scenario>('Base')
  const [lifts, setLifts] = useState({ Low: String(DEFAULT_LIFTS.Low), Base: String(DEFAULT_LIFTS.Base), High: String(DEFAULT_LIFTS.High) })
  const [lifetimeRevenue, setLifetimeRevenue] = useState('')
  const [costPerClick, setCostPerClick] = useState('')

  const demand = allocateDemand(example.groups)
  const values = { Low: parseLift(lifts.Low), Base: parseLift(lifts.Base), High: parseLift(lifts.High) }
  const ltv = parseMoney(lifetimeRevenue)
  const cpc = parseMoney(costPerClick)
  const ordered = values.Low !== null && values.Base !== null && values.High !== null && values.Low <= values.Base && values.Base <= values.High
  const invalidOrder = Object.values(values).every((value) => value !== null) && !ordered
  const project = (liftPoints: number) => projectScenario({
    baseline: example.observed.meanVisibility, monthlyDemand: demand.monthlyDemand, liftPoints,
    lifetimeRevenue: ltv ?? null, costPerClick: cpc ?? null,
  })
  const results = ordered && values.Low !== null && values.Base !== null && values.High !== null
    ? { Low: project(values.Low), Base: project(values.Base), High: project(values.High) }
    : null
  const selected = results?.[scenario]
  const moneyError = 'Enter a non-negative USD amount with up to two decimal places.'

  function reset() {
    setScenario('Base')
    setLifts({ Low: String(DEFAULT_LIFTS.Low), Base: String(DEFAULT_LIFTS.Base), High: String(DEFAULT_LIFTS.High) })
    setLifetimeRevenue('')
    setCostPerClick('')
  }

  return (
    <div className="min-w-0 space-y-5 text-white">
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">AEO Opportunity Model Tool</h1>
        <p className="mt-1.5 text-sm text-white/70">{example.label} · {example.market} · {MODEL_MONTHS}-month model</p>
        <p className="mt-2 text-sm font-semibold text-brand-cyan">Internal screenshare preview · Verified sample evidence</p>
      </header>

      <dl className={cn(box, 'grid gap-4 p-5 sm:grid-cols-3')}>
        <Stat label="Observed visibility" value={percent.format(example.observed.meanVisibility)} detail={`Average across ${example.observed.promptCount} Peec prompts, including ${example.observed.zeroCount} measured zeros.`} />
        <Stat label="Starting monthly AI demand" value={display(demand.monthlyDemand, count)} detail="Deduplicated Profound and Ahrefs demand." />
        <Stat label="Positive demand coverage" value={`${demand.positivePrompts} of ${demand.totalPrompts}`} detail="Prompts with usable demand above zero." />
      </dl>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(17rem,24%)]">
        <section className={cn(box, 'space-y-4 p-5')} aria-labelledby="results-heading">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="results-heading" className="text-lg font-extrabold">Visibility projection</h2>
              <p className="mt-0.5 text-xs text-white/70">{MODEL_MONTHS}-month ramp from observed visibility.</p>
            </div>
            <fieldset className="inline-flex flex-wrap gap-1 rounded-lg border border-white/10 bg-bg-subtle p-1">
              <legend className="sr-only">Displayed scenario</legend>
              {SCENARIOS.map((item) => (
                <label key={item} className="cursor-pointer">
                  <input className="peer sr-only" type="radio" name="opportunity-scenario" value={item} checked={scenario === item} onChange={() => setScenario(item)} />
                  <span className="block rounded-md px-3 py-1.5 text-xs font-bold text-white/75 hover:text-white peer-checked:bg-brand-cyan peer-checked:text-black peer-focus-visible:ring-2 peer-focus-visible:ring-white">{item}</span>
                </label>
              ))}
            </fieldset>
          </div>

          {selected ? (
            <div>
              <dl aria-live="polite" className="grid gap-4 border-b border-white/10 pb-4 sm:grid-cols-3">
                <Stat label="Final visibility" value={display(selected.finalVisibility, percent)} detail={`${scenario} scenario`} />
                <Stat label="Incremental AI exposure" value={display(selected.exposure, count)} />
                {selected.commercialValue !== null ? (
                  <Stat label="Modeled commercial value" value={money.format(selected.commercialValue)} detail="Scenario estimate using the entered lifetime revenue." />
                ) : selected.equivalentSearchValue !== null ? (
                  <Stat label="Equivalent search value" value={money.format(selected.equivalentSearchValue)} detail="Scenario estimate using the entered cost per click." />
                ) : (
                  <Stat label="Modeled visits" value={display(selected.visits, count)} />
                )}
              </dl>
              {selected.visibilityCapped && <p className="mt-3 text-sm text-brand-yellow">{scenario} reaches the 100% visibility cap.</p>}
              <figure className="mt-3 min-w-0" aria-label={`${scenario} visibility by month`}>
                <LineChart
                  data={selected.ramp.map((point) => ({ month: point.month === 0 ? 'Start' : `M${point.month}`, visibility: Number((100 * point.visibility).toFixed(2)) }))}
                  xKey="month" yKeys={[{ key: 'visibility', label: 'Visibility (%)', color: CHART_COLORS.primary }]}
                  height={224} frameless
                />
              </figure>
            </div>
          ) : (
            <p role="status" className="rounded-lg border border-white/10 bg-bg-subtle px-4 py-5 text-sm text-white/75">Enter valid Low, Base, and High lifts to see the projection.</p>
          )}
        </section>

        <aside className={cn(box, 'space-y-4 p-5')} aria-labelledby="assumptions-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="assumptions-heading" className="text-lg font-extrabold">Assumptions</h2>
            <Button type="button" variant="ghost" size="sm" onClick={reset}>Reset</Button>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-white">Visibility lift</legend>
            <div className="grid grid-cols-3 gap-2">
              {SCENARIOS.map((item) => (
                <NumberField key={item} id={`lift-${item}`} label={item} value={lifts[item]} unit="pp"
                  onChange={(value) => setLifts((prev) => ({ ...prev, [item]: value }))}
                  error={values[item] === null ? 'Enter 0–100.' : undefined} />
              ))}
            </div>
            <p className="mt-2 text-xs text-white/65">Enter lift in percentage points.</p>
            {invalidOrder && <p role="alert" className="mt-2 text-sm text-red-300">Keep the lifts in Low ≤ Base ≤ High order.</p>}
          </fieldset>
          <fieldset className="space-y-3 border-t border-white/10 pt-3">
            <legend className="sr-only">Optional commercial assumptions</legend>
            <NumberField id="lifetime-revenue" label="Lifetime revenue per customer" value={lifetimeRevenue} onChange={setLifetimeRevenue} unit="USD" error={ltv === undefined ? moneyError : undefined} />
            <NumberField id="cost-per-click" label="Paid search cost per click" value={costPerClick} onChange={setCostPerClick} unit="USD" error={cpc === undefined ? moneyError : undefined} />
            <p className="text-xs text-white/65">Optional. Add each assumption to see its value estimate.</p>
          </fieldset>
        </aside>
      </div>

      <Comparison results={results} selected={scenario} />
      <Evidence example={example} demand={demand} baseLift={ordered ? values.Base : null} />
    </div>
  )
}
