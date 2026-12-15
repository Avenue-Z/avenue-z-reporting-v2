import { describe, expect, it } from 'vitest'
import {
  allocateDemand, baseTopicPriority, DEFAULT_LIFTS, horizonOf, MODEL_RATES, projectScenario, SCENARIOS, type DemandGroup, type Horizon, type Scenario,
} from './model'
import { parseLift, parseMoney } from './inputs'
import { PREVIEW_EXAMPLE } from './preview-example'

function group(label: string, prompts: number, profound: number | null, ahrefs: number | null): DemandGroup {
  return {
    label, promptCount: prompts,
    profound: { keyword: 'Head term', volume: profound }, ahrefs: { keyword: 'Proxy term', volume: ahrefs },
  }
}

// The Renaissance workbook's totals, explained at the test that reconciles them below.
const workbook = { baseline: 0.311845, monthlyDemand: 1652, lifetimeRevenue: 1000, costPerClick: 4 }
const inputs = { baseline: 0.20, monthlyDemand: 1100, liftPoints: 20, lifetimeRevenue: 1000, costPerClick: 4 }

describe('pilot calculation contract', () => {
  it('matches the verified Now Sports forecast across all three scenarios', () => {
    const evidence = allocateDemand(PREVIEW_EXAMPLE.groups, MODEL_RATES)
    expect(evidence).toMatchObject({ totalPrompts: 20, positivePrompts: 20, zeroPrompts: 0, monthlyDemand: 557556 })
    expect(evidence.rows.find((row) => row.label === 'Supplement certification')).toMatchObject({
      source: 'Ahrefs', promptCount: 2, monthlyDemand: 220, demandPerPrompt: 110,
    })
    expect(evidence.rows.filter((row) => row.source === 'Profound').reduce((sum, row) => sum + row.promptCount, 0)).toBe(18)

    const expected = [
      [0.2438610655, 476794.75, 30514.86, 3478.69],
      [0.3438610655, 953589.49, 61029.73, 6957.39],
      [0.4438610655, 1430384.24, 91544.59, 10436.08],
    ]
    SCENARIOS.forEach((scenario, i) => {
      const result = projectScenario({ ...inputs, baseline: PREVIEW_EXAMPLE.observed.meanVisibility, monthlyDemand: evidence.monthlyDemand,
        liftPoints: DEFAULT_LIFTS[scenario], lifetimeRevenue: null, costPerClick: null, rates: MODEL_RATES, horizon: 12 })
      expect(result.ramp).toHaveLength(13)
      expect(result.ramp[0]).toEqual({ month: 0, visibility: PREVIEW_EXAMPLE.observed.meanVisibility })
      expect(result.finalVisibility).toBeCloseTo(expected[i][0], 9)
      expect(result.exposure).toBeCloseTo(expected[i][1], 2)
      expect(result.visits).toBeCloseTo(expected[i][2], 2)
      expect(result.customers).toBeCloseTo(expected[i][3], 2)
      expect(result.commercialValue).toBeNull()
    })
  })

  // The AEO Opportunity Model workbook's Renaissance demo, as totals only (no prompt text): the average of
  // Model Data!E5:E104 and the sum of Model Data!Q5:Q104, the allocated Low demand after the 20% Ahrefs factor.
  // Low reconciles to the workbook's own Monthly Model row 17. Base and High read blank rate cells there (C16:D21),
  // so they reconcile to the same formulas with the shared rates, as the plan worked out
  // (docs/superpowers/plans/2026-12-03-aeo-opportunity-model-tool.md, "Renaissance workbook diagnostic").
  // $1,000 LTV and $4 CPC are illustrative: the workbook holds instruction text in both cells.
  it('reconciles to the Renaissance workbook across all three scenarios', () => {
    const low = projectScenario({ ...workbook, liftPoints: DEFAULT_LIFTS.Low, rates: MODEL_RATES, horizon: 12 })
    expect(low.finalVisibility).toBeCloseTo(0.411845, 9)
    expect(low.exposure).toBeCloseTo(1412.7099690529185, 9)
    expect(low.visits).toBeCloseTo(90.41343801938677, 9)
    expect(low.customers).toBeCloseTo(10.307131934210094, 9)

    const expected = { Low: [10307.13, 361.65], Base: [20614.26, 723.31], High: [30921.40, 1084.96] }
    SCENARIOS.forEach((scenario) => {
      const result = projectScenario({ ...workbook, liftPoints: DEFAULT_LIFTS[scenario], rates: MODEL_RATES, horizon: 12 })
      expect(result.commercialValue).toBeCloseTo(expected[scenario][0], 2)
      expect(result.equivalentSearchValue).toBeCloseTo(expected[scenario][1], 2)
    })
  })

  it("an Ahrefs-only row's demand is volume x 0.2", () => {
    const row = { label: 'A', promptCount: 1, profound: { keyword: '', volume: null }, ahrefs: { keyword: 'protein powder', volume: 1000 } }
    expect(allocateDemand([row], MODEL_RATES).monthlyDemand).toBe(200)
  })

  it('counts shared terms once and separates measured zero, fallback, and missing evidence', () => {
    const zero = { ...group('C', 1, 0, 190), profound: { keyword: 'Zero term', volume: 0 } }
    const evidence = allocateDemand([group('A', 1, 1000, 20), group('A shared', 1, 1000, 40), group('B', 2, null, 500), zero, group('D', 1, null, null)], MODEL_RATES)
    expect(evidence).toMatchObject({ totalPrompts: 6, positivePrompts: 4, zeroPrompts: 1, monthlyDemand: 1100 })
    expect(evidence.rows.map((row) => [row.source, row.monthlyDemand])).toEqual([
      ['Profound', 500], ['Profound', 500], ['Ahrefs', 100], ['Profound', 0], [null, null],
    ])
    expect(allocateDemand([group('Absent', 1, null, null)], MODEL_RATES).monthlyDemand).toBeNull()
    expect(allocateDemand([group('Zero', 1, 0, null)], MODEL_RATES).monthlyDemand).toBe(0)
    expect(() => allocateDemand([group('A', 1, 1000, null), group('Conflict', 1, 1, null)], MODEL_RATES)).toThrow(/conflicting/)
    expect(() => allocateDemand([group('Bad', 1, -1, 500)], MODEL_RATES)).toThrow(/non-negative/)
  })

  it('matches the synthetic Base case and computes each monetary output independently', () => {
    const model = projectScenario({ ...inputs, rates: MODEL_RATES, horizon: 12 })
    expect(model.exposure).toBeCloseTo(1881.33, 2)
    expect(model.commercialValue).toBeCloseTo(13726.20, 2)
    expect(model.equivalentSearchValue).toBeCloseTo(481.62, 2)
    expect(projectScenario({ ...inputs, lifetimeRevenue: null, rates: MODEL_RATES, horizon: 12 }).equivalentSearchValue).toBeCloseTo(481.62, 2)
    expect(projectScenario({ ...inputs, lifetimeRevenue: null, rates: MODEL_RATES, horizon: 12 }).commercialValue).toBeNull()
    expect(projectScenario({ ...inputs, costPerClick: 0, rates: MODEL_RATES, horizon: 12 }).equivalentSearchValue).toBe(0)
    expect(projectScenario({ ...inputs, monthlyDemand: null, rates: MODEL_RATES, horizon: 12 }).exposure).toBeNull()
    expect(projectScenario({ ...inputs, baseline: null, rates: MODEL_RATES, horizon: 12 }).finalVisibility).toBeNull()
  })

  it('caps visibility at 100%, keeps zero lift flat, and uses the verified Base topic shortcut', () => {
    const capped = projectScenario({ ...inputs, baseline: 0.8, liftPoints: 60, rates: MODEL_RATES, horizon: 12 })
    expect(capped.finalVisibility).toBe(1)
    expect(capped.visibilityCapped).toBe(true)
    expect(capped.ramp.every((point) => point.visibility <= 1)).toBe(true)
    expect(projectScenario({ ...inputs, liftPoints: 0, rates: MODEL_RATES, horizon: 12 })).toMatchObject({ exposure: 0, visits: 0, customers: 0 })
    expect(baseTopicPriority(1000, 20, 12)).toBeCloseTo(108.333333, 5)
    expect(baseTopicPriority(null, 20, 12)).toBeNull()
  })
})

describe('preview numeric fields', () => {
  it('accepts decimal points and rejects invalid or out-of-range lift', () => {
    expect(['0', '100', ' .5 ', '20.5'].map(parseLift)).toEqual([0, 100, 0.5, 20.5])
    expect(['', '-1', '101', '20%', '1e2', 'Infinity'].map(parseLift)).toEqual(Array(6).fill(null))
  })

  it('keeps blank, zero and invalid monetary inputs distinct', () => {
    expect(['', '$0.00', ' $1,000.25 ', '.35', '0.001', '-1', '1,00', '1e3', '999999999999999999'].map(parseMoney))
      .toEqual([null, 0, 1000.25, 0.35, undefined, undefined, undefined, undefined, undefined])
  })
})

describe('rates argument', () => {
  it('uses the rates it is given', () => {
    const base = { baseline: 0.311845, monthlyDemand: 1652, liftPoints: 10, lifetimeRevenue: 1000, costPerClick: 4 }
    const builtIn = projectScenario({ ...base, rates: MODEL_RATES, horizon: 12 })
    expect(builtIn.customers).toBeCloseTo(10.307131934210094, 9)
    const doubled = projectScenario({ ...base, rates: { ...MODEL_RATES, visitRate: 0.128 }, horizon: 12 })
    expect(doubled.visits).toBeCloseTo(builtIn.visits! * 2, 9)
    expect(allocateDemand([group('B', 1, null, 500)], { ...MODEL_RATES, ahrefsDemandFactor: 0.5 }).monthlyDemand).toBe(250)
  })

  it('moves a result when only the growth rate or only the conversion rate changes', () => {
    const base = { baseline: 0.311845, monthlyDemand: 1652, liftPoints: 10, lifetimeRevenue: 1000, costPerClick: 4 }
    const builtIn = projectScenario({ ...base, rates: MODEL_RATES, horizon: 12 })
    const grown = projectScenario({ ...base, rates: { ...MODEL_RATES, annualDemandGrowth: 0.9 }, horizon: 12 })
    expect(grown.exposure).toBeGreaterThan(builtIn.exposure!)
    expect(grown.customers).toBeGreaterThan(builtIn.customers!)
    const converted = projectScenario({ ...base, rates: { ...MODEL_RATES, conversionRate: 0.228 }, horizon: 12 })
    expect(converted.visits).toBe(builtIn.visits)
    expect(converted.customers).toBeCloseTo(builtIn.customers! * 2, 9)
    expect(converted.commercialValue).toBeCloseTo(builtIn.commercialValue! * 2, 6)
  })
})

// Worked out in Python, apart from the app (docs/superpowers/specs/2026-12-15-aeo-opportunity-horizon-market-design.md, 3.2).
const REFERENCE: [Horizon, Scenario, number, number, number, number, number][] = [
  // months, scenario, exposure, visits, customers, commercial value, search value
  [6, 'Low', 666.09, 42.63, 4.86, 4859.78, 170.52], [6, 'Base', 1332.18, 85.26, 9.72, 9719.57, 341.04], [6, 'High', 1998.27, 127.89, 14.58, 14579.35, 511.56],
  [12, 'Low', 1412.71, 90.41, 10.31, 10307.13, 361.65], [12, 'Base', 2825.42, 180.83, 20.61, 20614.26, 723.31], [12, 'High', 4238.13, 271.24, 30.92, 30921.40, 1084.96],
  [18, 'Low', 2362.65, 151.21, 17.24, 17237.86, 604.84], [18, 'Base', 4725.29, 302.42, 34.48, 34475.72, 1209.67], [18, 'High', 7087.94, 453.63, 51.71, 51713.58, 1814.51],
  [24, 'Low', 3564.13, 228.10, 26.00, 26003.93, 912.42], [24, 'Base', 7128.27, 456.21, 52.01, 52007.85, 1824.84], [24, 'High', 10692.40, 684.31, 78.01, 78011.78, 2737.26],
]

describe('forecast length', () => {
  it.each(REFERENCE)('%i months, %s: matches the separate calculation', (horizon, scenario, exposure, visits, customers, value, search) => {
    const r = projectScenario({ ...workbook, liftPoints: DEFAULT_LIFTS[scenario], rates: MODEL_RATES, horizon })
    expect(r.ramp).toHaveLength(horizon + 1)
    expect(r.ramp.at(-1)?.month).toBe(horizon)
    expect(r.finalVisibility).toBeCloseTo(workbook.baseline + DEFAULT_LIFTS[scenario] / 100, 9)
    expect([r.exposure, r.visits, r.customers, r.commercialValue, r.equivalentSearchValue].map((n) => n!.toFixed(2)))
      .toEqual([exposure, visits, customers, value, search].map((n) => n.toFixed(2)))
  })

  it.each([[6, 0.583333], [12, 0.541667], [18, 0.527778], [24, 0.520833]] as const)('%i months: the topic factor is %f', (horizon, factor) => {
    expect(baseTopicPriority(1000, 100, horizon)).toBeCloseTo(1000 * factor, 2)
  })

  it('a lift that reaches 100% early stays there to the last month', () => {
    const r = projectScenario({ ...workbook, baseline: 0.8, liftPoints: 60, rates: MODEL_RATES, horizon: 24 })
    expect(r.ramp[7].visibility).toBeLessThan(1)
    expect(r.ramp.slice(9).every((point) => point.visibility === 1)).toBe(true)
    expect(r.visibilityCapped).toBe(true)
  })

  it.each([0, 7, 12.5, 36, 1e9, NaN])('refuses a length of %s before building anything', (horizon) => {
    expect(() => projectScenario({ ...workbook, liftPoints: 20, rates: MODEL_RATES, horizon: horizon as Horizon })).toThrow('Forecast length')
    expect(() => baseTopicPriority(1, 1, horizon as Horizon)).toThrow('Forecast length')
  })

  it('no inputs, or no length on them, is 12 months', () => {
    expect([horizonOf(null), horizonOf({}), horizonOf({ horizonMonths: 24 })]).toEqual([12, 12, 24])
  })
})
