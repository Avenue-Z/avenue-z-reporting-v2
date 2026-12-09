import { describe, expect, it } from 'vitest'
import { checkParity, formatResult, ParityInputError, PARITY_RANGES, summarizeParity, type ParityValues } from './parity'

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
const scenario = (lift: number) => {
  const e = exposure(lift)
  return [0.4 + lift, e, e * 0.064, e * 0.064 * 0.114]
}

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
    // D17:U17. D:G Low, H:J unused here, K:N Base, O:Q unused, R:U High.
    monthly: [[...low, '', '', '', ...base, '', '', '', ...high]],
    topicView: [['Topic A', 60, 0.5], ['Topic B', 10, 0.25], ['Uncategorized', 30, 0.25]],
    scenarioRates: [],
  }
}

describe('checkParity', () => {
  it('passes every cell when the app reproduces the workbook: 100 rows, Summary, Monthly Model and Topic View', () => {
    const results = checkParity(sheet())
    expect(results).toHaveLength(120)
    expect(results.filter((r) => r.status !== 'pass')).toEqual([])
    expect(results.map((r) => r.cell)).toContain("'Model Data'!Q104")
    expect(results.map((r) => r.cell)).toContain("'Monthly Model'!U17")
    expect(summarizeParity(results)).toEqual({ checked: 120, passed: 120, failed: 0, gaps: 0, exitCode: 0 })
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
    values.topicView[1] = ['Another topic', 10, 0.25]
    const results = checkParity(values)
    const failed = results.filter((r) => r.status === 'fail')
    expect(failed.map((r) => r.cell)).toEqual(["'Topic View'!B6", "'Topic View'!C6", "'Topic View'!A5:A7"])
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
    expect(formatResult({ cell: "'Monthly Model'!L17", status: 'gap', expected: 0, actual: null }))
      .toBe("gap  'Monthly Model'!L17 expected=0 actual=none (Inputs!C16:D19 blank, not counted)")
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
      monthly: "'Monthly Model'!D17:U17",
      topicView: "'Topic View'!A5:C7",
      scenarioRates: "'Inputs'!C16:D19",
    })
  })
})
