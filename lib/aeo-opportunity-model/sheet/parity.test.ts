import { describe, expect, it } from 'vitest'
import inputsFixture from './fixtures/inputs-2026-12-08.json'
import { MODEL_RATES } from '../model'
import { checkParity, formatResult, formatSummary, GAP_REASONS, ParityInputError, PARITY_RANGES, parityModel, summarizeParity, type ParityValues } from './parity'

// Placeholder workbook values, never the real sheet's. Every expected number is worked out here by hand from the
// placeholders (the workbook's own formulas, written out), not by app code:
// - Rows 5..104. Even rows i carry the Ahrefs term "term k" (k = i % 10, so k is even) at volume 100 * (k + 1); odd rows
//   have no term. Each term is shared by 10 rows, so each row gets 100 * (k + 1) * 0.2 / 10 = 2 * (k + 1).
// - Monthly demand is 20 * (1 + 3 + 5 + 7 + 9) = 500. Coverage is 50 of 100.
// - Rows i < 60 are "Topic A" at 0.5, rows 60..69 "Topic B" at 0.25, the rest have no topic at 0.25. Mean 0.4.
const ROWS = 100
const GROWTH = 0.475
const exposure = (lift: number) =>
  Array.from({ length: 12 }, (_, i) => i + 1).reduce((sum, m) => sum + 500 * (1 + GROWTH) ** (m / 12) * lift * (m / 12), 0)
// Paul review fix 6: the value cells, at a placeholder LTV of 250 and CPC of 2 (Monthly Model!H = G x LTV, I = F x CPC).
const LTV = 250
const CPC = 2
const scenario = (lift: number) => {
  const e = exposure(lift)
  return [0.4 + lift, e, e * 0.064, e * 0.064 * 0.114, e * 0.064 * 0.114 * LTV, e * 0.064 * CPC]
}
// Monthly Model!C17 = SUM(C5:C16), each month SUM(Model Data!Q) x (1 + growth)^(month / 12).
const demand12 = Array.from({ length: 12 }, (_, i) => i + 1).reduce((sum, m) => sum + 500 * (1 + GROWTH) ** (m / 12), 0)
// Topic View D:F. D sums each topic's rows (Topic A 6 x (2+6+10+14+18) = 300, Topic B 50, Uncategorized 150), E is
// D x Base lift x AVERAGE(1..12) / 12, F is E x visit rate x conversion rate x LTV.
const topicRow = (topic: string, count: number, visibility: number, demand: number) => {
  const e = demand * 0.2 * (6.5 / 12)
  return [topic, count, visibility, demand, e, e * 0.064 * 0.114 * LTV]
}
// Inputs rows by label, with numeric LTV and CPC and the Base column (C) filled, so every cell compares.
const inputsRows = (): unknown[][] => [
  ['Visibility lift to target (percentage points)', 0.1, 0.2, 0.3],
  ['Annual AI demand growth', GROWTH, GROWTH, ''],
  ['Ahrefs-to-AI demand factor', 0.2, 0.2, ''],
  ['AI recommendation visit rate', 0.064, 0.064, ''],
  ['AI referral traffic conversion rate', 0.114, 0.114, ''],
  ['Revenue per converted customer ($)', LTV, LTV, ''],
  ['Equivalent search value per visit ($)', CPC, CPC, ''],
]

function sheet(): ParityValues {
  const topic = (i: number) => (i < 60 ? 'Topic A' : i < 70 ? 'Topic B' : '')
  const term = (i: number) => (i % 2 === 0 ? `term ${i % 10}` : '')
  const [low, base, high] = [scenario(0.1), scenario(0.2), scenario(0.3)]
  return {
    topics: Array.from({ length: ROWS }, (_, i) => [topic(i)]),
    visibility: Array.from({ length: ROWS }, (_, i) => [i < 60 ? 0.5 : 0.25]),
    demandInputs: Array.from({ length: ROWS }, (_, i) => ['', '', term(i), i % 2 === 0 ? 100 * ((i % 10) + 1) : '']),
    allocated: Array.from({ length: ROWS }, (_, i) => [i % 2 === 0 ? 2 * ((i % 10) + 1) : 0]),
    summary: [[0.4], [0.5]],
    // D17:W17. D:I Low, J unused here, K:P Base, Q unused, R:W High.
    monthly: [[...low, '', ...base, '', ...high]],
    demand12: [[demand12]],
    topicView: [topicRow('Topic A', 60, 0.5, 300), topicRow('Topic B', 10, 0.25, 50), topicRow('Uncategorized', 30, 0.25, 150)],
    scenarioRates: [],
    inputs: inputsRows(),
  }
}

describe('checkParity', () => {
  it('passes every cell when the app reproduces the workbook: 100 rows, Summary, Monthly Model and Topic View', () => {
    const results = checkParity(sheet())
    // 120 before Paul review fix 6, plus C17, the six value cells and Topic View D5:F7.
    expect(results).toHaveLength(136)
    expect(results.filter((r) => r.status !== 'pass')).toEqual([])
    expect(results.map((r) => r.cell)).toContain("'Model Data'!Q104")
    expect(results.map((r) => r.cell)).toContain("'Monthly Model'!U17")
    for (const cell of ['C17', 'H17', 'I17', 'O17', 'P17', 'V17', 'W17']) expect(results.map((r) => r.cell)).toContain(`'Monthly Model'!${cell}`)
    for (const cell of ['D5', 'E6', 'F7']) expect(results.map((r) => r.cell)).toContain(`'Topic View'!${cell}`)
    expect(summarizeParity(results)).toEqual({ checked: 136, passed: 136, failed: 0, gaps: 0, reasons: [], exitCode: 0 })
  })

  it('a row whose allocated demand differs fails that cell only, with its two numbers', () => {
    const values = sheet()
    values.allocated[2] = [7] // row 7, whose app demand is 2 * (2 + 1) = 6
    const results = checkParity(values)
    expect(results.filter((r) => r.status === 'fail')).toEqual([{ cell: "'Model Data'!Q7", status: 'fail', expected: 7, actual: 6 }])
    expect(summarizeParity(results).exitCode).toBe(1)
  })

  it('Base and High exposure, visits and customers are expected gaps while Inputs!C16:D19 are blank, and fail once filled', () => {
    const values = sheet()
    values.monthly[0][8] = 0 // L17, Base exposure, reads 0 while the sheet's Base rates are blank
    const gap = checkParity(values)
    expect(gap.find((r) => r.cell === "'Monthly Model'!L17")).toMatchObject({ status: 'gap', expected: 0 })
    expect(summarizeParity(gap)).toMatchObject({ failed: 0, gaps: 1, exitCode: 0 })

    values.scenarioRates = [[0.475]]
    const filled = checkParity(values)
    expect(filled.find((r) => r.cell === "'Monthly Model'!L17")).toMatchObject({ status: 'fail' })
    expect(summarizeParity(filled).exitCode).toBe(1)
  })

  it('a Topic View row whose topic the app does not have fails its count and visibility, without naming the topic', () => {
    const values = sheet()
    values.topicView[1] = topicRow('Another topic', 10, 0.25, 50)
    const results = checkParity(values)
    const failed = results.filter((r) => r.status === 'fail')
    expect(failed.map((r) => r.cell)).toEqual(['B6', 'C6', 'D6', 'E6', 'F6', 'A5:A7'].map((c) => `'Topic View'!${c}`))
    expect(results.map(formatResult).join('\n')).not.toContain('Another topic')
    expect(results.map(formatResult).join('\n')).not.toContain('Topic B')
  })

  it('a pass line is the cell alone: never a term, a topic, a visibility or a demand', () => {
    const lines = checkParity(sheet()).map(formatResult)
    expect(lines[0]).toBe("pass 'Model Data'!Q5")
    expect(lines.every((line) => /^pass '[A-Za-z ]+'!(Q\d+|[A-Z]\d+)$/.test(line))).toBe(true)
  })

  it('a fail line names the cell and its two numbers, and a gap line says why it is not counted', () => {
    expect(formatResult({ cell: "'Model Data'!Q7", status: 'fail', expected: 7, actual: 6 })).toBe("FAIL 'Model Data'!Q7 expected=7 actual=6")
    expect(formatResult({ cell: "'Monthly Model'!L17", status: 'gap', expected: 0, actual: null, reason: GAP_REASONS.scenarioRates }))
      .toBe("gap  'Monthly Model'!L17 expected=0 actual=none (Inputs!C16:D19 blank, not counted)")
    expect(formatResult({ cell: "'Monthly Model'!H17", status: 'gap', reason: GAP_REASONS.valueInputs }))
      .toBe("gap  'Monthly Model'!H17 (LTV or CPC in Inputs!B20:B21 not a number, not counted)")
  })

  it('a cell that is not a number stops the run naming the cell, never the value', () => {
    const values = sheet()
    values.visibility[2] = ['private words']
    let err: unknown
    try { checkParity(values) } catch (e) { err = e }
    expect(err).toBeInstanceOf(ParityInputError)
    expect((err as Error).message).toBe("'Model Data'!E7: not a number")
    expect((err as Error).message).not.toContain('private')
  })

  it('a blank expected cell stops the run naming the cell', () => {
    const values = sheet()
    values.allocated[0] = []
    expect(() => checkParity(values)).toThrow("'Model Data'!Q5: blank")
  })

  it('reads the ranges the script names, cell references only', () => {
    expect(PARITY_RANGES).toEqual({
      topics: "'Model Data'!B5:B104",
      visibility: "'Model Data'!E5:E104",
      demandInputs: "'Model Data'!H5:K104",
      allocated: "'Model Data'!Q5:Q104",
      summary: "'Summary'!B8:B9",
      monthly: "'Monthly Model'!D17:W17",
      demand12: "'Monthly Model'!C17",
      topicView: "'Topic View'!A5:F7",
      scenarioRates: "'Inputs'!C16:D19",
      inputs: "'Inputs'!A1:E1000",
    })
  })
})

// Paul review fix 6: the check runs on the sheet's own rates and lifts, checks C17, the value cells and Topic View D:F,
// and says why it can't compare a cell.
describe('checkParity on the sheet\'s own inputs (Paul review fix 6)', () => {
  it('parityModel reads the rates and lifts with the sync\'s own parser, lifts in points', () => {
    const values = { ...sheet(), inputs: JSON.parse(JSON.stringify(inputsFixture)) as unknown[][] }
    const model = parityModel(values)
    expect(model).toEqual({ ok: true, rates: MODEL_RATES, lifts: { Low: 10, Base: 20, High: 30 } })
  })

  it('a sheet whose Inputs do not parse names the problem keys, never the values', () => {
    const rows = JSON.parse(JSON.stringify(inputsFixture)) as unknown[][]
    rows[15] = ['Annual AI demand growth', 'private words', '', '']
    const model = parityModel({ ...sheet(), inputs: rows })
    expect(model).toEqual({ ok: false, keys: ['Annual AI demand growth'] })
    expect(JSON.stringify(model)).not.toContain('private')
  })

  it('sheet rates and lifts different from the built-in ones change the result', () => {
    expect(checkParity(sheet(), { ...MODEL_RATES, annualDemandGrowth: 0.5 }).some((r) => r.status === 'fail')).toBe(true)
    expect(checkParity(sheet(), MODEL_RATES, { Low: 11, Base: 20, High: 30 }).filter((r) => r.status === 'fail').map((r) => r.cell))
      .toEqual(["'Monthly Model'!D17", "'Monthly Model'!E17", "'Monthly Model'!F17", "'Monthly Model'!G17", "'Monthly Model'!H17", "'Monthly Model'!I17"])
  })

  it('C17, the 12-month demand, passes on a matching value and fails on a wrong one', () => {
    expect(checkParity(sheet()).find((r) => r.cell === "'Monthly Model'!C17")).toEqual({ cell: "'Monthly Model'!C17", status: 'pass' })
    const values = sheet()
    values.demand12 = [[demand12 + 1]]
    expect(checkParity(values).find((r) => r.cell === "'Monthly Model'!C17")).toMatchObject({ status: 'fail', expected: demand12 + 1 })
  })

  it('a numeric LTV and CPC compare the value cells, and a wrong one fails', () => {
    const values = sheet()
    values.monthly[0][4] = 1 // H17
    expect(checkParity(values).filter((r) => r.status === 'fail').map((r) => r.cell)).toEqual(["'Monthly Model'!H17"])
  })

  it('a text LTV or CPC makes every value cell a gap with that reason, without reading them', () => {
    const values = sheet()
    // B20 is text, as today. C20 stays filled, so Topic View F is the only Topic View cell the missing LTV affects.
    values.inputs[5] = ['Revenue per converted customer ($)', 'Enter LTV', LTV, '']
    values.monthly[0][4] = '#VALUE!'
    const results = checkParity(values)
    const gaps = results.filter((r) => r.status === 'gap')
    expect(gaps.map((r) => r.cell)).toEqual(['H17', 'I17', 'O17', 'P17', 'V17', 'W17'].map((c) => `'Monthly Model'!${c}`)
      .concat(["'Topic View'!F5", "'Topic View'!F6", "'Topic View'!F7"]))
    expect(gaps.every((r) => r.reason === GAP_REASONS.valueInputs && r.expected === undefined)).toBe(true)
    expect(summarizeParity(results)).toMatchObject({ failed: 0, gaps: 9, reasons: [GAP_REASONS.valueInputs], exitCode: 0 })
  })

  it('Base and High value cells follow the blank-rates gap rule', () => {
    const values = sheet()
    values.inputs = inputsRows().map((row, i) => (i === 0 ? row : [row[0], row[1], '', '']))
    values.monthly[0][11] = 0 // O17
    const results = checkParity(values)
    expect(results.find((r) => r.cell === "'Monthly Model'!O17")).toMatchObject({ status: 'gap', reason: GAP_REASONS.scenarioRates })
  })

  it('a blank Base column (Inputs!C15:C20) makes Topic View D:F gaps with that reason, and they compare once filled', () => {
    const values = sheet()
    values.inputs = inputsRows().map((row, i) => (i === 0 ? row : [row[0], row[1], '', '']))
    values.topicView = values.topicView.map((row) => [...row.slice(0, 3), 0, 0, 0])
    const blank = checkParity(values).filter((r) => r.cell.startsWith("'Topic View'!") && /[DEF]\d/.test(r.cell.slice(-2)))
    expect(blank).toHaveLength(9)
    expect(blank.every((r) => r.status === 'gap' && r.reason === GAP_REASONS.topicBase)).toBe(true)

    values.inputs = inputsRows()
    expect(checkParity(values).filter((r) => r.status === 'fail').map((r) => r.cell))
      .toEqual(['D5', 'E5', 'F5', 'D6', 'E6', 'F6', 'D7', 'E7', 'F7'].map((c) => `'Topic View'!${c}`))
  })

  it('the total line names each distinct reason it did not count', () => {
    expect(formatSummary({ checked: 136, passed: 136, failed: 0, gaps: 0, reasons: [], exitCode: 0 }))
      .toBe('cells: 136 checked, 136 passed, 0 failed, 0 expected gaps')
    expect(formatSummary({ checked: 136, passed: 121, failed: 0, gaps: 15, reasons: [GAP_REASONS.scenarioRates, GAP_REASONS.valueInputs], exitCode: 0 }))
      .toBe('cells: 136 checked, 121 passed, 0 failed, 15 expected gaps, not counted: Inputs!C16:D19 blank | LTV or CPC in Inputs!B20:B21 not a number')
  })
})
