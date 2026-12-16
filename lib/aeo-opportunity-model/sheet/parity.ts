import { evidenceSchema, liveReportSource, type EvidenceRow } from '../evidence'
import { allocateDemand, DEFAULT_LIFTS, demandGrowth, DEFAULT_HORIZON, MODEL_RATES, projectScenario, type ModelRates, type Scenario } from '../model'
import { reportTopics } from '../presentation'
import { findInputRows, normalizeLabel, parseInputs } from './parse-inputs'

// Audit finding 8 (c): does the app reproduce the model workbook? This module holds cell references only, never a figure.
// scripts/aeo-model-sheet-parity.mts reads the ranges below read-only, and this runs the rows through the app's own code
// (liveReportSource, allocateDemand, projectScenario, reportTopics) and compares each expected cell. Since Paul's review
// (fix 6) the rates and lifts are the sheet's own, read by the sync's parser (parityModel), and a cell the check can't
// compare is a gap that says why. Results carry a cell reference, and numbers only for a cell that does not match: never
// a term, a topic name or a row's visibility, because the script's output can end up in a log.

export const PARITY_RANGES = {
  topics: "'Model Data'!B5:B104", // Topic
  visibility: "'Model Data'!E5:E104", // Peec Current Visibility
  demandInputs: "'Model Data'!H5:K104", // Profound Head Term, Profound Monthly Demand, Ahrefs Proxy Term, Ahrefs Monthly Volume
  allocated: "'Model Data'!Q5:Q104", // Low AI Demand: the row's share of its demand pool, Ahrefs at the 20% factor
  summary: "'Summary'!B8:B9", // Average Peec visibility, Demand coverage
  monthly: "'Monthly Model'!D17:W17", // 12-month totals: Low D:I, Base K:P, High R:W (H, O, V value at LTV; I, P, W at CPC)
  demand12: "'Monthly Model'!C17", // 12-month demand, SUM(C5:C16)
  topicView: "'Topic View'!A5:F7", // Topic, Prompt Count, Current Visibility, Base Demand, Exposure, Value
  scenarioRates: "'Inputs'!C16:D19", // the Base and High rate columns, blank in today's workbook
  inputs: "'Inputs'!A1:E1000", // the range the sync reads: rates, lifts, LTV and CPC, by label
} as const

export type ParityValues = { -readonly [K in keyof typeof PARITY_RANGES]: unknown[][] }
export type ParityResult = { cell: string; status: 'pass' | 'fail' | 'gap'; expected?: number; actual?: number | null; reason?: string }

/** Why a cell is a gap: printed on its line and named once on the total line. Cell references only, never a figure. */
export const GAP_REASONS = {
  scenarioRates: 'Inputs!C16:D19 blank',
  valueInputs: 'LTV or CPC in Inputs!B20:B21 not a number',
  topicBase: 'Base column Inputs!C15:C20 not all numbers',
} as const

const LABELS = {
  lift: 'Visibility lift to target (percentage points)',
  growth: 'Annual AI demand growth',
  ahrefs: 'Ahrefs-to-AI demand factor',
  visit: 'AI recommendation visit rate',
  conversion: 'AI referral traffic conversion rate',
  ltv: 'Revenue per converted customer ($)',
  cpc: 'Equivalent search value per visit ($)',
} as const

/**
 * The rates and lifts the check runs on: the sheet's own, read by the sync's parser (parse-inputs.ts), lifts in points.
 * A sheet that does not parse answers its problem keys only, never a value.
 */
export function parityModel(values: Pick<ParityValues, 'inputs'>):
  { ok: true; rates: ModelRates; lifts: Record<Scenario, number> } | { ok: false; keys: string[] } {
  const parsed = parseInputs(values.inputs)
  if (!parsed.ok) return { ok: false, keys: [...new Set(parsed.problems.map((p) => p.key))] }
  return { ok: true, rates: parsed.config.rates, lifts: parsed.config.lifts }
}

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
const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** A counted cell, or a gap with its reason: a gap that matches still passes. */
function compare(cell: string, expected: number, actual: number | null, gapReason: string | null = null): ParityResult {
  if (close(expected, actual)) return { cell, status: 'pass' }
  return gapReason === null ? { cell, status: 'fail', expected, actual } : { cell, status: 'gap', expected, actual, reason: gapReason }
}
/** A cell compared only when its gap reason does not hold. Under a gap, a cell that isn't a number is not read. */
function check(cell: string, raw: unknown, actual: number | null, gapReason: string | null): ParityResult {
  if (gapReason === null) return compare(cell, required(raw, cell), actual)
  const expected = finite(raw)
  return expected === null ? { cell, status: 'gap', reason: gapReason } : compare(cell, expected, actual, gapReason)
}

/** The one Inputs row with this label (the sync's own lookup), or null when it is missing or doubled. */
function inputRow(rows: unknown[][], label: string): unknown[] | null {
  const hits = findInputRows(rows.map((row) => (Array.isArray(row) ? row[0] : undefined))).get(normalizeLabel(label)) ?? []
  const row = hits.length === 1 ? rows[hits[0] - 1] : null
  return Array.isArray(row) ? row : null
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

  // Monthly Model!C17, the 12-month demand: SUM(C5:C16), each month SUM(Model Data!Q) x the growth factor. The workbook
  // sums 0 where the app has no demand, so a missing app value is compared as 0.
  const c17 = `${tab(PARITY_RANGES.monthly)}!C17`
  const months = Array.from({ length: DEFAULT_HORIZON }, (_, i) => i + 1)
  results.push(compare(c17, required(at(values.demand12, 0, 0), c17),
    months.reduce((sum, month) => sum + (demand.monthlyDemand ?? 0) * demandGrowth(rates, month), 0)))

  const summary = (row: number) => `${tab(PARITY_RANGES.summary)}!B${8 + row}`
  results.push(compare(summary(0), required(at(values.summary, 0, 0), summary(0)), evidence.observed.meanVisibility))
  results.push(compare(summary(1), required(at(values.summary, 1, 0), summary(1)),
    demand.totalPrompts ? demand.positivePrompts / demand.totalPrompts : null))

  // Monthly Model row 17, from column D. Base and High exposure, visits, customers and values (L:P, S:W) read 0 while the
  // workbook's Base and High rates, Inputs!C16:D19, are blank, and the app uses the Inputs!B16:B19 rates for every
  // scenario. Until those cells are filled, a mismatch there is an expected gap in the sheet, reported but left out of the
  // exit code.
  const ratesBlank = [0, 1, 2, 3].every((r) => [0, 1].every((c) => isBlank(at(values.scenarioRates, r, c))))
  // The value cells (H:I, O:P, V:W) are customers x LTV and visits x CPC (Inputs!B20:B21, read by label). While either is
  // not a number (text in today's workbook, so the cells read #VALUE!) they are gaps and are not read.
  const ltv = finite(inputRow(values.inputs, LABELS.ltv)?.[1])
  const cpc = finite(inputRow(values.inputs, LABELS.cpc)?.[1])
  const valuesUsable = ltv !== null && cpc !== null
  const columns: Record<Scenario, string> = { Low: 'D', Base: 'K', High: 'R' }
  for (const scenario of ['Low', 'Base', 'High'] as const) {
    const p = projectScenario({
      baseline: evidence.observed.meanVisibility, monthlyDemand: demand.monthlyDemand, liftPoints: lifts[scenario],
      lifetimeRevenue: ltv, costPerClick: cpc, rates, horizon: DEFAULT_HORIZON,
    })
    const start = columns[scenario].charCodeAt(0)
    const rateGap = scenario !== 'Low' && ratesBlank ? GAP_REASONS.scenarioRates : null
    const actuals = [p.finalVisibility, p.exposure, p.visits, p.customers, p.commercialValue, p.equivalentSearchValue]
    actuals.forEach((actual, k) => {
      const column = String.fromCharCode(start + k)
      const cell = `${tab(PARITY_RANGES.monthly)}!${column}17`
      const raw = at(values.monthly, 0, start - 'D'.charCodeAt(0) + k)
      if (k >= 4 && !valuesUsable) results.push({ cell, status: 'gap', reason: GAP_REASONS.valueInputs })
      else results.push(check(cell, raw, actual, k > 0 ? rateGap : null))
    })
  }

  // Topic View rows 5 to 7, matched to the app's topic rows by label. Labels are compared, never printed. D:F are the
  // Base column: D sums Model Data!R (Inputs!C17), E uses the Base lift (C15), F the Base visit and conversion rates and
  // LTV (C18:C20). While any of those is not a number they are gaps. The app's F needs the LTV (B20), so without it F is
  // a gap too.
  const topicBaseGap = [LABELS.lift, LABELS.growth, LABELS.ahrefs, LABELS.visit, LABELS.conversion, LABELS.ltv]
    .some((label) => finite(inputRow(values.inputs, label)?.[2]) === null) ? GAP_REASONS.topicBase : null
  const topics = reportTopics(source, { lifts, lifetimeRevenue: ltv, costPerClick: cpc }, rates)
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
    const base = [row?.demand ?? null, row?.exposure ?? null, row?.value ?? null]
    base.forEach((actual, k) => {
      const cell = `'Topic View'!${'DEF'[k]}${FIRST_ROW + r}`
      if (topicBaseGap === null && k === 2 && ltv === null) results.push({ cell, status: 'gap', reason: GAP_REASONS.valueInputs })
      else results.push(check(cell, at(values.topicView, r, 3 + k), actual, topicBaseGap))
    })
  }
  const extra = topics.filter((row) => !sheetLabels.has(row.topic)).length
  if (extra) results.push({ cell: "'Topic View'!A5:A7", status: 'fail', expected: sheetLabels.size, actual: topics.length })
  return results
}

const show = (n: number | null | undefined) => (n === null || n === undefined ? 'none' : String(n))

export function formatResult(r: ParityResult): string {
  if (r.status === 'pass') return `pass ${r.cell}`
  if (r.status === 'fail') return `FAIL ${r.cell} expected=${show(r.expected)} actual=${show(r.actual)}`
  const numbers = r.expected === undefined ? '' : ` expected=${show(r.expected)} actual=${show(r.actual)}`
  return `gap  ${r.cell}${numbers} (${r.reason ?? 'no reason given'}, not counted)`
}

export function summarizeParity(results: ParityResult[]) {
  const failed = results.filter((r) => r.status === 'fail').length
  const gaps = results.filter((r) => r.status === 'gap')
  const reasons = [...new Set(gaps.map((r) => r.reason ?? 'no reason given'))]
  return { checked: results.length, passed: results.length - failed - gaps.length, failed, gaps: gaps.length, reasons, exitCode: failed ? 1 : 0 }
}

/** The total line: the counts, then each distinct reason a gap was not counted. */
export function formatSummary(s: ReturnType<typeof summarizeParity>): string {
  const counts = `cells: ${s.checked} checked, ${s.passed} passed, ${s.failed} failed, ${s.gaps} expected gaps`
  return s.reasons.length ? `${counts}, not counted: ${s.reasons.join(' | ')}` : counts
}
