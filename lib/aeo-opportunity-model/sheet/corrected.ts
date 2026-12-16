import { PARITY_RANGES, type ParityValues } from './parity'
import type { SheetGrid } from './structure'
import { calculate, SheetError, type CellValue, type WorkbookCells } from './workbook'

// Issue 711: the workbook check with the sheet's blank cells filled, in memory only. Nobody edits the sheet for it and
// nothing is written back. Cell names only in anything returned for a log, never a value.

const column = (index: number) => String.fromCharCode(65 + index)

/** The workbook as typed: formulas as their text, blanks left out. Every tab it reads has 26 columns or fewer. */
export function gridCells(grid: SheetGrid): WorkbookCells {
  const cells: WorkbookCells = {}
  for (const sheet of grid.sheets ?? []) {
    for (const block of sheet.data ?? []) {
      block.rowData?.forEach((row, r) => row.values?.forEach((cell, c) => {
        const typed = cell.userEnteredValue
        const value = typed?.formulaValue ?? typed?.numberValue ?? typed?.stringValue ?? typed?.boolValue
        if (value === undefined || value === null) return
        cells[`${sheet.properties?.title}!${column((block.startColumn ?? 0) + c)}${(block.startRow ?? 0) + r + 1}`] = value as CellValue
      }))
    }
  }
  return cells
}

/**
 * The brief's fix (p.5, priority 3): one set of fixed rates, so Base and High get the Low column's rate (Inputs!B16:B19),
 * and a number for LTV and CPC where the sheet has none. A number that is already there stays.
 */
export function correctBlanks(given: WorkbookCells, fallback: { lifetimeRevenue: number; costPerClick: number }): { cells: WorkbookCells; filled: string[] } {
  const cells = { ...given }
  const filled: string[] = []
  const fill = (address: string, value: CellValue | undefined) => {
    if (typeof cells[address] === 'number' || value === undefined) return
    cells[address] = value
    filled.push(address)
  }
  for (let row = 16; row <= 21; row++) {
    if (row === 20) fill('Inputs!B20', fallback.lifetimeRevenue)
    if (row === 21) fill('Inputs!B21', fallback.costPerClick)
    for (const c of ['C', 'D']) fill(`Inputs!${c}${row}`, cells[`Inputs!B${row}`])
  }
  return { cells, filled }
}

const shown = (value: CellValue | SheetError): unknown => (value instanceof SheetError ? value.code : value ?? '')

/** Every formula worked out here against Google's own answer for that cell. With no difference the calculator can be trusted. */
export function differsFromSheet(cells: WorkbookCells, live: Record<string, unknown>): { checked: number; differs: string[] } {
  const read = calculate(cells)
  const formulas = Object.keys(cells).filter((address) => typeof cells[address] === 'string' && (cells[address] as string).startsWith('='))
  const differs = formulas.filter((address) => {
    let ours: unknown
    // A formula the calculator doesn't support (workbook.ts) counts as not matching, so the run names it and stops.
    try { ours = shown(read(address)) } catch { return true }
    const answer = live[address] ?? (address in live ? '' : undefined)
    // Google writes an error as its code and then, sometimes, an explanation that can quote a cell. Only the code counts.
    const theirs = typeof answer === 'string' ? /^#[A-Z/0]+[!?]?(?= \()/.exec(answer)?.[0] ?? answer : answer
    if (typeof ours === 'number' && typeof theirs === 'number') return Math.abs(ours - theirs) > 1e-9 * Math.max(1, Math.abs(theirs))
    return ours !== theirs
  })
  return { checked: formulas.length, differs }
}

/** The cells the workbook check compares, worked out here and laid out as readValueRanges answers them. */
export function parityValuesOf(cells: WorkbookCells): ParityValues {
  const read = calculate(cells)
  return Object.fromEntries(Object.entries(PARITY_RANGES).map(([key, range]) => {
    const [, tab, from, top, to, bottom] = /^'(.+)'!([A-Z])(\d+)(?::([A-Z])(\d+))?$/.exec(range)!
    const [first, last] = [from.charCodeAt(0), (to ?? from).charCodeAt(0)]
    return [key, Array.from({ length: Number(bottom ?? top) - Number(top) + 1 }, (_, r) =>
      Array.from({ length: last - first + 1 }, (_, c) => shown(read(`${tab}!${String.fromCharCode(first + c)}${Number(top) + r}`))))]
  })) as ParityValues
}
