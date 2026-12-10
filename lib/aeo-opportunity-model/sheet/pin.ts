import { findInputRows, INPUT_ROWS, normalizeLabel, parseInputs } from './parse-inputs'
import { inputsExclusions, type Structure } from './structure'

/**
 * Server only. The checks that keep prospect data out of the committed pin (`structure.json`). The pin script runs
 * them before it writes, and the pin test runs them on the committed file, so both use this one implementation.
 * Pure: no network, no file system.
 */

const CALC_TABS = new Set(['Model Data', 'Monthly Model', 'Topic View'])
const EVIDENCE_TABS = new Set(['Peec Snapshot', 'Profound Demand', 'Ahrefs Context'])
const INPUTS = 'Inputs'
const INPUTS_LAST_COLUMN = 26 // Z, 1-based
const MONTHLY_MODEL = 'Monthly Model'
const MONTHLY_LAST_ROW = 1000
const ADDRESS = /^([A-Z]{1,3})([0-9]+)$/
// The quoted text today's workbook formulas hold (measured 2026-12-08). Anything else could be prospect text.
const FORMULA_LITERALS = new Set(['', 'Low', 'Base', 'Missing', 'Profound', 'Ahrefs proxy', '>0'])

/** Fixed refusal lines. None carries a value, a label or a formula. */
export const PIN_REFUSALS = {
  sheetId: 'refused: AEO_MODEL_SHEET_ID is not set.',
  inputs: 'refused: the Inputs values do not pass the parser, so a row could be read wrong. Fix the sheet first.',
  labels: 'refused: an Inputs label is missing, renamed or on more than one row, so its row would be watched.',
  scan: 'refused: the pin would hold a cell the watch must leave out.',
} as const

/** Letters to a 1-based column number. */
function columnNumber(letters: string): number {
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}

/** `Tab!B12` to its parts, splitting at the last `!`. Null when the address part is not one cell. */
function parseKey(key: string): { tab: string; col: number; row: number } | null {
  const bang = key.lastIndexOf('!')
  if (bang < 0) return null
  const m = ADDRESS.exec(key.slice(bang + 1))
  if (!m) return null
  const row = Number(m[2])
  if (row < 1) return null
  return { tab: key.slice(0, bang), col: columnNumber(m[1]), row }
}

/** The pinned Inputs column A by row (index 0 is row 1), read back from the pin's own values. */
export function structureColumnA(s: Structure): unknown[] {
  const out: unknown[] = []
  for (const [key, value] of Object.entries(s.values)) {
    const k = parseKey(key)
    if (k && k.tab === INPUTS && k.col === 1) out[k.row - 1] = value
  }
  return out
}

/** Every `INPUT_ROWS` label not found on exactly one row of `columnA`, in table order. */
export function labelsNotFoundOnce(columnA: unknown[]): string[] {
  const where = findInputRows(columnA)
  return INPUT_ROWS.filter(({ label }) => (where.get(normalizeLabel(label)) ?? []).length !== 1).map((r) => r.label)
}

/**
 * Every double-quoted literal in a formula, a doubled quote read as one quote. A single-quoted run (a sheet name) is
 * skipped whole. Null when a quote is left open, so the caller can refuse it.
 */
function quotedLiterals(formula: string): string[] | null {
  const out: string[] = []
  let i = 0
  while (i < formula.length) {
    const ch = formula[i]
    if (ch !== '"' && ch !== "'") {
      i++
      continue
    }
    let text = ''
    let j = i + 1
    let closed = false
    while (j < formula.length) {
      if (formula[j] === ch) {
        if (formula[j + 1] === ch) {
          text += ch
          j += 2
          continue
        }
        closed = true
        j++
        break
      }
      text += formula[j]
      j++
    }
    if (!closed) return null
    if (ch === '"') out.push(text)
    i = j
  }
  return out
}

/** Whether a pinned formula column could carry prospect text: any formula on an evidence tab, or quoted text off the list. */
function formulaKeyBad(key: string, formulas: string[]): boolean {
  const bang = key.lastIndexOf('!')
  if (bang >= 0 && EVIDENCE_TABS.has(key.slice(0, bang))) return true
  return formulas.some((f) => {
    const literals = quotedLiterals(f)
    return literals === null || literals.some((l) => !FORMULA_LITERALS.has(l))
  })
}

/**
 * The pinned keys that must not be there, sorted: a value the watch leaves out (an Inputs cell on a label row's
 * excluded columns or past Z, a calculation tab value below row 4 apart from Monthly Model A:B, an evidence tab value
 * below row 4, a value on any other tab), a key that is not one cell, a formula column on an evidence tab, a formula
 * column whose quoted text is off the measured list, and every `overwritten` entry. Keys only, never a value or
 * formula. Empty means clean.
 */
export function scanPin(s: Structure): string[] {
  const excluded = inputsExclusions(structureColumnA(s))
  const bad: string[] = []
  for (const key of Object.keys(s.values)) {
    const k = parseKey(key)
    let ok = false
    if (k?.tab === INPUTS) {
      ok = k.col <= INPUTS_LAST_COLUMN && !(excluded.get(k.row)?.(k.col - 1) ?? false)
    } else if (k && CALC_TABS.has(k.tab)) {
      ok = k.row <= 4 || (k.tab === MONTHLY_MODEL && k.col <= 2 && k.row <= MONTHLY_LAST_ROW)
    } else if (k && EVIDENCE_TABS.has(k.tab)) {
      ok = k.row <= 4
    }
    if (!ok) bad.push(key)
  }
  for (const [key, formulas] of Object.entries(s.formulas)) if (formulaKeyBad(key, formulas)) bad.push(key)
  return [...bad, ...s.overwritten].sort()
}

/** Whether to refuse writing the pin, and the fixed line to print if so. Null means write it. */
export function pinRefusal(inputs: unknown[][], structure: Structure): string | null {
  if (!parseInputs(inputs).ok) return PIN_REFUSALS.inputs
  const columnA = inputs.map((r) => (Array.isArray(r) ? r[0] : undefined))
  if (labelsNotFoundOnce(columnA).length > 0) return PIN_REFUSALS.labels
  if (labelsNotFoundOnce(structureColumnA(structure)).length > 0) return PIN_REFUSALS.labels
  if (scanPin(structure).length > 0) return PIN_REFUSALS.scan
  return null
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys)
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return Object.fromEntries(Object.keys(o).sort().map((k) => [k, sortKeys(o[k])]))
  }
  return v
}

/** The pin file's text: keys sorted at every level, two-space indent, a trailing newline. Arrays keep their order. */
export function pinJson(s: Structure): string {
  return `${JSON.stringify(sortKeys(s), null, 2)}\n`
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')

/** A full shape check, stricter than the one the check uses at run time. */
export function isStructure(v: unknown): v is Structure {
  if (!isRecord(v)) return false
  const { tabs, namedRanges, formulas, values, overwritten } = v
  if (!Array.isArray(tabs) || !tabs.every((t) => isRecord(t) && typeof t.title === 'string' && Number.isInteger(t.columns))) return false
  if (!isStrings(namedRanges) || !isStrings(overwritten)) return false
  if (!isRecord(formulas) || !Object.values(formulas).every(isStrings)) return false
  return isRecord(values)
}
