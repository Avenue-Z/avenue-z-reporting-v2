// lib/aeo-opportunity-model/gate.ts
// The data gate for an AEO Opportunity Model result (spec section 10, decision H7). It runs on the raw numbers from
// projectScenario and allocateDemand, never on buildReport's display strings (which show null as a dash). Two kinds of rule:
//   1. the typed contract (contract.ts GROUPS): every field present, of the right type and range, nothing extra;
//   2. cross-field rules: the null chain of model.ts:109-124, the 13 point ramp, the scenario, the panel, the caveat, the
//      suggested label and coverage.
// A violation names a rule code and a place, never a value from the data. Codes only reach logs (spec 10).
import { validateRow, validateRows, type FieldViolation } from '@/lib/organic-social/aeo-informed/contract-validate'
import { GROUPS, type GroupName, type PanelEntry } from './contract'
import { allocateDemand, MODEL_MONTHS, SCENARIOS, type ModelRates, type projectScenario, type Scenario } from './model'
import { liftsSchema, type Assumptions, type Prospect, type ReportSource } from './presentation'
import { liveReportSource, type Evidence } from './evidence'
import { SAMPLE_SOURCE } from './preview-example'
import type { TopicRow } from './topics'

export type GateSeverity = 'error' | 'warning'
export type GateViolation = { code: string; severity: GateSeverity; where: string }
export type GateInput = {
  prospect: Prospect
  evidence: Evidence | 'sample'
  inputs: Assumptions
  rates: ModelRates
  results: Record<Scenario, ReturnType<typeof projectScenario>>
  topics: TopicRow[]
  panel: PanelEntry[]
  caveat: string
}

export type GateRule = { code: string; severity: GateSeverity; plain: string; spec: string }
/** Every rule, in plain English, with the spec 10 line it implements. gate.test.ts proves each one fires and passes on the sample. */
export const GATE_RULES: GateRule[] = [
  { code: 'missing_field', severity: 'error', plain: 'Every field the contract lists is present on the result.', spec: 'every field above present' },
  { code: 'contract_field', severity: 'error', plain: 'Every field has the right type and range, numbers are finite, and nothing outside the contract is added.', spec: 'the field table (Group, Fields), a missing number is null, never 0' },
  { code: 'null_chain_exposure', severity: 'error', plain: 'Exposure is empty exactly when visibility or demand is empty, for every scenario and every topic.', spec: 'exposure is null exactly when visibility or demand is null' },
  { code: 'null_chain_visits', severity: 'error', plain: 'Visits are empty exactly when exposure is empty.', spec: 'visits exactly when exposure is' },
  { code: 'null_chain_customers', severity: 'error', plain: 'Customers are empty exactly when visits are empty.', spec: 'customers exactly when visits is' },
  { code: 'null_chain_value', severity: 'error', plain: 'Commercial value is empty exactly when customers or lifetime revenue are empty (for a topic, when its exposure or lifetime revenue is).', spec: 'commercial value exactly when customers or LTV is' },
  { code: 'null_chain_search', severity: 'error', plain: 'Equivalent search value is empty exactly when visits or cost per click are empty.', spec: 'search value exactly when visits or CPC is' },
  { code: 'ramp_points', severity: 'error', plain: 'Each scenario\'s ramp has 13 monthly points from today\'s visibility to today\'s plus the lift, capped at 100%, and final visibility is its last point.', spec: 'ramp has 13 points from today\'s visibility to today\'s plus the lift, capped at 100%' },
  { code: 'scenario', severity: 'error', plain: 'The selected scenario is Low, Base or High.', spec: 'selected scenario is one of the three' },
  { code: 'user_inputs', severity: 'error', plain: 'Low is no more than Base and Base no more than High, and lifetime revenue and cost per click have at most 2 decimals.', spec: 'User inputs: Low <= Base <= High, null or >= 0, 2 decimals' },
  { code: 'panel_entry', severity: 'error', plain: 'Every line of the assumptions and sources panel is classed observed, entered or fixed and names a source.', spec: 'every assumptions entry has a class and a source' },
  { code: 'caveat', severity: 'error', plain: 'The caveat text is present.', spec: 'the caveat text is present' },
  { code: 'suggested_label', severity: 'error', plain: 'Every matched prompt carries a status of suggested or checked, so whether the suggested label shows can be decided from the rows.', spec: 'demand rows\' statuses agree with the label (any suggested row means the label shows)' },
  { code: 'competitors', severity: 'error', plain: 'Live evidence carries the competitor count and top mean visibility, and the mean is empty exactly when no competitor is tracked.', spec: 'Evidence group (spec 5.5: the competitor means ride in the contract\'s Evidence group)' },
  { code: 'coverage', severity: 'warning', plain: 'Fewer than half the prompts have demand above zero.', spec: 'warning when coverage is below half the prompts' },
]

const EPS = 1e-9
const near = (a: number, b: number) => Math.abs(a - b) <= EPS
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** Present and null. An absent field is missing_field's to report, not the chain's. */
const isNull = (v: unknown) => v === null
const has = (o: Record<string, unknown>, k: string) => k in o && o[k] !== undefined
/** The same two-decimal rule as the assumptions schema (presentation.ts:18). */
const cents = (value: number) => Number.isSafeInteger(Math.round(value * 100)) && Number((Math.round(value * 100) / 100).toFixed(2)) === value

/** The code a contract violation is reported under: the group's own rule where spec 10 names one, else missing or contract. */
function codeFor(group: GroupName, v: FieldViolation): string {
  if (group === 'competitors') return 'competitors'
  if (group === 'panel_entries') return 'panel_entry'
  if (group === 'ramp_points') return 'ramp_points'
  if (group === 'match_rows' && v.field === 'matchStatus') return 'suggested_label'
  if (v.field === 'scenario' || v.field === 'selectedScenario') return 'scenario'
  if (v.field === 'caveat') return 'caveat'
  return v.rule === 'missing' ? 'missing_field' : 'contract_field'
}

/** The source the result was built from: the built-in sample, or the live evidence as the report reads it. */
function sourceOf(evidence: GateInput['evidence']): ReportSource {
  return evidence === 'sample' ? SAMPLE_SOURCE : liveReportSource(evidence)
}

export function runGate(input: GateInput): GateViolation[] {
  const out: GateViolation[] = []
  const err = (code: string, where: string) => out.push({ code, severity: 'error', where })
  const warn = (code: string, where: string) => out.push({ code, severity: 'warning', where })
  const check = (group: GroupName, row: unknown, where: string) => {
    for (const v of validateRow(row, GROUPS[group].fields, { closed: true })) err(codeFor(group, v), `${where}.${v.field}`)
  }
  const checkRows = (group: GroupName, rows: readonly unknown[], label: string) => {
    for (const v of validateRows(rows, GROUPS[group].fields, label, { closed: true })) err(codeFor(group, v), v.where)
  }

  const { prospect, evidence, inputs, rates, results, topics, panel, caveat } = input
  const source = sourceOf(evidence)
  const demand = allocateDemand(source.groups, rates)
  const baseline: number | null = source.observed.meanVisibility
  const ltv = inputs.lifetimeRevenue
  const cpc = inputs.costPerClick

  // ---- 1. the typed contract, group by group ----
  check('project_details', {
    project: prospect.project, brand: prospect.brand, domain: prospect.domain, market: prospect.market,
    scenario: inputs.scenario, horizonMonths: MODEL_MONTHS, evidenceDate: source.sourcePeriods[0]?.date,
  }, 'project')
  const [peec, profound, ahrefs] = source.sourcePeriods
  check('evidence', {
    promptCount: source.observed.promptCount, zeroCount: source.observed.zeroCount, meanVisibility: source.observed.meanVisibility,
    peecDates: peec?.date, peecEngines: peec?.scope, profoundMonth: profound?.date, ahrefsRetrieval: ahrefs?.date,
  }, 'evidence')
  checkRows('demand_rows', demand.rows.map((row) => ({
    term: row.label, promptCount: row.promptCount, source: row.source ?? 'none', monthlyDemand: row.monthlyDemand,
  })), 'evidence.demand')
  if (evidence !== 'sample') {
    checkRows('match_rows', evidence.rows.map((row) => ({ profoundTerm: row.profoundTerm, ahrefsKeyword: row.ahrefsKeyword, matchStatus: row.matchStatus })), 'evidence.rows')
    // A term exists only through a kept match (load.ts:88, :104, :109), and every kept match has a status (evidence.ts:104).
    evidence.rows.forEach((row, i) => {
      if ((row.profoundTerm !== null || row.ahrefsKeyword !== null) && row.matchStatus === null) err('suggested_label', `evidence.rows[${i}].matchStatus`)
    })
    const c: unknown = (evidence as { competitors?: unknown }).competitors
    check('competitors', c, 'evidence.competitors')
    if (isObj(c) && typeof c.count === 'number' && (c.count === 0) !== (c.topMeanVisibility === null)) err('competitors', 'evidence.competitors')
  }
  check('user_inputs', {
    liftLow: inputs.lifts?.Low, liftBase: inputs.lifts?.Base, liftHigh: inputs.lifts?.High, lifetimeRevenue: ltv, costPerClick: cpc,
  }, 'inputs')
  if (inputs.lifts && !liftsSchema.safeParse(inputs.lifts).success) err('user_inputs', 'inputs.lifts')
  if (typeof ltv === 'number' && !cents(ltv)) err('user_inputs', 'inputs.lifetimeRevenue')
  if (typeof cpc === 'number' && !cents(cpc)) err('user_inputs', 'inputs.costPerClick')
  check('fixed_rates', rates, 'rates')
  checkRows('topics', topics, 'topics')
  checkRows('panel_entries', panel, 'panel')
  panel.forEach((entry, i) => { if (typeof entry?.source === 'string' && !entry.source.trim()) err('panel_entry', `panel[${i}].source`) })
  check('presentation', { selectedScenario: inputs.scenario, caveat }, 'presentation')
  if (typeof caveat === 'string' && caveat.length > 0 && !caveat.trim()) err('caveat', 'presentation.caveat')

  // ---- 2. per scenario: the null chain (model.ts:109-124) and the ramp (model.ts:103-107) ----
  for (const s of SCENARIOS) {
    const r = isObj(results) ? results[s] : undefined
    if (!isObj(r)) { err('missing_field', `results.${s}`); continue }
    const at = (k: string) => `results.${s}.${k}`
    const { ramp, ...rest } = r as Record<string, unknown>
    check('outputs', rest, `results.${s}`)
    const o = rest as Record<string, unknown>
    if (has(o, 'exposure') && isNull(o.exposure) !== (baseline === null || demand.monthlyDemand === null)) err('null_chain_exposure', at('exposure'))
    if (has(o, 'visits') && has(o, 'exposure') && isNull(o.visits) !== isNull(o.exposure)) err('null_chain_visits', at('visits'))
    if (has(o, 'customers') && has(o, 'visits') && isNull(o.customers) !== isNull(o.visits)) err('null_chain_customers', at('customers'))
    if (has(o, 'commercialValue') && has(o, 'customers') && isNull(o.commercialValue) !== (isNull(o.customers) || ltv === null)) err('null_chain_value', at('commercialValue'))
    if (has(o, 'equivalentSearchValue') && has(o, 'visits') && isNull(o.equivalentSearchValue) !== (isNull(o.visits) || cpc === null)) err('null_chain_search', at('equivalentSearchValue'))

    if (!Array.isArray(ramp)) { err('ramp_points', at('ramp')); continue }
    checkRows('ramp_points', ramp, at('ramp'))
    const liftPoints = inputs.lifts?.[s]
    if (baseline === null) {
      if (ramp.length !== 0 || o.finalVisibility !== null) err('ramp_points', at('ramp'))
      continue
    }
    if (ramp.length !== MODEL_MONTHS + 1) { err('ramp_points', at('ramp')); continue }
    const lift = typeof liftPoints === 'number' ? liftPoints / 100 : NaN
    ramp.forEach((point: unknown, month) => {
      if (!isObj(point)) return
      const expected = Math.min(1, baseline + lift * month / MODEL_MONTHS)
      if (point.month !== month || typeof point.visibility !== 'number' || !near(point.visibility, expected)) err('ramp_points', `${at('ramp')}[${month}]`)
    })
    const last = ramp[MODEL_MONTHS] as { visibility?: unknown }
    if (typeof o.finalVisibility !== 'number' || typeof last?.visibility !== 'number' || !near(o.finalVisibility, last.visibility)) err('ramp_points', at('finalVisibility'))
  }

  // ---- 3. per topic: the same null chain (topics.ts:37-45) ----
  topics.forEach((row, i) => {
    if (!isObj(row)) return
    const t = row as Record<string, unknown>
    if (has(t, 'exposure') && has(t, 'demand') && isNull(t.exposure) !== isNull(t.demand)) err('null_chain_exposure', `topics[${i}].exposure`)
    if (has(t, 'value') && has(t, 'exposure') && isNull(t.value) !== (isNull(t.exposure) || ltv === null)) err('null_chain_value', `topics[${i}].value`)
  })

  // ---- 4. coverage (Summary!B9: prompts with demand above zero over all prompts) ----
  if (demand.positivePrompts * 2 < demand.totalPrompts) warn('coverage', 'evidence.coverage')
  return out
}
