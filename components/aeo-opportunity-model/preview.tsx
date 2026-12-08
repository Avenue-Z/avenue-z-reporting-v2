'use client'

import { useCallback, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { markOpportunityPresentedAction, saveOpportunityVersionAction } from '@/app/actions/aeo-opportunity-model'
import { ChevronDown } from 'lucide-react'
import { LineChart } from '@/components/charts/line-chart'
import { Button } from '@/components/ui/button'
import { CHART_COLORS } from '@/lib/constants'
import { cn } from '@/lib/utils'
import { SCENARIOS, type Scenario } from '@/lib/aeo-opportunity-model/model'
import {
  buildReport, liftsSchema, makePresentation, OPPORTUNITY_PATH, presentationFingerprint, prospectSchema, savedSource, showDollars,
  type Assumptions, type DisplayEvidence, type DisplayProjection, type Presentation, type Prospect, type ReportSource, type StatValue,
} from '@/lib/aeo-opportunity-model/presentation'
import { type ModelConfig } from '@/lib/aeo-opportunity-model/sheet/config'
import { parseLift, parseMoney } from '@/lib/aeo-opportunity-model/inputs'
import { liveReportSource } from '@/lib/aeo-opportunity-model/evidence'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { EvidenceStep, type EvidenceState } from './evidence-step'

const box = 'min-w-0 rounded-xl border border-white/10 bg-bg-surface'
const headCell = 'px-4 py-2.5 text-xs font-bold text-white/65'
const bodyCell = 'px-4 py-3 text-sm tabular-nums'

function Stat({ label, value, detail }: StatValue) {
  return (
    <div className="min-w-0">
      <dt className="text-sm font-semibold text-white/70">{label}</dt>
      <dd className="mt-1 wrap-break-word text-2xl font-extrabold tabular-nums text-white">{value}</dd>
      {detail && <dd className="mt-1 text-xs leading-relaxed text-white/65">{detail}</dd>}
    </div>
  )
}

function NumberField({ id, label, value, onChange, unit, hint, error }: {
  id: string; label: string; value: string; onChange: (value: string) => void; unit: string; hint?: string; error?: string
}) {
  const description = [`${id}-unit`, hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ')
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-white/85">{label}</label>
      <div className={cn('flex items-center rounded-lg border bg-bg-subtle focus-within:ring-1',
        error ? 'border-red-400 focus-within:ring-red-400' : 'border-white/15 focus-within:border-brand-cyan focus-within:ring-brand-cyan')}>
        <input id={id} inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined} aria-describedby={description}
          placeholder="—" className="w-full min-w-0 bg-transparent px-3 py-2 text-sm text-white outline-none" />
        <span id={`${id}-unit`} className="shrink-0 pr-3 text-xs text-white/60">{unit}</span>
      </div>
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-white/65">{hint}</p>}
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

const compareMetrics = {
  visibility: 'Final visibility', exposure: 'Incremental AI exposure', visits: 'Modeled visits',
  customers: 'Modeled customers', revenue: 'Modeled commercial value', search: 'Equivalent search value',
} satisfies Record<keyof DisplayProjection['values'], string>

function Comparison({ results, selected }: { results: Record<Scenario, DisplayProjection> | null; selected: Scenario }) {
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
            {(Object.keys(compareMetrics) as (keyof typeof compareMetrics)[]).map((key) => (
              <tr key={key} className="border-b border-white/10 last:border-0">
                <th scope="row" className={cn(bodyCell, 'font-semibold text-white/80')}>{compareMetrics[key]}</th>
                {SCENARIOS.map((scenario) => (
                  <td key={scenario} className={cn(bodyCell, 'text-right text-white', scenario === selected && 'bg-brand-cyan/5 font-bold')}>
                    {results?.[scenario].values[key] ?? '—'}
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

function Evidence({ evidence }: { evidence: DisplayEvidence }) {
  return (
    <div className="grid gap-4">
      <Details title="Evidence and demand mappings" summary={`${evidence.promptCount} prompts · ${evidence.rows.length} demand groups`}>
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

      <Details title="Methodology" summary="Source scope, fixed rates, and model formulas">
        <div className="grid gap-4 px-5 py-4 text-sm leading-relaxed text-white/75 md:grid-cols-2">
          {evidence.methodology.map((note) => <p key={note}>{note}</p>)}
        </div>
      </Details>
    </div>
  )
}

function Summary({ stats }: { stats: StatValue[] }) {
  return <dl className={cn(box, 'grid gap-4 p-5 sm:grid-cols-3')}>{stats.map((stat) => <Stat key={stat.label} {...stat} />)}</dl>
}

function Projection({ selected, scenario, months, children }: {
  selected: DisplayProjection | undefined; scenario: Scenario; months: number; children?: ReactNode
}) {
  return (
    <section className={cn(box, 'space-y-4 p-5')} aria-labelledby="results-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="results-heading" className="text-lg font-extrabold">Visibility projection</h2>
          <p className="mt-0.5 text-xs text-white/70">{months}-month ramp from observed visibility.</p>
        </div>
        {children}
      </div>
      {selected ? (
        <div>
          <dl aria-live="polite" className="grid gap-4 border-b border-white/10 pb-4 sm:grid-cols-3">
            <Stat label="Final visibility" value={selected.values.visibility} detail={`${scenario} scenario`} />
            <Stat label="Incremental AI exposure" value={selected.values.exposure} />
            <Stat {...selected.headline} />
          </dl>
          <p className="mt-3 text-xs text-white/70">These scenarios estimate potential value under the assumptions shown. Actual visits, customers, and revenue may differ.</p>
          {selected.capped && <p className="mt-3 text-sm text-brand-yellow">{scenario} reaches the 100% visibility cap.</p>}
          <figure className="mt-3 min-w-0" aria-label={`${scenario} visibility by month`}>
            <LineChart data={selected.points} xKey="month" yKeys={[{ key: 'visibility', label: 'Visibility (%)', color: CHART_COLORS.primary }]} height={224} frameless />
          </figure>
        </div>
      ) : (
        <p role="status" className="rounded-lg border border-white/10 bg-bg-subtle px-4 py-5 text-sm text-white/75">Enter valid Low, Base, and High lifts to see the projection.</p>
      )}
    </section>
  )
}

const prospectFields = { project: 'Project name', brand: 'Brand name', domain: 'Domain' } as const
const newProspect: Prospect = { project: '', brand: '', domain: '', market: 'US' }
const numberInput = (value: number) => value.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 17 })
const usdInput = (value: number | null | undefined) => value == null ? '' : value.toFixed(2)

type EvidenceSource = 'sample' | { pitchId: string }

/** The model the page computed with, as plain data from the server. `fallback` means the read failed and this is built-in. */
export type ToolModel = { config: ModelConfig; id: string; notice: string | null; fallback: boolean }

/** Before the step reports in, a reopened live version is a pitch with nothing loaded, so Save starts disabled. */
const initialEvidence = (source: EvidenceSource | undefined): EvidenceState => source === undefined || source === 'sample'
  ? { kind: 'sample' }
  : { kind: 'pitch', pitch: { id: source.pitchId, name: '', brand: { name: '', domains: [] } }, loaded: null, stale: false }

export function OpportunityModelPreview({ model, previous }: {
  model: ToolModel
  /** `modelId` is the id of the rates the version was saved on, or the built-in id when it recorded none. */
  previous?: { id: string; prospect: Prospect; inputs: Assumptions; source: EvidenceSource; modelId: string }
}) {
  const { rates, lifts: defaultLifts, guidance } = model.config
  const router = useRouter()
  const [prospect, setProspect] = useState<Prospect>(previous?.prospect ?? newProspect)
  const [evidence, setEvidence] = useState<EvidenceState>(() => initialEvidence(previous?.source))
  // The pitch whose brand and domain were filled in, and the values filled in, so a switch back to the sample clears only those.
  const prefilled = useRef<{ pitchId: string; brand: string; domain: string } | null>(null)
  const [scenario, setScenario] = useState<Scenario>(previous?.inputs.scenario ?? 'Base')
  const initialLifts = previous?.inputs.lifts ?? defaultLifts
  const [lifts, setLifts] = useState({ Low: numberInput(initialLifts.Low), Base: numberInput(initialLifts.Base), High: numberInput(initialLifts.High) })
  const [lifetimeRevenue, setLifetimeRevenue] = useState(usdInput(previous?.inputs.lifetimeRevenue))
  const [costPerClick, setCostPerClick] = useState(usdInput(previous?.inputs.costPerClick))
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const request = useRef<{ fingerprint: string; id: string } | null>(null)

  const values = { Low: parseLift(lifts.Low), Base: parseLift(lifts.Base), High: parseLift(lifts.High) }
  const ltv = parseMoney(lifetimeRevenue)
  const cpc = parseMoney(costPerClick)
  const checkedLifts = liftsSchema.safeParse(values)
  const invalidOrder = Object.values(values).every((value) => value !== null) && !checkedLifts.success
  const inputs = checkedLifts.success ? { scenario, lifts: checkedLifts.data, lifetimeRevenue: ltv ?? null, costPerClick: cpc ?? null } : null
  const live = evidence.kind === 'pitch' && evidence.loaded && !evidence.stale ? evidence.loaded : null
  const source = useMemo<ReportSource | null>(
    () => evidence.kind === 'sample' ? SAMPLE_SOURCE : live ? liveReportSource(live.evidence) : null,
    [evidence.kind, live],
  )
  const report = source ? buildReport(source, inputs, rates) : null
  const moneyError = 'Enter a non-negative USD amount with up to two decimal places.'

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !report) return
    const checkedProspect = prospectSchema.safeParse(prospect)
    if (!checkedProspect.success) {
      setSaveError('Enter a project name, brand name, and domain such as example.com.')
      return
    }
    if (!inputs || ltv === undefined || cpc === undefined) {
      setSaveError('Correct the highlighted assumptions before saving.')
      return
    }
    setSaveError('')
    setSaving(true)
    try {
      // The server rebuilds this same presentation from the signed evidence and the model it reads
      // (saveOpportunityVersionAction), so a live save hashes savedSource(evidence) and the rates too. Prompt text
      // stays on screen and is never sent.
      const presentation = makePresentation(checkedProspect.data, inputs, report, live ? savedSource(live.evidence, rates) : undefined, { id: model.id, rates })
      const reviewed = await presentationFingerprint(presentation)
      if (request.current?.fingerprint !== reviewed) request.current = { fingerprint: reviewed, id: crypto.randomUUID() }
      const result = await saveOpportunityVersionAction({
        requestId: request.current.id, previousVersionId: previous?.id, prospect: checkedProspect.data, inputs, reviewed, modelId: model.id,
        ...(live ? { evidence: live.evidence, token: live.token } : {}),
      })
      if (result.ok) {
        router.push(`${OPPORTUNITY_PATH}/saved/${result.id}`)
        return
      }
      setSaveError(result.error)
    } catch {
      setSaveError('Could not save the version. Try again.')
    } finally {
      setSaving(false)
    }
  }

  // A newly opened pitch fills in its own brand and first usable domain, unless this is a version of an earlier save.
  // Going back to the sample clears each of those two fields only if it still holds what the pitch filled in.
  const onEvidence = useCallback((next: EvidenceState) => {
    setEvidence(next)
    if (previous) return
    if (next.kind === 'sample') {
      const filled = prefilled.current
      if (!filled) return
      prefilled.current = null
      setProspect((current) => ({
        ...current,
        brand: current.brand === filled.brand ? '' : current.brand,
        domain: current.domain === filled.domain ? '' : current.domain,
      }))
      return
    }
    if (!next.pitch.brand.name || prefilled.current?.pitchId === next.pitch.id) return
    const domain = next.pitch.brand.domains.map((value) => prospectSchema.shape.domain.safeParse(value)).find((parsed) => parsed.success)
    const filled = { pitchId: next.pitch.id, brand: next.pitch.brand.name, domain: domain?.data ?? '' }
    prefilled.current = filled
    setProspect((current) => ({ ...current, brand: filled.brand, domain: filled.domain }))
  }, [previous])

  function reset() {
    setScenario('Base')
    setLifts({ Low: numberInput(defaultLifts.Low), Base: numberInput(defaultLifts.Base), High: numberInput(defaultLifts.High) })
    setLifetimeRevenue('')
    setCostPerClick('')
  }

  return (
    <div className="min-w-0 space-y-5 text-white">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">AEO Opportunity Model Tool</h1>
          {report && <p className="mt-1.5 text-sm text-white/70">{report.label} · {report.market} · {report.months}-month model</p>}
          <p className="mt-2 text-sm font-semibold text-brand-cyan">Staff screenshare preview · {evidence.kind === 'pitch' ? 'Live evidence' : 'Verified sample evidence'}</p>
        </div>
        <Link className="text-sm font-bold text-brand-cyan hover:underline" href={`${OPPORTUNITY_PATH}/saved`}>Saved versions</Link>
      </header>

      {model.fallback && <p className="text-sm text-brand-yellow">Couldn&apos;t read the latest model settings. Showing the built-in values.</p>}
      {model.notice && <p className="text-sm text-brand-yellow">{model.notice}</p>}
      {previous && previous.modelId !== model.id && <p className="text-sm text-brand-yellow">The model has changed since this version was saved.</p>}

      <EvidenceStep lockedTo={previous?.source} onChange={onEvidence} />

      <form onSubmit={save} className={cn(box, 'space-y-4 p-5')} aria-labelledby="setup-heading">
        <h2 id="setup-heading" className="text-lg font-extrabold">Prospect setup</h2>
        <p className="text-sm text-white/70">Enter the prospect details for the walkthrough. {evidence.kind === 'pitch'
          ? 'The estimates below use the evidence loaded for this pitch.'
          : 'The estimates below use the sports nutrition sample.'}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(prospectFields) as (keyof typeof prospectFields)[]).map((field) => (
            <label key={field} className="space-y-1.5 text-sm font-semibold text-white/85">
              <span className="block">{prospectFields[field]}</span>
              <input className="w-full rounded-lg border border-white/15 bg-bg-subtle px-3 py-2 text-white focus-visible:outline-brand-cyan"
                value={prospect[field]} maxLength={field === 'domain' ? 253 : 120} required readOnly={Boolean(previous)}
                onChange={(event) => setProspect((current) => ({ ...current, [field]: event.target.value }))} />
            </label>
          ))}
          <div className="space-y-1.5 text-sm text-white/85"><span className="block font-semibold">Market</span><p className="py-2">United States</p></div>
        </div>
        <Button type="submit" disabled={saving || !report}>{saving ? 'Saving…' : 'Save version'}</Button>
        {saveError && <p role="alert" className="text-sm text-red-300">{saveError}</p>}
      </form>

      {report && <Summary stats={report.summary} />}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(17rem,24%)]">
        {report ? <Projection selected={report.results?.[scenario]} scenario={scenario} months={report.months}>
          <fieldset className="inline-flex flex-wrap gap-1 rounded-lg border border-white/10 bg-bg-subtle p-1">
            <legend className="sr-only">Displayed scenario</legend>
            {SCENARIOS.map((item) => (
              <label key={item} className="cursor-pointer">
                <input className="peer sr-only" type="radio" name="opportunity-scenario" value={item} checked={scenario === item} onChange={() => setScenario(item)} />
                <span className="block rounded-md px-3 py-1.5 text-xs font-bold text-white/75 hover:text-white peer-checked:bg-brand-cyan peer-checked:text-black peer-focus-visible:ring-2 peer-focus-visible:ring-white">{item}</span>
              </label>
            ))}
          </fieldset>
        </Projection> : (
          <p role="status" className={cn(box, 'px-5 py-5 text-sm text-white/75')}>Load evidence to see results.</p>
        )}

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
            <p className="mt-2 text-xs text-white/65">{guidance.lift}</p>
            {invalidOrder && <p role="alert" className="mt-2 text-sm text-red-300">Keep the lifts in Low ≤ Base ≤ High order.</p>}
          </fieldset>
          <fieldset className="space-y-3 border-t border-white/10 pt-3">
            <legend className="sr-only">Optional commercial assumptions</legend>
            <NumberField id="lifetime-revenue" label="Lifetime revenue per customer" value={lifetimeRevenue} onChange={setLifetimeRevenue} unit="USD"
              hint={guidance.ltv} error={ltv === undefined ? moneyError : undefined} />
            <NumberField id="cost-per-click" label="Paid search cost per click" value={costPerClick} onChange={setCostPerClick} unit="USD"
              hint={guidance.cpc} error={cpc === undefined ? moneyError : undefined} />
            <p className="text-xs text-white/65">Optional. Add each assumption to see its value estimate.</p>
          </fieldset>
        </aside>
      </div>

      {report && <Comparison results={report.results} selected={scenario} />}
      {report && <Evidence evidence={report.evidence} />}
    </div>
  )
}

export function SavedOpportunityPresentation({ id, presentation, isPresented }: {
  id: string; presentation: Presentation; isPresented: boolean
}) {
  const [presented, setPresented] = useState(isPresented)
  const [marking, setMarking] = useState(false)
  const [error, setError] = useState('')
  const { prospect, inputs, report } = presentation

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
          <Link className="text-sm font-bold text-brand-cyan hover:underline" href={`${OPPORTUNITY_PATH}/saved`}>Saved versions</Link>
          <div className="flex flex-wrap items-center gap-3">
            <Link className="text-sm font-bold text-brand-cyan hover:underline" href={`${OPPORTUNITY_PATH}?from=${id}`}>Prepare another version</Link>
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
      <Summary stats={report.summary} />
      <Projection selected={report.results[inputs.scenario]} scenario={inputs.scenario} months={report.months} />
      <Comparison results={report.results} selected={inputs.scenario} />
      <section className={cn(box, 'p-5')} aria-labelledby="saved-assumptions">
        <h2 id="saved-assumptions" className="pb-3 text-lg font-extrabold">Saved assumptions</h2>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {SCENARIOS.map((item) => <Stat key={item} label={`${item} visibility lift`} value={`${numberInput(inputs.lifts[item])} pp`} />)}
          <Stat label="Lifetime revenue per customer" value={showDollars(inputs.lifetimeRevenue)} />
          <Stat label="Paid search cost per click" value={showDollars(inputs.costPerClick)} />
        </dl>
      </section>
      <Evidence evidence={report.evidence} />
    </div>
  )
}
