// lib/aeo-opportunity-model/gate.test.ts
// The gate runs on the raw numbers behind a result (spec 10). These tests build a good input from the sample and from a live
// evidence fixture, corrupt it one rule at a time, and assert that exact rule fires. A catalog test fails if a rule has no test.
import { describe, it, expect } from 'vitest'
import { resultGateInput, runGate, GATE_RULES, type GateInput } from './gate'
import { RATE_SOURCES, showsSuggestedLabel, type PanelEntry } from './contract'
import { allocateDemand, horizonOf, HORIZONS, MODEL_RATES, projectScenario, SCENARIOS, type Horizon, type ModelRates, type Scenario } from './model'
import { reportTopics, type Assumptions, type Prospect, type ReportSource } from './presentation'
import { evidenceSchema, liveReportSource, type Evidence } from './evidence'
import { SAMPLE_SOURCE } from './preview-example'

const prospect: Prospect = { project: 'Pilot', brand: 'SecretBrand', domain: 'acme.com', market: 'US' }
const inputs: Assumptions = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5 }
// The caveat under the chart (brief p.4 Caveat-forward, audit finding 6).
const CAVEAT = 'Modeled value at stake, not guaranteed traffic, customers, or revenue.'

const liveEvidence = (over: Partial<Evidence> = {}): Evidence => evidenceSchema.parse({
  version: 2, pitch: { id: 'pitch-1', name: 'Pitch' }, brandName: 'Brand', setupRevision: 1, loadedAt: '2026-12-08T10:00:00.000Z',
  peec: { startDate: '2026-11-01', endDate: '2026-11-30', engines: ['ChatGPT'] },
  profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
  ahrefs: { retrievedAt: '2026-12-08T10:00:00.000Z', units: 10, requests: [] },
  observed: { promptCount: 3, zeroCount: 1, meanVisibility: 0.3, visibleChats: 3, totalChats: 10 },
  competitors: { status: 'observed', count: 2, topMeanVisibility: 0.6 },
  rows: [
    { promptId: 'p1', topic: 'Benefits', visibility: 0.4, profoundTerm: 'protein powder', profoundVolume: 1000, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'checked' },
    { promptId: 'p2', topic: 'Health', visibility: null, profoundTerm: null, profoundVolume: null, ahrefsKeyword: 'whey', ahrefsVolume: 500, ahrefsQueried: true, matchStatus: 'suggested' },
    { promptId: 'p3', topic: null, visibility: 0, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: null },
  ],
  ...over,
})

const panelFor = (): PanelEntry[] => [
  { group: 'observed', label: 'Current AI visibility', value: '30%', source: 'Peec Instant Pitch' },
  { group: 'entered', label: 'Lifetime revenue', value: '$250.00', source: 'You entered' },
  ...(Object.keys(RATE_SOURCES) as (keyof ModelRates)[]).map((rate): PanelEntry => ({ group: 'fixed', label: rate, value: String(MODEL_RATES[rate]), source: RATE_SOURCES[rate] })),
]

// Every input is a fresh copy, so a test that changes one never leaks into the next.
function build(evidence: Evidence | 'sample', shared: Assumptions = inputs): GateInput {
  const assumptions = structuredClone(shared)
  const source: ReportSource = evidence === 'sample' ? SAMPLE_SOURCE : liveReportSource(evidence)
  const { monthlyDemand } = allocateDemand(source.groups, MODEL_RATES)
  const results = Object.fromEntries(SCENARIOS.map((s) => [s, projectScenario({
    baseline: source.observed.meanVisibility, monthlyDemand, liftPoints: assumptions.lifts[s],
    lifetimeRevenue: assumptions.lifetimeRevenue, costPerClick: assumptions.costPerClick, rates: MODEL_RATES, horizon: horizonOf(assumptions),
  })])) as GateInput['results']
  return {
    prospect: { ...prospect }, evidence, inputs: assumptions, rates: { ...MODEL_RATES }, results,
    topics: reportTopics(source, assumptions, MODEL_RATES), panel: panelFor(), caveat: CAVEAT,
    suggestedLabel: showsSuggestedLabel(evidence === 'sample' ? [] : evidence.rows),
  }
}

const sample = () => build('sample')
const live = () => build(liveEvidence())
const sample24 = () => build('sample', { ...inputs, horizonMonths: 24 })
const codes = (g: GateInput) => runGate(g).map((v) => v.code)
const errors = (g: GateInput) => runGate(g).filter((v) => v.severity === 'error')
const anyRecord = (x: unknown) => x as Record<string, unknown>
const liveOnly = (e: GateInput['evidence']): Evidence => { if (e === 'sample') throw new Error('live fixture expected'); return e }

describe('a good input passes', () => {
  it('the sample passes with no error and no warning', () => {
    expect(runGate(sample())).toEqual([])
  })
  it('the live fixture passes with no error and no warning (2 of 3 prompts have demand)', () => {
    expect(runGate(live())).toEqual([])
  })
  it.each(HORIZONS)('%i months passes on the sample and on the live fixture', (horizonMonths) => {
    expect(runGate(build('sample', { ...inputs, horizonMonths }))).toEqual([])
    expect(runGate(build(liveEvidence(), { ...inputs, horizonMonths }))).toEqual([])
  })
  it.each([['GB', 'UK'], ['CA', 'CAN']] as const)('a %s prospect passes on evidence read for %s', (market, region) => {
    const evidence = liveEvidence()
    const g = build({ ...evidence, profound: { ...evidence.profound, region } })
    expect(runGate({ ...g, prospect: { ...g.prospect, market } })).toEqual([])
  })
  it('audit finding 4: a null LTV or CPC is refused as user_inputs, and the numbers stay null, never 0 (Brief p.5)', () => {
    const g = build('sample', { ...inputs, lifetimeRevenue: null, costPerClick: null })
    expect(g.results.Base.commercialValue).toBeNull()
    expect(errors(g)).toEqual([
      { code: 'user_inputs', severity: 'error', where: 'inputs.lifetimeRevenue' },
      { code: 'user_inputs', severity: 'error', where: 'inputs.costPerClick' },
    ])
    expect(errors(build('sample', { ...inputs, costPerClick: null })).map((v) => v.where)).toEqual(['inputs.costPerClick'])
  })
  it('a pitch with no demand at all passes with every value null', () => {
    const none = liveEvidence({ rows: liveEvidence().rows.map((r) => ({ ...r, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, matchStatus: null })) })
    const g = build(none)
    expect(g.results.Base.exposure).toBeNull()
    expect(errors(g)).toEqual([])
  })
  it.each([
    { status: 'none-tracked' }, { status: 'unavailable' }, { status: 'observed', count: 0, topMeanVisibility: null },
    { status: 'observed', count: 2, topMeanVisibility: 0.6 },
  ] as Evidence['competitors'][])('each valid competitor state passes: %j', (competitors) => {
    expect(errors(build(liveEvidence({ competitors })))).toEqual([])
  })
})

type Mut = (g: GateInput) => void
// code -> corruptions; each must make exactly that rule fire.
const MUTATIONS: Record<string, { base: () => GateInput; mutate: Mut }[]> = {
  missing_field: [
    { base: sample, mutate: (g) => { delete anyRecord(g).topics } },
    { base: sample, mutate: (g) => { delete anyRecord(g).panel } },
    { base: sample, mutate: (g) => { delete anyRecord(g).inputs } },
    { base: sample, mutate: (g) => { delete anyRecord(g).prospect } },
    { base: sample, mutate: (g) => { delete anyRecord(g).suggestedLabel } },
    { base: sample, mutate: (g) => { g.topics = [] } },
    { base: sample, mutate: (g) => { delete anyRecord(g.results.Base).visits } },
    { base: sample, mutate: (g) => { delete anyRecord(g.results).High } },
    { base: sample, mutate: (g) => { delete anyRecord(g.prospect).brand } },
    { base: sample, mutate: (g) => { delete anyRecord(g.topics[0]).value } },
  ],
  contract_field: [
    { base: sample, mutate: (g) => { anyRecord(g.results).Medium = g.results.Base } },
    { base: sample, mutate: (g) => { g.results.Base.visits = NaN } },
    { base: sample, mutate: (g) => { g.results.Base.finalVisibility = 1.5 } },
    { base: sample, mutate: (g) => { anyRecord(g.rates).visitRate = '0.064' } },
    { base: sample, mutate: (g) => { g.inputs.lifts.High = 101 } },
    { base: sample, mutate: (g) => { g.topics[0].promptCount = 0 } },
    { base: sample, mutate: (g) => { anyRecord(g.results.Base).surprise = 1 } },
  ],
  null_chain_exposure: [
    { base: sample, mutate: (g) => { g.results.Base.exposure = null } },
    // a pitch with no demand: exposure must be null, never 0
    { base: () => build(liveEvidence({ rows: liveEvidence().rows.map((r) => ({ ...r, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, matchStatus: null })) })), mutate: (g) => { g.results.Low.exposure = 0 } },
    { base: live, mutate: (g) => { g.topics.find((t) => t.demand !== null)!.exposure = null } },
    { base: live, mutate: (g) => { g.topics.find((t) => t.demand === null)!.exposure = 0 } },
  ],
  null_chain_visits: [
    { base: sample, mutate: (g) => { g.results.High.visits = null } },
    { base: () => build(liveEvidence({ rows: liveEvidence().rows.map((r) => ({ ...r, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, matchStatus: null })) })), mutate: (g) => { g.results.Base.visits = 0 } },
  ],
  null_chain_customers: [
    { base: sample, mutate: (g) => { g.results.Low.customers = null } },
    { base: () => build(liveEvidence({ rows: liveEvidence().rows.map((r) => ({ ...r, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, matchStatus: null })) })), mutate: (g) => { g.results.Base.customers = 0 } },
  ],
  null_chain_value: [
    { base: sample, mutate: (g) => { g.results.Base.commercialValue = null } },
    { base: () => build('sample', { ...inputs, lifetimeRevenue: null }), mutate: (g) => { g.results.Base.commercialValue = 0 } },
    { base: () => build('sample', { ...inputs, lifetimeRevenue: null }), mutate: (g) => { g.topics[0].value = 0 } },
    { base: sample, mutate: (g) => { g.topics[0].value = null } },
  ],
  null_chain_search: [
    { base: sample, mutate: (g) => { g.results.Base.equivalentSearchValue = null } },
    { base: () => build('sample', { ...inputs, costPerClick: null }), mutate: (g) => { g.results.High.equivalentSearchValue = 0 } },
  ],
  ramp_points: [
    { base: sample, mutate: (g) => { g.results.Base.ramp.pop() } },
    { base: sample, mutate: (g) => { g.results.Base.ramp[0].visibility = 0 } },
    { base: sample, mutate: (g) => { g.results.High.ramp[12].visibility = 1 } },
    { base: sample, mutate: (g) => { g.results.Base.ramp[3].month = 4 } },
    { base: sample, mutate: (g) => { g.results.Base.finalVisibility = g.results.Base.ramp[11].visibility } },
    // a ramp above 100% is never shown (cap): baseline 0.3 plus a 90 point lift reaches 1 and stops there
    { base: () => build(liveEvidence(), { ...inputs, lifts: { Low: 10, Base: 20, High: 90 } }), mutate: (g) => { g.results.High.ramp[12].visibility = 1.2 } },
    { base: sample24, mutate: (g) => { g.results.Base.ramp.pop() } },
    { base: sample24, mutate: (g) => { g.results.Base.ramp.push({ month: 25, visibility: 1 }) } },
    // a 12 month ramp under a 24 month forecast
    { base: sample24, mutate: (g) => { for (const s of SCENARIOS) g.results[s].ramp = sample().results[s].ramp } },
  ],
  market: [
    // a U.S. prospect on UK evidence, the other way round, and a sample that claims another country
    { base: live, mutate: (g) => { liveOnly(g.evidence).profound.region = 'UK' } },
    { base: live, mutate: (g) => { g.prospect.market = 'GB' } },
    { base: sample, mutate: (g) => { g.prospect.market = 'CA' } },
  ],
  scenario: [
    { base: sample, mutate: (g) => { anyRecord(g.inputs).scenario = 'Medium' } },
  ],
  user_inputs: [
    { base: sample, mutate: (g) => { g.inputs.lifetimeRevenue = null } },
    { base: sample, mutate: (g) => { g.inputs.costPerClick = null } },
    { base: sample, mutate: (g) => { g.inputs.lifts = { Low: 30, Base: 20, High: 10 } } },
    { base: sample, mutate: (g) => { g.inputs.lifetimeRevenue = 10.005 } },
    { base: sample, mutate: (g) => { g.inputs.costPerClick = 1.234 } },
  ],
  panel_entry: [
    { base: sample, mutate: (g) => { g.panel = [] } },
    { base: sample, mutate: (g) => { g.panel = g.panel.filter((e) => e.group !== 'observed') } },
    { base: sample, mutate: (g) => { g.panel = g.panel.filter((e) => e.group !== 'entered') } },
    { base: sample, mutate: (g) => { g.panel.find((e) => e.source === RATE_SOURCES.visitRate)!.source = "Profound's study" } },
    { base: sample, mutate: (g) => { g.panel = g.panel.filter((e) => e.source !== RATE_SOURCES.conversionRate) } },
    { base: sample, mutate: (g) => { g.panel[0].source = '' } },
    { base: sample, mutate: (g) => { g.panel[1].source = '   ' } },
    { base: sample, mutate: (g) => { anyRecord(g.panel[2]).group = 'assumed' } },
    { base: sample, mutate: (g) => { delete anyRecord(g.panel[3]).group } },
  ],
  caveat: [
    { base: sample, mutate: (g) => { g.caveat = '' } },
    { base: sample, mutate: (g) => { g.caveat = '  ' } },
    { base: sample, mutate: (g) => { delete anyRecord(g).caveat } },
  ],
  match_status: [
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence).rows[1]).matchStatus = 'pending' } },
    // a matched row (it has a term) with no status
    { base: live, mutate: (g) => { liveOnly(g.evidence).rows[0].matchStatus = null } },
  ],
  suggested_label: [
    // a suggested row with no label
    { base: live, mutate: (g) => { g.suggestedLabel = false } },
    // a label with no suggested row
    { base: live, mutate: (g) => { liveOnly(g.evidence).rows[1].matchStatus = 'checked'; g.suggestedLabel = true } },
    // the sample has no matches, so never a label
    { base: sample, mutate: (g) => { g.suggestedLabel = true } },
  ],
  topics_source: [
    // a topic with no demand shown as 0 (Topic View!D5 SUMIF gives 0, spec 5.5 says never)
    { base: live, mutate: (g) => { const t = g.topics.find((x) => x.demand === null)!; t.demand = 0; t.exposure = 0; t.value = 0 } },
    // a topic with no observed prompt shown as 0 (Topic View!C5 IFERROR gives 0, spec 5.5 says never)
    { base: live, mutate: (g) => { g.topics.find((x) => x.visibility === null)!.visibility = 0 } },
    { base: live, mutate: (g) => { g.topics[0].promptCount = 99 } },
    { base: live, mutate: (g) => { g.topics.pop() } },
    { base: live, mutate: (g) => { g.topics[0].topic = 'Renamed' } },
    { base: sample, mutate: (g) => { g.topics[0].exposure = g.topics[0].exposure! * 2 } },
  ],
  results_source: [
    { base: sample, mutate: (g) => { g.results.Base.visits = 0; g.results.Base.customers = 0; g.results.Base.commercialValue = 0; g.results.Base.equivalentSearchValue = 0 } },
    { base: sample, mutate: (g) => { g.results.High.visibilityCapped = !g.results.High.visibilityCapped } },
    { base: sample, mutate: (g) => { g.results.Low.exposure = g.results.Low.exposure! * 2 } },
    { base: () => build('sample', { ...inputs, lifetimeRevenue: null }), mutate: (g) => { g.results.Base.commercialValue = 1 } },
  ],
  coverage: [
    { base: () => build(liveEvidence({ rows: liveEvidence().rows.map((r, i) => i === 0 ? r : { ...r, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, matchStatus: null }) })), mutate: () => {} },
  ],
  competitors: [
    { base: live, mutate: (g) => { delete anyRecord(liveOnly(g.evidence)).competitors } },
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence)).competitors = { status: 'observed', count: 2, topMeanVisibility: null } } },
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence)).competitors = { status: 'observed', count: 0, topMeanVisibility: 0.4 } } },
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence)).competitors = { status: 'observed', count: 2, topMeanVisibility: 1.4 } } },
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence)).competitors = { status: 'observed', count: -1, topMeanVisibility: null } } },
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence)).competitors = { status: 'observed', count: 2 } } },
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence)).competitors = { status: 'observed', count: null, topMeanVisibility: 0.4 } } },
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence)).competitors = { status: 'none-tracked', count: 0, topMeanVisibility: null } } },
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence)).competitors = { status: 'unavailable', topMeanVisibility: null } } },
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence)).competitors = { status: 'unavailable', code: 'timeout' } } },
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence)).competitors = { status: 'none' } } },
    { base: live, mutate: (g) => { anyRecord(liveOnly(g.evidence)).competitors = { count: 0, topMeanVisibility: null } } },
  ],
}

describe('every rule fires on the corruption it exists for', () => {
  for (const [code, list] of Object.entries(MUTATIONS)) {
    list.forEach(({ base, mutate }, k) => {
      it(`${code} (${k + 1} of ${list.length})`, () => {
        const g = structuredClone(base())
        mutate(g)
        expect(codes(g), `${code} did not fire`).toContain(code)
      })
    })
  }
})

describe('every rule passes on the sample and on the live fixture', () => {
  for (const rule of GATE_RULES) {
    it(rule.code, () => {
      expect(codes(sample())).not.toContain(rule.code)
      expect(codes(live())).not.toContain(rule.code)
    })
  }
})

describe('it never throws', () => {
  it('an empty input reports every missing part as missing_field', () => {
    const v = runGate({} as GateInput)
    expect(v.map((x) => x.where)).toEqual(['prospect', 'evidence', 'inputs', 'rates', 'results', 'topics', 'panel', 'caveat', 'suggestedLabel'])
    expect(new Set(v.map((x) => x.code))).toEqual(new Set(['missing_field']))
  })
  it('missing topics, panel, inputs or prospect is missing_field, not a crash', () => {
    for (const k of ['topics', 'panel', 'inputs', 'prospect'] as const) {
      const g = sample()
      delete anyRecord(g)[k]
      expect(() => runGate(g), k).not.toThrow()
      expect(runGate(g), k).toContainEqual({ code: 'missing_field', severity: 'error', where: k })
    }
  })
  it('a lift the model refuses is reported, not thrown', () => {
    const g = sample()
    g.inputs.lifts.High = 101
    expect(() => runGate(g)).not.toThrow()
    expect(codes(g)).toContain('contract_field')
  })
  it('evidence the model refuses (two volumes for one shared term) is reported, not thrown', () => {
    const e = liveEvidence()
    const g = build(e)
    liveOnly(g.evidence).rows[1] = { ...e.rows[0], promptId: 'p2', ahrefsKeyword: 'other', profoundVolume: 5 }
    expect(() => runGate(g)).not.toThrow()
    expect(runGate(g)).toContainEqual({ code: 'contract_field', severity: 'error', where: 'evidence' })
  })
})

describe("a length that isn't offered", () => {
  it.each([7, 1e9])('%d is a contract error, and returns at once', (months) => {
    const bad = { ...inputs, horizonMonths: months as Horizon }
    const violation = { code: 'contract_field', severity: 'error', where: 'project.horizonMonths' }
    const { prospect, evidence, rates, panel, caveat } = sample()
    const built = resultGateInput({ prospect, evidence, inputs: bad, rates, panel, caveat })
    expect(built.results).toEqual({})
    expect(runGate(built)).toContainEqual(violation)
    // The gate alone, on numbers someone else built.
    expect(runGate({ ...sample(), inputs: bad })).toContainEqual(violation)
  })
})

describe('where a violation points', () => {
  it('names the scenario and the field', () => {
    const g = sample()
    g.results.High.visits = null
    expect(runGate(g)).toContainEqual({ code: 'null_chain_visits', severity: 'error', where: 'results.High.visits' })
  })
  it('names the topic row', () => {
    const g = live()
    const i = g.topics.findIndex((t) => t.demand !== null)
    g.topics[i].exposure = null
    expect(runGate(g)).toContainEqual({ code: 'null_chain_exposure', severity: 'error', where: `topics[${i}].exposure` })
  })
  it('coverage under half is a warning, never an error', () => {
    const g = MUTATIONS.coverage[0].base()
    expect(runGate(g)).toEqual([{ code: 'coverage', severity: 'warning', where: 'evidence.coverage' }])
  })
  it('a violation never carries a value from the data', () => {
    const g = sample()
    delete anyRecord(g.prospect).project
    g.caveat = ''
    const text = JSON.stringify(runGate(g))
    expect(text).not.toContain('SecretBrand')
    expect(text).not.toContain('acme.com')
    for (const v of runGate(g)) expect(Object.keys(v).sort()).toEqual(['code', 'severity', 'where'])
  })
  it('does not change its input', () => {
    const g = live()
    const before = structuredClone(g)
    runGate(g)
    expect(g).toEqual(before)
  })
})

describe('the catalog', () => {
  it('has a unique code per rule, a severity, a plain sentence and its spec 10 line', () => {
    expect(new Set(GATE_RULES.map((r) => r.code)).size).toBe(GATE_RULES.length)
    for (const r of GATE_RULES) {
      expect(['error', 'warning']).toContain(r.severity)
      expect(r.plain.length).toBeGreaterThan(20)
      expect(r.spec.length).toBeGreaterThan(5)
      expect(`${r.plain} ${r.spec}`).not.toMatch(/[\u2013\u2014]/)
    }
  })
  it('every rule has a mutation here, and every mutation names a rule in the catalog', () => {
    for (const r of GATE_RULES) expect(MUTATIONS[r.code], `${r.code} has no test`).toBeDefined()
    const known = new Set(GATE_RULES.map((r) => r.code))
    for (const code of Object.keys(MUTATIONS)) expect(known.has(code), code).toBe(true)
  })
  it('only coverage is a warning', () => {
    expect(GATE_RULES.filter((r) => r.severity === 'warning').map((r) => r.code)).toEqual(['coverage'])
  })
  it('a rule is emitted with the severity the catalog gives it', () => {
    const sev = new Map(GATE_RULES.map((r) => [r.code, r.severity]))
    for (const [code, list] of Object.entries(MUTATIONS)) {
      const g = structuredClone(list[0].base())
      list[0].mutate(g)
      for (const v of runGate(g).filter((x) => x.code === code)) expect(v.severity, code).toBe(sev.get(code))
    }
  })
  it('the three scenarios are checked', () => {
    for (const s of SCENARIOS as readonly Scenario[]) {
      const g = sample()
      g.results[s].exposure = null
      expect(runGate(g).some((v) => v.where === `results.${s}.exposure`), s).toBe(true)
    }
  })
})

describe('resultGateInput (Task 16: Results and the save build the input this way)', () => {
  it('builds the same input as the hand-built fixture, so the sample and a live result pass', () => {
    for (const evidence of ['sample', liveEvidence()] as const) {
      const hand = build(evidence)
      const built = resultGateInput({ prospect: hand.prospect, evidence, inputs: hand.inputs, rates: hand.rates, panel: hand.panel, caveat: hand.caveat })
      expect(built).toEqual(hand)
      expect(errors(built)).toEqual([])
    }
  })

  it('never throws on evidence the model refuses, and the gate reports it', () => {
    const broken = liveEvidence()
    broken.rows[0].profoundVolume = -1
    const hand = build('sample')
    const built = resultGateInput({ prospect: hand.prospect, evidence: broken, inputs: hand.inputs, rates: hand.rates, panel: hand.panel, caveat: hand.caveat })
    expect(built.topics).toEqual([])
    expect(errors(built).length).toBeGreaterThan(0)
  })
})
