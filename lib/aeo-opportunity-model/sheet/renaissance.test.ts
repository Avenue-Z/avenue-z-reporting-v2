import { describe, expect, it } from 'vitest'
import { allocateDemand, DEFAULT_LIFTS, MODEL_RATES, projectScenario, SCENARIOS, type Scenario } from '../model'
import { PREVIEW_EXAMPLE } from '../preview-example'
import structure from './structure.json'
import { calculate, denormalizeFormula, type WorkbookCells } from './workbook'

// Brief p.5, priorities 3 and 4, and issue 711: the corrected workbook. Today's workbook leaves its Base and High rate
// cells blank (Inputs!C16:D19) and holds instruction text in LTV and CPC (Inputs!B20:D21), so its Base and High totals
// read 0 and #VALUE!. Here the workbook's own formulas, pinned word for word in structure.json, are worked out with those
// cells filled. So every expected number comes from the sheet's formulas and not from the app's code.
// scripts/aeo-model-sheet-parity.mts --corrected does the same on the live workbook, row by row.
//
// The four rates are the sheet's own. LTV 1,000 and CPC 4 are illustrative until the team agrees them (issue 711).

const LTV = 1000
const CPC = 4
const COLUMN: Record<Scenario, string> = { Low: 'B', Base: 'C', High: 'D' }
const FIRST = { Low: 'D', Base: 'K', High: 'R' } as const // Monthly Model: visibility, exposure, visits, customers, values
const formulas = structure.formulas as Record<string, string[]>

/** The Inputs tab with the blank cells filled: each rate on every scenario, as the brief asks (one set of fixed rates). */
function inputs(): WorkbookCells {
  const cells: WorkbookCells = { 'Inputs!B9': 12 }
  for (const scenario of SCENARIOS) {
    const c = COLUMN[scenario]
    cells[`Inputs!${c}15`] = DEFAULT_LIFTS[scenario] / 100
    cells[`Inputs!${c}16`] = MODEL_RATES.annualDemandGrowth
    cells[`Inputs!${c}17`] = MODEL_RATES.ahrefsDemandFactor
    cells[`Inputs!${c}18`] = MODEL_RATES.visitRate
    cells[`Inputs!${c}19`] = MODEL_RATES.conversionRate
    cells[`Inputs!${c}20`] = LTV
    cells[`Inputs!${c}21`] = CPC
  }
  return cells
}

/** Monthly Model!B5:W17 from the pins: one formula for months 1 to 12 and one for the total row. */
function monthlyModel(): WorkbookCells {
  const cells: WorkbookCells = {}
  for (let month = 1; month <= 12; month++) cells[`Monthly Model!B${4 + month}`] = month
  for (const column of 'CDEFGHIJKLMNOPQRSTUVW') {
    const pinned = formulas[`Monthly Model!${column}`]
    // Exactly two, the body's and the total's. The total row is the one that reads only the rows above it.
    expect(pinned, column).toHaveLength(2)
    const total = pinned.find((f) => /^=(SUM\()?R\[-/.test(f))!
    const body = pinned.find((f) => f !== total)!
    for (let row = 5; row <= 16; row++) cells[`Monthly Model!${column}${row}`] = denormalizeFormula(body, row, column)
    cells[`Monthly Model!${column}17`] = denormalizeFormula(total, 17, column)
  }
  return cells
}

const totals = (read: ReturnType<typeof calculate>, scenario: Scenario) =>
  Array.from({ length: 6 }, (_, i) => read(`Monthly Model!${String.fromCharCode(FIRST[scenario].charCodeAt(0) + i)}17`))

const ours = (baseline: number, monthlyDemand: number, scenario: Scenario) => {
  const p = projectScenario({ baseline, monthlyDemand, liftPoints: DEFAULT_LIFTS[scenario], lifetimeRevenue: LTV, costPerClick: CPC, rates: MODEL_RATES, horizon: 12 })
  return [p.finalVisibility, p.exposure, p.visits, p.customers, p.commercialValue, p.equivalentSearchValue]
}

function expectClose(sheet: unknown[], app: (number | null)[], label: string) {
  sheet.forEach((value, i) => {
    expect(typeof value, `${label} ${i}`).toBe('number')
    expect(Math.abs((value as number) - app[i]!) / Math.max(1, Math.abs(value as number)), `${label} ${i}`).toBeLessThan(1e-9)
  })
}

describe('the corrected Renaissance workbook', () => {
  // The workbook's totals only, as in model.test.ts: AVERAGE(Model Data!E5:E104) and SUM(Model Data!Q5:Q104).
  // With one Ahrefs factor for every scenario, the Base and High demand columns (R, S) add up to the same total as Q.
  const baseline = 0.311845
  const demand = 1652
  const read = calculate({
    ...inputs(), ...monthlyModel(),
    'Model Data!E5': baseline, 'Model Data!Q5': demand, 'Model Data!R5': demand, 'Model Data!S5': demand,
  })

  it.each(SCENARIOS)("%s: the sheet's own formulas give the app's six totals", (scenario) => {
    expectClose(totals(read, scenario), ours(baseline, demand, scenario), scenario)
  })

  it('gives the figures of the walkthrough, so neither side can drift with the other', () => {
    const shown = Object.fromEntries(SCENARIOS.map((s) => [s, totals(read, s).map((v) => Math.round((v as number) * 100) / 100)]))
    expect(shown).toEqual({
      Low: [0.41, 1412.71, 90.41, 10.31, 10307.13, 361.65],
      Base: [0.51, 2825.42, 180.83, 20.61, 20614.26, 723.31],
      High: [0.61, 4238.13, 271.24, 30.92, 30921.4, 1084.96],
    })
  })
})

describe('a second brand, Now Sports (the built-in sample)', () => {
  it('row by row, from the typed evidence through Model Data to the totals', () => {
    const cells: WorkbookCells = { ...inputs(), ...monthlyModel() }
    let row = 5
    PREVIEW_EXAMPLE.groups.forEach((group, g) => {
      if (group.profound.volume !== null) {
        cells[`Profound Demand!A${5 + g}`] = group.profound.keyword
        cells[`Profound Demand!B${5 + g}`] = group.profound.volume
      }
      for (let i = 0; i < group.promptCount; i++, row++) {
        cells[`Peec Snapshot!A${row}`] = `prompt-${row}`
        cells[`Peec Snapshot!E${row}`] = PREVIEW_EXAMPLE.observed.meanVisibility
        // An analyst leaves the head term blank when Profound has none, so the row falls back to Ahrefs.
        if (group.profound.volume !== null) cells[`Model Data!H${row}`] = group.profound.keyword
        cells[`Ahrefs Context!A${row}`] = `prompt-${row}`
        cells[`Ahrefs Context!C${row}`] = group.ahrefs.keyword
        cells[`Ahrefs Context!D${row}`] = group.ahrefs.volume
      }
    })
    for (const column of 'ABCDEFGIJKLMNOPQRS') {
      const [formula, ...others] = formulas[`Model Data!${column}`]
      expect(others, column).toEqual([])
      for (let r = 5; r <= 104; r++) cells[`Model Data!${column}${r}`] = denormalizeFormula(formula, r, column)
    }
    const read = calculate(cells)
    const { monthlyDemand } = allocateDemand(PREVIEW_EXAMPLE.groups, MODEL_RATES)
    for (const scenario of SCENARIOS) {
      expectClose(totals(read, scenario), ours(PREVIEW_EXAMPLE.observed.meanVisibility, monthlyDemand!, scenario), scenario)
    }
  })
})
