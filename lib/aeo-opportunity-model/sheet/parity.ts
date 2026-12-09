import { evidenceSchema, liveReportSource, type EvidenceRow } from '../evidence'
import { allocateDemand, DEFAULT_LIFTS, MODEL_RATES, projectScenario, type ModelRates, type Scenario } from '../model'
import { reportTopics } from '../presentation'

// Audit finding 8 (c): does the app reproduce the model workbook? This module holds cell references only, never a figure.
// scripts/aeo-model-sheet-parity.mts reads the ranges below read-only, and this runs the rows through the app's own code
// (liveReportSource, allocateDemand, projectScenario, reportTopics, with MODEL_RATES and DEFAULT_LIFTS) and compares each
// expected cell. Results carry a cell reference, and numbers only for a cell that does not match: never a term, a topic
// name or a row's visibility, because the script's output can end up in a log.

export const PARITY_RANGES = {
  topics: "'Model Data'!B5:B104", // Topic
  visibility: "'Model Data'!E5:E104", // Peec Current Visibility
  demandInputs: "'Model Data'!H5:K104", // Profound Head Term, Profound Monthly Demand, Ahrefs Proxy Term, Ahrefs Monthly Volume
  allocated: "'Model Data'!Q5:Q104", // Low AI Demand: the row's share of its demand pool, Ahrefs at the 20% factor
  summary: "'Summary'!B8:B9", // Average Peec visibility, Demand coverage
  monthly: "'Monthly Model'!D17:U17", // 12-month totals: Low D:G, Base K:N, High R:U
  topicView: "'Topic View'!A5:C7", // Topic, Prompt Count, Current Visibility
  scenarioRates: "'Inputs'!C16:D19", // the Base and High rate columns, blank in today's workbook
} as const

export type ParityValues = { -readonly [K in keyof typeof PARITY_RANGES]: unknown[][] }
export type ParityResult = { cell: string; status: 'pass' | 'fail' | 'gap'; expected?: number; actual?: number | null }

const FIRST_ROW = 5
const ROWS = 100
const TOLERANCE = 1e-9

/** A cell the run cannot use. The message is the cell and the reason, never the cell's value. */
export class ParityInputError extends Error {
  constructor(cell: string, reason: 'blank' | 'not a number') {
    super(`${cell}: ${reason}`)
    this.name = 'ParityInputError'
  }
}

const tab = (range: string) => range.slice(0, range.indexOf('!'))
const at = (rows: unknown[][], r: number, c: number): unknown => rows[r]?.[c] ?? ''
const isBlank = (v: unknown) => v === '' || v === null || v === undefined

function numberOrNull(v: unknown, cell: string): number | null {
  if (isBlank(v)) return null
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new ParityInputError(cell, 'not a number')
  return v
}
function required(v: unknown, cell: string): number {
  const n = numberOrNull(v, cell)
  if (n === null) throw new ParityInputError(cell, 'blank')
  return n
}
const textOrNull = (v: unknown) => (isBlank(v) ? null : String(v).trim() || null)
const close = (expected: number, actual: number | null) => actual !== null && Math.abs(expected - actual) <= TOLERANCE * Math.max(1, Math.abs(expected))

function compare(cell: string, expected: number, actual: number | null, gap = false): ParityResult {
  if (close(expected, actual)) return { cell, status: 'pass' }
  return { cell, status: gap ? 'gap' : 'fail', expected, actual }
}

export function checkParity(values: ParityValues, rates: ModelRates = MODEL_RATES, lifts: Record<Scenario, number> = DEFAULT_LIFTS): ParityResult[] {
  const model = (column: string, i: number) => `'Model Data'!${column}${FIRST_ROW + i}`
  const rows: EvidenceRow[] = Array.from({ length: ROWS }, (_, i) => {
    const profoundTerm = textOrNull(at(values.demandInputs, i, 0))
    const ahrefsKeyword = textOrNull(at(values.demandInputs, i, 2))
    return {
      promptId: `row-${String(FIRST_ROW + i).padStart(3, '0')}`,
      topic: textOrNull(at(values.topics, i, 0)),
      visibility: numberOrNull(at(values.visibility, i, 0), model('E', i)),
      profoundTerm,
      profoundVolume: numberOrNull(at(values.demandInputs, i, 1), model('I', i)),
      ahrefsKeyword,
      ahrefsVolume: numberOrNull(at(values.demandInputs, i, 3), model('K', i)),
      ahrefsQueried: ahrefsKeyword !== null,
      matchStatus: profoundTerm !== null || ahrefsKeyword !== null ? 'checked' : null,
    }
  })
  const expectedQ = rows.map((_, i) => required(at(values.allocated, i, 0), model('Q', i)))

  // The observed mean, taken the way readPeecVisibility takes it (vendors/peec.ts:198): over the prompts Peec observed.
  const observed = rows.flatMap((row) => (row.visibility === null ? [] : [row.visibility]))
  const evidence = evidenceSchema.parse({
    version: 2, pitch: { id: 'workbook-parity', name: 'Workbook parity' }, brandName: 'Workbook parity', setupRevision: 1,
    loadedAt: '1970-01-01T00:00:00Z', peec: { startDate: '1970-01-01', endDate: '1970-01-01', engines: [] },
    profound: { month: '1970-01', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
    ahrefs: { retrievedAt: null, units: null, requests: [] },
    observed: {
      promptCount: observed.length, zeroCount: observed.filter((v) => v === 0).length,
      meanVisibility: observed.length ? observed.reduce((sum, v) => sum + v, 0) / observed.length : 0, visibleChats: 0, totalChats: 0,
    },
    competitors: { status: 'none-tracked' },
    rows,
  })
  const source = liveReportSource(evidence)
  const demand = allocateDemand(source.groups, rates)
  const results: ParityResult[] = []

  // Each row's demand. The workbook writes 0 for a prompt with no demand source, where the app keeps it missing (audit
  // finding 3), so a missing app value is compared as 0.
  for (const [i, prompt] of (source.prompts ?? []).entries()) {
    const actual = prompt.group === null ? null : demand.rows[prompt.group]?.demandPerPrompt ?? null
    results.push(compare(model('Q', i), expectedQ[i], actual ?? 0))
  }

  const summary = (row: number) => `${tab(PARITY_RANGES.summary)}!B${8 + row}`
  results.push(compare(summary(0), required(at(values.summary, 0, 0), summary(0)), evidence.observed.meanVisibility))
  results.push(compare(summary(1), required(at(values.summary, 1, 0), summary(1)),
    demand.totalPrompts ? demand.positivePrompts / demand.totalPrompts : null))

  // Monthly Model row 17, from column D. C17 (the 12-month demand) is not checked: projectScenario does not return it.
  // Base and High exposure, visits and customers (L:N, S:U) read 0 while the workbook's Base and High rates, Inputs!C16:D19,
  // are blank, and the app uses the Inputs!B16:B19 rates for every scenario. Until those cells are filled, a mismatch there
  // is an expected gap in the sheet, reported but left out of the exit code.
  const ratesBlank = [0, 1, 2, 3].every((r) => [0, 1].every((c) => isBlank(at(values.scenarioRates, r, c))))
  const columns: Record<Scenario, string> = { Low: 'D', Base: 'K', High: 'R' }
  for (const scenario of ['Low', 'Base', 'High'] as const) {
    const p = projectScenario({
      baseline: evidence.observed.meanVisibility, monthlyDemand: demand.monthlyDemand, liftPoints: lifts[scenario],
      lifetimeRevenue: null, costPerClick: null, rates,
    })
    const start = columns[scenario].charCodeAt(0)
    const actuals = [p.finalVisibility, p.exposure, p.visits, p.customers]
    actuals.forEach((actual, k) => {
      const column = String.fromCharCode(start + k)
      const cell = `${tab(PARITY_RANGES.monthly)}!${column}17`
      const expected = required(at(values.monthly, 0, start - 'D'.charCodeAt(0) + k), cell)
      results.push(compare(cell, expected, actual, scenario !== 'Low' && k > 0 && ratesBlank))
    })
  }

  // Topic View rows 5 to 7, matched to the app's topic rows by label. Labels are compared, never printed.
  const topics = reportTopics(source, null, rates)
  const byLabel = new Map(topics.map((row) => [row.topic, row]))
  const sheetLabels = new Set<string>()
  for (let r = 0; r < 3; r++) {
    const label = textOrNull(at(values.topicView, r, 0))
    if (label === null) throw new ParityInputError(`'Topic View'!A${FIRST_ROW + r}`, 'blank')
    sheetLabels.add(label)
    const row = byLabel.get(label)
    const countCell = `'Topic View'!B${FIRST_ROW + r}`
    const visibilityCell = `'Topic View'!C${FIRST_ROW + r}`
    results.push(compare(countCell, required(at(values.topicView, r, 1), countCell), row?.promptCount ?? null))
    results.push(compare(visibilityCell, required(at(values.topicView, r, 2), visibilityCell), row?.visibility ?? null))
  }
  const extra = topics.filter((row) => !sheetLabels.has(row.topic)).length
  if (extra) results.push({ cell: "'Topic View'!A5:A7", status: 'fail', expected: sheetLabels.size, actual: topics.length })
  return results
}

const show = (n: number | null | undefined) => (n === null || n === undefined ? 'none' : String(n))

export function formatResult(r: ParityResult): string {
  if (r.status === 'pass') return `pass ${r.cell}`
  if (r.status === 'fail') return `FAIL ${r.cell} expected=${show(r.expected)} actual=${show(r.actual)}`
  return `gap  ${r.cell} expected=${show(r.expected)} actual=${show(r.actual)} (Inputs!C16:D19 blank, not counted)`
}

export function summarizeParity(results: ParityResult[]) {
  const failed = results.filter((r) => r.status === 'fail').length
  const gaps = results.filter((r) => r.status === 'gap').length
  return { checked: results.length, passed: results.length - failed - gaps, failed, gaps, exitCode: failed ? 1 : 0 }
}
