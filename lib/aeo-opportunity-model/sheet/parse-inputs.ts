import { z } from 'zod'
import { liftPoints, roundRate, type ModelConfig } from './config'
import type { SheetProblem } from './problems'

/** Reads the `values` of 'Inputs'!A1:E1000 (UNFORMATTED_VALUE). Pure: no network, no database. */

/**
 * Every Inputs row found by its column A label, and the cells the structure watch leaves out on that row.
 * The parser and the watch both find rows through `findInputRows`, so they never disagree about which row is which.
 */
export const INPUT_ROWS = [
  { label: 'Project Name', excluded: 'B:Z' },
  { label: 'Brand Name', excluded: 'B:Z' },
  { label: 'Brand Domain', excluded: 'B:Z' },
  { label: 'Selected Scenario', excluded: 'B:Z' },
  { label: 'Peec Snapshot Date', excluded: 'B:Z' },
  { label: 'Market / Country', excluded: 'B' },
  { label: 'Forecast Horizon (months)', excluded: 'B' },
  { label: 'Visibility lift to target (percentage points)', excluded: 'B:E' },
  { label: 'Annual AI demand growth', excluded: 'B' },
  { label: 'Ahrefs-to-AI demand factor', excluded: 'B' },
  { label: 'AI recommendation visit rate', excluded: 'B' },
  { label: 'AI referral traffic conversion rate', excluded: 'B' },
  { label: 'Revenue per converted customer ($)', excluded: 'B,E' },
  { label: 'Equivalent search value per visit ($)', excluded: 'B,E' },
] as const satisfies readonly { label: string; excluded: 'B:Z' | 'B' | 'B:E' | 'B,E' }[]

type InputLabel = (typeof INPUT_ROWS)[number]['label']

// The labels the parser reads. Each must be a row of INPUT_ROWS (checked by the compiler).
const LABELS = {
  lift: 'Visibility lift to target (percentage points)',
  growth: 'Annual AI demand growth',
  ahrefs: 'Ahrefs-to-AI demand factor',
  visit: 'AI recommendation visit rate',
  conversion: 'AI referral traffic conversion rate',
  ltv: 'Revenue per converted customer ($)',
  cpc: 'Equivalent search value per visit ($)',
  horizon: 'Forecast Horizon (months)',
  market: 'Market / Country',
} as const satisfies Record<string, InputLabel>
type LabelId = keyof typeof LABELS

const ERROR_CELLS = new Set(['#VALUE!', '#REF!', '#N/A', '#DIV/0!', '#ERROR!', '#NAME?', '#NUM!', '#NULL!'])
const PREFIX = /^\s*note to new biz team:/i
const GUIDANCE_MAX = 600

/** Non-breaking space to a space, trim, drop one trailing colon, trim, lower case. Anything but text is "". */
export function normalizeLabel(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/\u00a0/g, ' ').trim().replace(/:$/, '').trim().toLowerCase()
}

/** Normalized label to the 1-based rows it appears on. A blank label is left out. */
export function findInputRows(columnA: unknown[]): Map<string, number[]> {
  const where = new Map<string, number[]>()
  for (let i = 0; i < columnA.length; i++) {
    const n = normalizeLabel(columnA[i])
    if (n === '') continue
    const rows = where.get(n)
    if (rows) rows.push(i + 1)
    else where.set(n, [i + 1])
  }
  return where
}

function isBlank(cell: unknown): boolean {
  return cell === undefined || cell === null || (typeof cell === 'string' && cell.trim() === '')
}

type Cell = { ok: true; value: number } | { ok: false; why: string }

/** A cell that must be a finite number. The reason never quotes the cell text. */
function readNumber(cell: unknown): Cell {
  if (isBlank(cell)) return { ok: false, why: 'is blank' }
  if (typeof cell === 'string') {
    if (ERROR_CELLS.has(cell.trim())) return { ok: false, why: 'holds a spreadsheet error value' }
    return { ok: false, why: 'is text, not a number' }
  }
  if (typeof cell !== 'number' || !Number.isFinite(cell)) return { ok: false, why: 'is not a number' }
  return { ok: true, value: cell }
}

const pct = (n: number) => `${Math.round(n * 1e4) / 100}%`

// One zod schema for the assembled, already-read values.
const assembled = z
  .object({
    lifts: z.object({ Low: z.number().min(0).max(1), Base: z.number().min(0).max(1), High: z.number().min(0).max(1) }),
    growth: z.number().min(0).max(2),
    ahrefs: z.number().gt(0).max(1),
    visit: z.number().gt(0).max(1),
    conversion: z.number().gt(0).max(1),
    guidance: z.object({
      lift: z.string().min(1).max(GUIDANCE_MAX),
      ltv: z.string().min(1).max(GUIDANCE_MAX),
      cpc: z.string().min(1).max(GUIDANCE_MAX),
    }),
  })
  .refine((v) => v.lifts.Low <= v.lifts.Base && v.lifts.Base <= v.lifts.High)

export function parseInputs(
  rows: unknown[][],
): { ok: true; config: ModelConfig } | { ok: false; problems: SheetProblem[] } {
  const problems: SheetProblem[] = []
  const bad = (key: string, message: string, detail?: string) =>
    problems.push({ kind: 'value', key, message, ...(detail ? { detail } : {}) })

  const where = findInputRows(rows.map((row) => (Array.isArray(row) ? row[0] : undefined)))

  // Each label is looked up once, so a missing or doubled label reports one problem.
  const looked = new Map<LabelId, unknown[] | null>()
  const rowFor = (id: LabelId): unknown[] | null => {
    if (!looked.has(id)) looked.set(id, lookup(id))
    return looked.get(id) ?? null
  }
  const lookup = (id: LabelId): unknown[] | null => {
    const hits = (where.get(normalizeLabel(LABELS[id])) ?? []).map((n) => rows[n - 1])
    if (hits.length === 0) {
      bad(LABELS[id], `"${LABELS[id]}" is missing from the Inputs tab.`)
      return null
    }
    if (hits.length > 1) {
      bad(LABELS[id], `"${LABELS[id]}" appears more than once on the Inputs tab.`)
      return null
    }
    return hits[0]
  }

  const rate = (id: LabelId, lowOpen: boolean, max: number): number | null => {
    const row = rowFor(id)
    if (!row) return null
    const label = LABELS[id]
    const c = readNumber(row[1])
    if (!c.ok) {
      bad(label, `"${label}" ${c.why}.`)
      return null
    }
    const v = roundRate(c.value)
    if (v > max || (lowOpen ? v <= 0 : v < 0)) {
      const range = lowOpen ? `above 0% and up to ${pct(max)}` : `between 0% and ${pct(max)}`
      bad(label, `"${label}" is ${v}, which isn't ${range}.`)
      return null
    }
    return v
  }

  const guidance = (id: 'lift' | 'ltv' | 'cpc'): string | null => {
    const row = rowFor(id)
    if (!row) return null
    const key = `${LABELS[id]} (guidance)`
    const cell = row[4]
    if (isBlank(cell)) {
      bad(key, `The guidance text for "${LABELS[id]}" is empty.`)
      return null
    }
    if (typeof cell !== 'string') {
      bad(key, `The guidance text for "${LABELS[id]}" is not text.`)
      return null
    }
    if (ERROR_CELLS.has(cell.trim())) {
      bad(key, `The guidance text for "${LABELS[id]}" holds a spreadsheet error value.`)
      return null
    }
    const text = cell.replace(PREFIX, '').trim()
    if (text.length < 1 || text.length > GUIDANCE_MAX) {
      bad(key, `The guidance text for "${LABELS[id]}" is ${text.length} characters, which isn't between 1 and ${GUIDANCE_MAX}.`)
      return null
    }
    return text
  }

  // Lifts: Low, Base, High in B, C, D, one problem for the row.
  let lifts: { Low: number; Base: number; High: number } | null = null
  const liftRow = rowFor('lift')
  if (liftRow) {
    const names = ['Low', 'Base', 'High'] as const
    const got = names.map((n, i) => ({ n, c: readNumber(liftRow[1 + i]) }))
    const first = got.find((g) => !g.c.ok)
    const outOfRange = got.find((g) => g.c.ok && (g.c.value < 0 || g.c.value > 1))
    if (first && !first.c.ok) {
      bad(LABELS.lift, `"${LABELS.lift}" ${first.n} ${first.c.why}.`)
    } else if (outOfRange && outOfRange.c.ok) {
      bad(LABELS.lift, `"${LABELS.lift}" ${outOfRange.n} is ${outOfRange.c.value}, which isn't between 0% and 100%.`)
    } else {
      const [lo, ba, hi] = got.map((g) => (g.c.ok ? g.c.value : 0))
      if (lo > ba || ba > hi) bad(LABELS.lift, `"${LABELS.lift}" must rise from Low to Base to High, but it is ${pct(lo)}, ${pct(ba)}, ${pct(hi)}.`)
      else lifts = { Low: lo, Base: ba, High: hi }
    }
  }

  const growth = rate('growth', false, 2)
  const ahrefs = rate('ahrefs', true, 1)
  const visit = rate('visit', true, 1)
  const conversion = rate('conversion', true, 1)
  const g = { lift: guidance('lift'), ltv: guidance('ltv'), cpc: guidance('cpc') }

  const horizonRow = rowFor('horizon')
  if (horizonRow) {
    const c = readNumber(horizonRow[1])
    if (!c.ok) bad(LABELS.horizon, `"${LABELS.horizon}" ${c.why}.`)
    else if (c.value !== 12) bad(LABELS.horizon, `"${LABELS.horizon}" is ${c.value}, which isn't 12.`)
  }

  const marketRow = rowFor('market')
  if (marketRow) {
    const cell = marketRow[1]
    if (isBlank(cell)) bad(LABELS.market, `"${LABELS.market}" is blank.`)
    else if (typeof cell !== 'string' || cell.trim() !== 'US') bad(LABELS.market, `"${LABELS.market}" isn't US.`)
  }

  if (problems.length > 0 || !lifts || growth === null || ahrefs === null || visit === null || conversion === null || !g.lift || !g.ltv || !g.cpc) {
    return { ok: false, problems }
  }

  const parsed = assembled.safeParse({ lifts, growth, ahrefs, visit, conversion, guidance: g })
  if (!parsed.success) {
    return { ok: false, problems: [{ kind: 'value', key: 'Inputs', message: 'The Inputs values did not pass the final check.', detail: parsed.error.message }] }
  }
  const v = parsed.data
  return {
    ok: true,
    config: {
      rates: {
        annualDemandGrowth: v.growth,
        ahrefsDemandFactor: v.ahrefs,
        visitRate: v.visit,
        conversionRate: v.conversion,
      },
      lifts: { Low: liftPoints(v.lifts.Low), Base: liftPoints(v.lifts.Base), High: liftPoints(v.lifts.High) },
      guidance: v.guidance,
    },
  }
}
