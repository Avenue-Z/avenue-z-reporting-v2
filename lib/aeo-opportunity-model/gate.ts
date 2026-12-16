// lib/aeo-opportunity-model/gate.ts
// The data gate for an AEO Opportunity Model result (spec section 10, decision H7). It runs on the raw numbers from
// projectScenario, allocateDemand and reportTopics, never on buildReport's display strings (which show null as a dash).
// Three kinds of rule:
//   1. the typed contract (contract.ts GROUPS): every field present, of the right type and range, nothing extra.
//   2. cross-field rules: the null chain of projectScenario, the ramp, the scenario, the panel, the caveat, the
//      suggested label and coverage.
//   3. a recount: the results and the topic rows must equal what projectScenario and reportTopics give for the same
//      source, inputs and rates, so a missing number can never pass as 0 (Brief p.5, spec 5.5).
// A violation names a rule code and a place, never a value from the data. It never throws. Codes only reach logs (spec 10).
import { validateRow, validateRows, type FieldViolation } from '@/lib/organic-social/aeo-informed/contract-validate'
import { GROUPS, PANEL_GROUPS, RATE_SOURCES, showsSuggestedLabel, type GroupName, type PanelEntry } from './contract'
import { allocateDemand, horizonOf, projectScenario, SCENARIOS, type ModelRates, type Scenario } from './model'
import { hasCents, liftsSchema, reportTopics, type Assumptions, type Prospect, type ReportSource } from './presentation'
import { liveReportSource, type Evidence } from './evidence'
import { marketOfRegion } from './markets'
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
  /** Whether Results shows the suggested label. Task 16 passes showsSuggestedLabel(evidence rows) (ruling R12). */
  suggestedLabel: boolean
}

export type GateRule = { code: string; severity: GateSeverity; plain: string; spec: string }
/** Every rule, in plain English, with the spec 10 line it implements. gate.test.ts proves each one fires and passes on the sample. */
export const GATE_RULES: GateRule[] = [
  { code: 'missing_field', severity: 'error', plain: 'Every field the contract lists is present on the result, the input has all its parts, and there is at least one topic row.', spec: 'every field above present' },
  { code: 'contract_field', severity: 'error', plain: 'Every field has the right type and range, numbers are finite, and nothing outside the contract is added.', spec: 'the field table (Group, Fields), a missing number is null, never 0' },
  { code: 'null_chain_exposure', severity: 'error', plain: 'Exposure is empty exactly when visibility or demand is empty, for every scenario and every topic.', spec: 'exposure is null exactly when visibility or demand is null' },
  { code: 'null_chain_visits', severity: 'error', plain: 'Visits are empty exactly when exposure is empty.', spec: 'visits exactly when exposure is' },
  { code: 'null_chain_customers', severity: 'error', plain: 'Customers are empty exactly when visits are empty.', spec: 'customers exactly when visits is' },
  { code: 'null_chain_value', severity: 'error', plain: 'Commercial value is empty exactly when customers or lifetime revenue are empty (for a topic, when its exposure or lifetime revenue is).', spec: 'commercial value exactly when customers or LTV is' },
  { code: 'null_chain_search', severity: 'error', plain: 'Equivalent search value is empty exactly when visits or cost per click are empty.', spec: 'search value exactly when visits or CPC is' },
  { code: 'results_source', severity: 'error', plain: 'Each scenario\'s numbers equal a fresh run of the model on the same evidence, inputs and rates, so no number is 0 where the model gives another value or none.', spec: 'a missing number is null, never 0, run on the raw numbers from projectScenario' },
  { code: 'ramp_points', severity: 'error', plain: 'Each scenario\'s ramp has one point per month plus today, from today\'s visibility to today\'s plus the lift, capped at 100%, and final visibility is its last point.', spec: 'ramp has 13 points from today\'s visibility to today\'s plus the lift, capped at 100%' },
  { code: 'topics_source', severity: 'error', plain: 'The topic rows equal a fresh grouping of the same evidence by Peec topic, row by row, so a topic with no demand or no observed prompt is never shown as 0.', spec: 'Presentation: top topics (Topic View!A4:F4), a missing number is null, never 0' },
  { code: 'market', severity: 'error', plain: 'The prospect\'s country is the one the evidence was read for, and the built-in sample is always U.S.', spec: 'Project: market. Countries spec section 4.3' },
  { code: 'scenario', severity: 'error', plain: 'The selected scenario is Low, Base or High.', spec: 'selected scenario is one of the three' },
  { code: 'user_inputs', severity: 'error', plain: 'Low is no more than Base and Base no more than High, and lifetime revenue and cost per click are entered and have at most 2 decimals.', spec: 'User inputs: Low <= Base <= High, >= 0, 2 decimals, LTV and CPC required (audit finding 4)' },
  { code: 'panel_entry', severity: 'error', plain: 'Every line of the assumptions and sources panel is classed observed, entered or fixed and names a source, all three groups are there, and the fixed lines cite the four Inputs!E16:E19 sources.', spec: 'every assumptions entry has a class and a source' },
  { code: 'caveat', severity: 'error', plain: 'The caveat text is present.', spec: 'the caveat text is present' },
  { code: 'suggested_label', severity: 'error', plain: 'The suggested label shows exactly when any prompt\'s match is a suggestion not yet checked.', spec: 'demand rows\' statuses agree with the label (any suggested row means the label shows)' },
  { code: 'match_status', severity: 'error', plain: 'Every matched prompt carries a status of suggested or checked, and a prompt with no match carries none.', spec: 'demand rows (term, source, volume, status)' },
  { code: 'competitors', severity: 'error', plain: 'Live evidence carries the competitor state: none tracked or unavailable with nothing else, or observed with a count of at least 0 and a top mean visibility that is empty exactly when the count is 0.', spec: 'Evidence group (spec 5.5, H16: the competitor state rides in the contract\'s Evidence group)' },
  { code: 'coverage', severity: 'warning', plain: 'Fewer than half the prompts have demand above zero.', spec: 'warning when coverage is below half the prompts' },
]

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** Present and null. An absent field is missing_field's to report, not the chain's. */
const isNull = (v: unknown) => v === null
const has = (o: Record<string, unknown>, k: string) => k in o && o[k] !== undefined
/** Equal as numbers within float noise, or both null. */
const same = (a: unknown, b: unknown) => {
  if (a === null || b === null) return a === b
  return typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b))
}

/** The code a contract violation is reported under: the group's own rule where spec 10 names one, else missing or contract. */
function codeFor(group: GroupName, v: FieldViolation): string {
  if (group === 'competitors') return 'competitors'
  if (group === 'panel_entries') return 'panel_entry'
  if (group === 'ramp_points') return 'ramp_points'
  if (group === 'match_rows' && v.field === 'matchStatus') return 'match_status'
  if (v.field === 'scenario' || v.field === 'selectedScenario') return 'scenario'
  if (v.field === 'caveat') return 'caveat'
  // Audit finding 4: a null LTV or CPC on a new save is a missing user input, not a broken field.
  if (group === 'user_inputs' && v.rule === 'null') return 'user_inputs'
  return v.rule === 'missing' ? 'missing_field' : 'contract_field'
}

const TOP_LEVEL = ['prospect', 'evidence', 'inputs', 'rates', 'results', 'topics', 'panel', 'caveat', 'suggestedLabel'] as const
const TOPIC_FIELDS = ['topic', 'promptCount', 'visibility', 'demand', 'exposure', 'value'] as const
const OUTPUT_FIELDS = ['finalVisibility', 'visibilityCapped', 'exposure', 'visits', 'customers', 'commercialValue', 'equivalentSearchValue'] as const

/**
 * The gate input for one result, built the same way by Results and by the save action (spec 10): the raw numbers from
 * projectScenario and reportTopics, and the suggested label from showsSuggestedLabel (ruling R12). Evidence or inputs the
 * model refuses leave the results and topics empty, which the gate reports, so this never throws.
 */
export function resultGateInput({ prospect, evidence, inputs, rates, panel, caveat }: Omit<GateInput, 'results' | 'topics' | 'suggestedLabel'>): GateInput {
  let results = {} as GateInput['results']
  let topics: TopicRow[] = []
  try {
    const source = evidence === 'sample' ? SAMPLE_SOURCE : liveReportSource(evidence)
    const { monthlyDemand } = allocateDemand(source.groups, rates)
    results = Object.fromEntries(SCENARIOS.map((s) => [s, projectScenario({
      baseline: source.observed.meanVisibility, monthlyDemand, liftPoints: inputs.lifts[s],
      lifetimeRevenue: inputs.lifetimeRevenue, costPerClick: inputs.costPerClick, rates, horizon: horizonOf(inputs),
    })])) as GateInput['results']
    topics = reportTopics(source, inputs, rates)
  } catch {
    // Reported by runGate (contract_field on the evidence, missing_field on the results), never thrown.
  }
  return { prospect, evidence, inputs, rates, results, topics, panel, caveat, suggestedLabel: showsSuggestedLabel(evidence === 'sample' ? [] : evidence.rows) }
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

  // ---- 0. the input has all its parts. Without them nothing else can be checked, so stop here, never throw ----
  const raw: Record<string, unknown> = isObj(input) ? input : {}
  const shapeOk: Record<(typeof TOP_LEVEL)[number], boolean> = {
    prospect: isObj(raw.prospect), evidence: raw.evidence === 'sample' || isObj(raw.evidence), inputs: isObj(raw.inputs) && isObj(raw.inputs.lifts),
    rates: isObj(raw.rates), results: isObj(raw.results), topics: Array.isArray(raw.topics), panel: Array.isArray(raw.panel),
    caveat: has(raw, 'caveat'), suggestedLabel: typeof raw.suggestedLabel === 'boolean',
  }
  const absent = TOP_LEVEL.filter((k) => !shapeOk[k])
  for (const k of absent) err('missing_field', k)
  if (absent.some((k) => k !== 'caveat')) return out

  const { prospect, evidence, inputs, rates, results, topics, panel, caveat, suggestedLabel } = input
  let source: ReportSource
  let demand: ReturnType<typeof allocateDemand>
  try {
    source = evidence === 'sample' ? SAMPLE_SOURCE : liveReportSource(evidence)
    demand = allocateDemand(source.groups, rates)
  } catch {
    // Evidence the model itself refuses (a malformed row, a shared pool with two volumes). Report it, never throw.
    err('contract_field', 'evidence')
    return out
  }
  const baseline: number | null = source.observed.meanVisibility
  const ltv = inputs.lifetimeRevenue
  const cpc = inputs.costPerClick
  // Read as it is, never corrected: a length the model doesn't offer fails the contract below, and the recount refuses it.
  const horizon = horizonOf(inputs)

  // ---- 1. the typed contract, group by group ----
  check('project_details', {
    project: prospect.project, brand: prospect.brand, domain: prospect.domain, market: prospect.market,
    scenario: inputs.scenario, horizonMonths: horizon, evidenceDate: source.sourcePeriods[0]?.date,
  }, 'project')
  // A UK prospect on U.S. demand would look right and be wrong, so the two are compared, never just each checked alone.
  if (prospect.market !== (evidence === 'sample' ? 'US' : marketOfRegion(evidence.profound.region))) err('market', 'project.market')
  const [peec, profound, ahrefs] = source.sourcePeriods
  check('evidence', {
    promptCount: source.observed.promptCount, zeroCount: source.observed.zeroCount, meanVisibility: source.observed.meanVisibility,
    peecDates: peec?.date, peecEngines: peec?.scope, profoundMonth: profound?.date, ahrefsRetrieval: ahrefs?.date,
  }, 'evidence')
  checkRows('demand_rows', demand.rows.map((row) => ({
    term: row.label, promptCount: row.promptCount, source: row.source ?? 'none', monthlyDemand: row.monthlyDemand,
  })), 'evidence.demand')
  const statusRows = evidence === 'sample' ? [] : evidence.rows
  if (evidence !== 'sample') {
    checkRows('match_rows', evidence.rows.map((row) => ({ profoundTerm: row.profoundTerm, ahrefsKeyword: row.ahrefsKeyword, matchStatus: row.matchStatus })), 'evidence.rows')
    // A term exists only through a kept match (load.ts:88, :104, :109), and every kept match has a status (evidence.ts:104).
    evidence.rows.forEach((row, i) => {
      if ((row.profoundTerm !== null || row.ahrefsKeyword !== null) && row.matchStatus === null) err('match_status', `evidence.rows[${i}].matchStatus`)
    })
    // The contract row holds count and topMeanVisibility as null when the state carries none, so the field checks run on
    // every state. The state's own keys are then checked: observed carries both, the other two carry neither.
    const c: unknown = (evidence as { competitors?: unknown }).competitors
    check('competitors', isObj(c) ? { ...c, count: has(c, 'count') ? c.count : null, topMeanVisibility: has(c, 'topMeanVisibility') ? c.topMeanVisibility : null } : c, 'evidence.competitors')
    if (isObj(c)) {
      const observed = c.status === 'observed'
      if (observed !== has(c, 'count') || observed !== has(c, 'topMeanVisibility') || (observed && c.count === null)) err('competitors', 'evidence.competitors')
      else if (observed && (c.count === 0) !== (c.topMeanVisibility === null)) err('competitors', 'evidence.competitors')
    }
  }
  // The label shows exactly when a row is suggested (ruling R12). The sample has no matches, so never a label.
  if (suggestedLabel !== showsSuggestedLabel(statusRows)) err('suggested_label', 'suggestedLabel')
  check('user_inputs', {
    liftLow: inputs.lifts.Low, liftBase: inputs.lifts.Base, liftHigh: inputs.lifts.High, lifetimeRevenue: ltv, costPerClick: cpc,
  }, 'inputs')
  if (!liftsSchema.safeParse(inputs.lifts).success) err('user_inputs', 'inputs.lifts')
  if (typeof ltv === 'number' && !hasCents(ltv)) err('user_inputs', 'inputs.lifetimeRevenue')
  if (typeof cpc === 'number' && !hasCents(cpc)) err('user_inputs', 'inputs.costPerClick')
  check('fixed_rates', rates, 'rates')
  check('presentation', { selectedScenario: inputs.scenario, caveat }, 'presentation')
  if (typeof caveat === 'string' && caveat.length > 0 && !caveat.trim()) err('caveat', 'presentation.caveat')

  // ---- 2. the panel: classed, sourced, all three groups, and the fixed lines cite Inputs!E16:E19 ----
  checkRows('panel_entries', panel, 'panel')
  panel.forEach((entry, i) => { if (isObj(entry) && typeof entry.source === 'string' && !entry.source.trim()) err('panel_entry', `panel[${i}].source`) })
  const entries = panel.filter(isObj)
  for (const group of PANEL_GROUPS) if (!entries.some((e) => e.group === group)) err('panel_entry', `panel.${group}`)
  const fixedSources = new Set(entries.filter((e) => e.group === 'fixed').map((e) => e.source))
  const rateSources = new Set(Object.values(RATE_SOURCES))
  if (fixedSources.size !== rateSources.size || [...rateSources].some((s) => !fixedSources.has(s))) err('panel_entry', 'panel.fixed.source')

  // ---- 3. per scenario: the contract, projectScenario's null chain and ramp, and a recount ----
  for (const key of Object.keys(results)) if (!(SCENARIOS as readonly string[]).includes(key)) err('contract_field', `results.${key}`)
  for (const s of SCENARIOS) {
    const r: unknown = results[s]
    if (!isObj(r)) { err('missing_field', `results.${s}`); continue }
    const at = (k: string) => `results.${s}.${k}`
    const { ramp, ...o } = r
    check('outputs', o, `results.${s}`)
    if (has(o, 'exposure') && isNull(o.exposure) !== (baseline === null || demand.monthlyDemand === null)) err('null_chain_exposure', at('exposure'))
    if (has(o, 'visits') && has(o, 'exposure') && isNull(o.visits) !== isNull(o.exposure)) err('null_chain_visits', at('visits'))
    if (has(o, 'customers') && has(o, 'visits') && isNull(o.customers) !== isNull(o.visits)) err('null_chain_customers', at('customers'))
    if (has(o, 'commercialValue') && has(o, 'customers') && isNull(o.commercialValue) !== (isNull(o.customers) || ltv === null)) err('null_chain_value', at('commercialValue'))
    if (has(o, 'equivalentSearchValue') && has(o, 'visits') && isNull(o.equivalentSearchValue) !== (isNull(o.visits) || cpc === null)) err('null_chain_search', at('equivalentSearchValue'))

    // The recount. projectScenario refuses a lift or an input out of range, which contract_field already reports.
    let expected: ReturnType<typeof projectScenario> | null = null
    try {
      expected = projectScenario({ baseline, monthlyDemand: demand.monthlyDemand, liftPoints: inputs.lifts[s], lifetimeRevenue: ltv, costPerClick: cpc, rates, horizon })
    } catch { expected = null }
    if (expected) {
      for (const k of OUTPUT_FIELDS) {
        if (!has(o, k)) continue
        const ok = k === 'visibilityCapped' ? o[k] === expected[k] : same(o[k], expected[k])
        if (!ok) err('results_source', at(k))
      }
    }

    if (!Array.isArray(ramp)) { err('ramp_points', at('ramp')); continue }
    checkRows('ramp_points', ramp, at('ramp'))
    if (baseline === null) {
      if (ramp.length !== 0 || o.finalVisibility !== null) err('ramp_points', at('ramp'))
      continue
    }
    if (ramp.length !== horizon + 1) { err('ramp_points', at('ramp')); continue }
    const lift = typeof inputs.lifts[s] === 'number' ? inputs.lifts[s] / 100 : NaN
    ramp.forEach((point: unknown, month) => {
      if (!isObj(point)) return
      const want = Math.min(1, baseline + lift * month / horizon)
      if (point.month !== month || !same(point.visibility, want)) err('ramp_points', `${at('ramp')}[${month}]`)
    })
    const last: unknown = ramp[horizon]
    if (typeof o.finalVisibility !== 'number' || !isObj(last) || !same(o.finalVisibility, last.visibility)) err('ramp_points', at('finalVisibility'))
  }

  // ---- 4. topics: the contract, the null chain (topics.ts:37-45), and a recount against reportTopics ----
  if (topics.length === 0) err('missing_field', 'topics')
  checkRows('topics', topics, 'topics')
  topics.forEach((row, i) => {
    if (!isObj(row)) return
    if (has(row, 'exposure') && has(row, 'demand') && isNull(row.exposure) !== isNull(row.demand)) err('null_chain_exposure', `topics[${i}].exposure`)
    if (has(row, 'value') && has(row, 'exposure') && isNull(row.value) !== (isNull(row.exposure) || ltv === null)) err('null_chain_value', `topics[${i}].value`)
  })
  let expectedTopics: TopicRow[] | null = null
  try { expectedTopics = reportTopics(source, inputs, rates) } catch { expectedTopics = null }
  if (expectedTopics) {
    if (expectedTopics.length !== topics.length) err('topics_source', 'topics')
    topics.forEach((row, i) => {
      const want = expectedTopics?.[i]
      if (!isObj(row) || !want) return
      for (const k of TOPIC_FIELDS) {
        if (!has(row, k)) continue
        const ok = k === 'topic' ? row[k] === want[k] : same(row[k], want[k])
        if (!ok) err('topics_source', `topics[${i}].${k}`)
      }
    })
  }

  // ---- 5. coverage (Summary!B9: prompts with demand above zero over all prompts) ----
  if (demand.positivePrompts * 2 < demand.totalPrompts) warn('coverage', 'evidence.coverage')
  return out
}
