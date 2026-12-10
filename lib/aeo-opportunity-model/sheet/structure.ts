import { createHash } from 'node:crypto'
import { findInputRows, INPUT_ROWS, normalizeLabel } from './parse-inputs'
import type { SheetProblem } from './problems'

/**
 * Server only. A fingerprint of the workbook's formulas, labels and watched typed values, read from one
 * `spreadsheets.get` grid answer, and a diff against a pinned copy. Pure: no network, no database.
 */

type UserEnteredValue = {
  formulaValue?: unknown
  stringValue?: unknown
  numberValue?: unknown
  boolValue?: unknown
  errorValue?: unknown
}

/**
 * The subset of a `spreadsheets.get` answer with
 * `fields=namedRanges(name,range),sheets(properties(title,gridProperties(columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue))))`.
 * Every part is optional: Google leaves out empty arrays and trailing empty cells.
 */
export type SheetGrid = {
  namedRanges?: { name?: string; range?: unknown }[]
  sheets?: {
    properties?: { title?: string; gridProperties?: { columnCount?: number } }
    data?: {
      startRow?: number
      startColumn?: number
      rowData?: { values?: { userEnteredValue?: UserEnteredValue | null }[] }[]
    }[]
  }[]
}

export type Structure = {
  tabs: { title: string; columns: number }[]
  namedRanges: string[]
  /** `Tab!D` to the sorted distinct normalized formulas in that column. */
  formulas: Record<string, string[]>
  /** `Tab!A1` to a watched typed value. */
  values: Record<string, unknown>
  /** Sorted addresses of typed values below row 4 in a formula column. Never the value. */
  overwritten: string[]
}

const MAX_PLACES = 20
const MAX_COLUMN = 16384 // XFD
const CALC_TABS = new Set(['Model Data', 'Monthly Model', 'Topic View'])
const EVIDENCE_TABS = new Set(['Peec Snapshot', 'Profound Demand', 'Ahrefs Context'])
const INPUTS = 'Inputs'
const INPUTS_LAST_COLUMN = 25 // Z, 0-based
const MONTHLY_MODEL = 'Monthly Model'
const MONTHLY_LAST_ROW = 1000

/** 0-based column index to letters: 0 is A, 26 is AA. */
function columnLetter(index: number): string {
  let n = index + 1
  let out = ''
  while (n > 0) {
    const r = (n - 1) % 26
    out = String.fromCharCode(65 + r) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

/** Letters to a 1-based column number, case-insensitive. */
function columnNumber(letters: string): number {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}

const WORD = /[A-Za-z0-9_.$]/
const WORD_START = /[A-Za-z_$]/
const A1 = /^(\$?)([A-Za-z]{1,3})(\$?)([0-9]+)$/

/** One A1 cell part, relative parts as offsets from (row, column). Returns null when it is not a cell. */
function normalizeCell(word: string, row: number, column: number): string | null {
  const m = A1.exec(word)
  if (!m) return null
  const [, colAbs, colLetters, rowAbs, rowDigits] = m
  const col = columnNumber(colLetters)
  const r = Number(rowDigits)
  if (col > MAX_COLUMN || r < 1) return null
  if (colAbs && rowAbs) return word
  const rowPart = rowAbs ? `$${rowDigits}` : `R[${r - row}]`
  const colPart = colAbs ? `$${colLetters}` : `C[${col - column}]`
  return rowPart + colPart
}

/** The index just past a quoted run that opens at `start`. A doubled quote is an escape, not the end. */
function quotedEnd(formula: string, start: number, quote: string): number {
  let i = start + 1
  while (i < formula.length) {
    if (formula[i] === quote) {
      if (formula[i + 1] === quote) {
        i += 2
        continue
      }
      return i + 1
    }
    i++
  }
  return formula.length // unbalanced: the rest is quoted
}

/**
 * Rewrites every relative part of each A1 reference as an offset from the formula's own cell
 * (`row` 1-based, `column` letters), so a formula dragged down or across gives the same text.
 * `$` parts, quoted text, sheet names, function names and bare numbers are kept as written.
 */
export function normalizeFormula(formula: string, row: number, column: string): string {
  const own = columnNumber(column)
  let out = ''
  let i = 0
  while (i < formula.length) {
    const ch = formula[i]
    if (ch === '"' || ch === "'") {
      const end = quotedEnd(formula, i, ch)
      out += formula.slice(i, end)
      i = end
      continue
    }
    if (/[0-9]/.test(ch)) {
      // A bare number, including any letters glued to it (1E5), is never a reference.
      let end = i
      while (end < formula.length && WORD.test(formula[end])) end++
      out += formula.slice(i, end)
      i = end
      continue
    }
    if (WORD_START.test(ch)) {
      let end = i
      while (end < formula.length && WORD.test(formula[end])) end++
      const word = formula.slice(i, end)
      let next = end
      while (next < formula.length && formula[next] === ' ') next++
      const isFunction = formula[next] === '('
      const isSheet = formula[end] === '!'
      const cell = isFunction || isSheet ? null : normalizeCell(word, row, own)
      out += cell ?? word
      i = end
      continue
    }
    out += ch
    i++
  }
  return out
}

type Typed = { formula: string } | { value: unknown } | null

/** A cell's typed content. Odd shapes count as empty. */
function readCell(v: unknown): Typed {
  if (!v || typeof v !== 'object') return null
  const u = v as UserEnteredValue
  if (typeof u.formulaValue === 'string') return { formula: u.formulaValue }
  if (typeof u.stringValue === 'string') return u.stringValue === '' ? null : { value: u.stringValue }
  if (typeof u.numberValue === 'number' && Number.isFinite(u.numberValue)) return { value: u.numberValue }
  if (typeof u.boolValue === 'boolean') return { value: u.boolValue }
  if (u.errorValue && typeof u.errorValue === 'object') {
    const type = (u.errorValue as { type?: unknown }).type
    return { value: { error: typeof type === 'string' ? type : 'ERROR' } }
  }
  return null
}

type Cell = { row: number; col: number; typed: NonNullable<Typed> }

/** Every non-empty cell of a tab, with 1-based row and 0-based column. */
function cellsOf(sheet: NonNullable<SheetGrid['sheets']>[number]): Cell[] {
  const out: Cell[] = []
  for (const block of Array.isArray(sheet.data) ? sheet.data : []) {
    if (!block || typeof block !== 'object') continue
    const startRow = Number.isInteger(block.startRow) ? (block.startRow as number) : 0
    const startCol = Number.isInteger(block.startColumn) ? (block.startColumn as number) : 0
    const rows = Array.isArray(block.rowData) ? block.rowData : []
    for (let r = 0; r < rows.length; r++) {
      const values = rows[r] && Array.isArray(rows[r].values) ? rows[r].values! : []
      for (let c = 0; c < values.length; c++) {
        const typed = readCell(values[c]?.userEnteredValue)
        if (typed) out.push({ row: startRow + r + 1, col: startCol + c, typed })
      }
    }
  }
  return out
}

/**
 * Inputs columns (0-based) the watch leaves out, by 1-based row, found by label like the parser. `columnA` holds
 * Inputs column A by row (index 0 is row 1). The pin check reads the same rule, so the two never disagree.
 */
export function inputsExclusions(columnA: unknown[]): Map<number, (col: number) => boolean> {
  const where = findInputRows(columnA)
  const out = new Map<number, (col: number) => boolean>()
  for (const { label, excluded } of INPUT_ROWS) {
    const rule =
      excluded === 'B:Z'
        ? (col: number) => col >= 1 && col <= 25
        : excluded === 'B'
          ? (col: number) => col === 1
          : excluded === 'B:E'
            ? (col: number) => col >= 1 && col <= 4
            : (col: number) => col === 1 || col === 4
    for (const row of where.get(normalizeLabel(label)) ?? []) {
      const before = out.get(row)
      out.set(row, before ? (col: number) => before(col) || rule(col) : rule)
    }
  }
  return out
}

/** Inputs cells left out of the watch entirely, formulas too: true for a cell on a label row's excluded columns. */
function excludedCells(title: string, cells: Cell[]): (row: number, col: number) => boolean {
  if (title !== INPUTS) return () => false
  const columnA: unknown[] = []
  for (const c of cells) if (c.col === 0 && 'value' in c.typed) columnA[c.row - 1] = c.typed.value
  const ex = inputsExclusions(columnA)
  return (row, col) => ex.get(row)?.(col) ?? false
}

/** Whether a typed value at (row, col) on this tab, not excluded, is watched by value. */
function valueWatcher(title: string): (row: number, col: number) => boolean {
  if (title === INPUTS) return (_row, col) => col <= INPUTS_LAST_COLUMN
  if (title === MONTHLY_MODEL) return (row, col) => row <= 4 || (col <= 1 && row <= MONTHLY_LAST_ROW)
  if (CALC_TABS.has(title)) return (row) => row <= 4
  if (EVIDENCE_TABS.has(title)) return (row) => row === 4
  return () => false
}

export function fingerprint(grid: SheetGrid): Structure {
  const tabs: Structure['tabs'] = []
  const formulaSets = new Map<string, Set<string>>()
  const values: Record<string, unknown> = {}
  const overwritten: string[] = []

  for (const sheet of Array.isArray(grid?.sheets) ? grid.sheets : []) {
    if (!sheet || typeof sheet !== 'object') continue
    const title = typeof sheet.properties?.title === 'string' ? sheet.properties.title : ''
    const columnCount = sheet.properties?.gridProperties?.columnCount
    tabs.push({ title, columns: Number.isInteger(columnCount) ? (columnCount as number) : 0 })

    const cells = cellsOf(sheet)
    const excluded = excludedCells(title, cells)
    const watched = valueWatcher(title)
    const formulaColumnsBelow4 = new Set<number>()

    for (const c of cells) {
      // A per-prospect or read-live Inputs cell is never fingerprinted, whether typed or a formula.
      if (excluded(c.row, c.col)) continue
      const letter = columnLetter(c.col)
      if ('formula' in c.typed) {
        const key = `${title}!${letter}`
        const set = formulaSets.get(key) ?? new Set<string>()
        set.add(normalizeFormula(c.typed.formula, c.row, letter))
        formulaSets.set(key, set)
        if (c.row > 4) formulaColumnsBelow4.add(c.col)
      } else if (watched(c.row, c.col)) {
        values[`${title}!${letter}${c.row}`] = c.typed.value
      }
    }

    if (CALC_TABS.has(title)) {
      for (const c of cells) {
        if ('value' in c.typed && c.row > 4 && formulaColumnsBelow4.has(c.col) && !watched(c.row, c.col)) {
          overwritten.push(`${title}!${columnLetter(c.col)}${c.row}`)
        }
      }
    }
  }

  const formulas: Record<string, string[]> = {}
  for (const key of [...formulaSets.keys()].sort()) formulas[key] = [...formulaSets.get(key)!].sort()

  const namedRanges = (Array.isArray(grid?.namedRanges) ? grid.namedRanges : [])
    .map((n) => (n && typeof n.name === 'string' ? n.name : ''))
    .filter((name) => name !== '')
    .sort()

  return { tabs, namedRanges, formulas, values, overwritten: overwritten.sort() }
}

/** JSON with every object's keys sorted, so the same structure always gives the same text. */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o)
      .sort()
      .filter((k) => o[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v) ?? 'null'
}

export function structureHash(s: Structure): string {
  return createHash('sha256').update(stableJson(s)).digest('hex')
}

type Change = { place: string; old?: unknown; new?: unknown }

/** Pinned keys `Old!X` become `New!X` for a renamed tab, so a rename alone is one change. */
function retitle(key: string, renames: Map<string, string>): string {
  for (const [from, to] of renames) {
    if (key.startsWith(`${from}!`) && /^[A-Z]+[0-9]*$/.test(key.slice(from.length + 1))) {
      return `${to}!${key.slice(from.length + 1)}`
    }
  }
  return key
}

function retitleRecord<T>(r: Record<string, T>, renames: Map<string, string>): Map<string, T> {
  const out = new Map<string, T>()
  for (const [k, v] of Object.entries(r)) out.set(retitle(k, renames), v)
  return out
}

function tabChanges(pinned: Structure, current: Structure): { changes: Change[]; renames: Map<string, string> } {
  const changes: Change[] = []
  const before = pinned.tabs.map((t) => t.title)
  const after = current.tabs.map((t) => t.title)
  const removed = new Set(before.filter((t) => !after.includes(t)))
  const added = new Set(after.filter((t) => !before.includes(t)))

  // A tab gone from one position with a new one in the same position is a rename.
  const renames = new Map<string, string>()
  for (let i = 0; i < before.length && i < after.length; i++) {
    if (removed.has(before[i]) && added.has(after[i])) {
      renames.set(before[i], after[i])
      removed.delete(before[i])
      added.delete(after[i])
      changes.push({ place: `Tab '${before[i]}' renamed to '${after[i]}'`, old: before[i], new: after[i] })
    }
  }
  for (const t of removed) changes.push({ place: `Tab '${t}' removed`, old: t })
  for (const t of added) changes.push({ place: `Tab '${t}' added`, new: t })

  const mapped = before.map((t) => renames.get(t) ?? t)
  const common = new Set(mapped.filter((t) => after.includes(t)))
  const orderBefore = mapped.filter((t) => common.has(t))
  const orderAfter = after.filter((t) => common.has(t))
  if (orderBefore.join('\n') !== orderAfter.join('\n')) changes.push({ place: 'Tab order changed', old: before, new: after })

  const columnsAfter = new Map(current.tabs.map((t) => [t.title, t.columns]))
  for (const t of pinned.tabs) {
    const title = renames.get(t.title) ?? t.title
    const now = columnsAfter.get(title)
    if (now !== undefined && now !== t.columns) {
      changes.push({ place: `Tab '${title}' has ${now} columns, was ${t.columns}`, old: t.columns, new: now })
    }
  }
  return { changes, renames }
}

export function diffStructure(
  pinned: Structure,
  current: Structure,
): { places: string[]; total: number; problems: SheetProblem[] } {
  const { changes, renames } = tabChanges(pinned, current)

  const rangesBefore = new Set(pinned.namedRanges)
  const rangesAfter = new Set(current.namedRanges)
  for (const n of [...rangesBefore].filter((x) => !rangesAfter.has(x)).sort()) changes.push({ place: `Named range '${n}' removed`, old: n })
  for (const n of [...rangesAfter].filter((x) => !rangesBefore.has(x)).sort()) changes.push({ place: `Named range '${n}' added`, new: n })

  const formulasBefore = retitleRecord(pinned.formulas, renames)
  for (const key of [...new Set([...formulasBefore.keys(), ...Object.keys(current.formulas)])].sort()) {
    const a = formulasBefore.get(key) ?? []
    const b = current.formulas[key] ?? []
    if (stableJson(a) !== stableJson(b)) changes.push({ place: `${key} (formula)`, old: a, new: b })
  }

  const valuesBefore = retitleRecord(pinned.values, renames)
  for (const key of [...new Set([...valuesBefore.keys(), ...Object.keys(current.values)])].sort()) {
    const a = valuesBefore.get(key)
    const b = current.values[key]
    if (stableJson(a) !== stableJson(b)) changes.push({ place: `${key} (value)`, old: a, new: b })
  }

  const overBefore = new Set(pinned.overwritten.map((k) => retitle(k, renames)))
  const overAfter = new Set(current.overwritten)
  for (const k of [...overAfter].filter((x) => !overBefore.has(x)).sort()) changes.push({ place: `${k} (typed over a formula)` })
  for (const k of [...overBefore].filter((x) => !overAfter.has(x)).sort()) changes.push({ place: `${k} (no longer typed over a formula)` })

  const total = changes.length
  const listed = changes.slice(0, MAX_PLACES)
  const places = listed.map((c) => c.place)
  if (total === 0) return { places, total, problems: [] }

  const more = total > places.length ? `, and ${total - places.length} more` : ''
  const problem: SheetProblem = {
    kind: 'structure',
    key: 'structure',
    message: `The sheet changed in ${total} ${total === 1 ? 'place' : 'places'} the tool can't follow yet: ${places.join(', ')}${more}.`,
    detail: JSON.stringify(listed),
  }
  return { places, total, problems: [problem] }
}
