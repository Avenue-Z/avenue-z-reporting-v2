// Google Search Console Excel exports (.xlsx), uploaded by a strategist. Read from real Renaissance exports
// (2026-12-02, fixtures in __fixtures__/gsc-*.xlsx):
//
// Page indexing (Indexing → Pages → All known pages → Export → Download Excel)
//   Chart                 Date | Not indexed | Indexed | Impressions     Date is text 'YYYY-MM-DD'; a day can be blank
//   Critical issues       Reason | Source | Validation | Pages          the not-indexed reasons; Pages sums to Not indexed
//   Non-critical issues   Reason | Source | Validation | Pages          same columns, often empty
//   Metadata              Property | Value                             Sitemap = All known pages
// Core Web Vitals (Experience → Core Web Vitals → Mobile or Desktop → Open report → Export → Excel)
//   Chart                 Date | Poor | Need improvement | Good        Date is an Excel serial number
//   Table                 Severity | Issue | Validation | URLs         Issue names end in " (mobile)" / " (desktop)"
//   Metadata              Property | Value                             Device = Mobile | Desktop
//
// Both CWV exports download under the same file name, so the device comes from Metadata, never the file name. No
// export names its property or carries a date in Metadata; the export date is the workbook's created timestamp
// (docProps/core.xml, written by Search Console when it builds the file).
//
// The file is untrusted: size-capped, read with formulas/HTML/styles off, rows bounded, and every refusal reason is a
// fixed string that never quotes the file (the upload action returns it to the page).
import * as XLSX from 'xlsx'
import type { Device, GscCwvResult, GscIndexingResult, Parsed, SourceIssue } from './types'

export const MAX_GSC_BYTES = 2_097_152

/** Far above any real export (16 months of days; ~20 indexing reasons), so hitting it means this isn't one. */
const MAX_ROWS = 600
const MAX_ISSUE_ROWS = 500
const MAX_NAME_CHARS = 200
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]

type Report = 'page_indexing' | 'cwv_mobile' | 'cwv_desktop'
type Cell = string | number | boolean | null
type Sheet = Cell[][]

class Refusal extends Error {}
const refuse = (reason: string): never => {
  throw new Refusal(reason)
}

const TOO_BIG = 'The file is larger than 2 MB.'
const NOT_XLSX = "This isn't an Excel (.xlsx) file. Download the Excel export from Search Console."
const UNREADABLE = "This file can't be read as an Excel workbook. Download the Excel export from Search Console again."
const TOO_MANY_ROWS = 'This Search Console export is larger than the page can read.'
const NOT_INDEXING = "This isn't a Search Console Page indexing export."
const NOT_CWV = "This isn't a Search Console Core Web Vitals export."
const NO_DEVICE = "This Core Web Vitals export doesn't say which device it is for. Export it again from Search Console."
const FILTERED = 'This Page indexing export is filtered to a sitemap. Choose All known pages in Search Console and export again.'
const UNSCOPED = "This Page indexing export doesn't say which pages it covers. Choose All known pages in Search Console and export again."
const BAD_CHART ="The export's Chart sheet has a row the page can't read."
const NO_CHART_ROW = "The export's Chart sheet has no day with counts."
const BAD_ISSUES = "The export's issues table has a row the page can't read."
const WRONG_SLOT: Record<Report, string> = {
  page_indexing: 'This is the Page indexing export; upload it in the Page indexing slot.',
  cwv_mobile: 'This is the Core Web Vitals mobile export; upload it in the mobile slot.',
  cwv_desktop: 'This is the Core Web Vitals desktop export; upload it in the desktop slot.',
}

interface Book {
  sheets: Map<string, Sheet>
  createdDate: string | null
}

function cellValue(cell: XLSX.CellObject | undefined): Cell {
  if (!cell) return null
  // Strings, numbers and booleans only: error cells and anything else read as empty.
  if (cell.t === 's' || cell.t === 'n' || cell.t === 'b') return cell.v as Cell
  return null
}

function readBook(bytes: Uint8Array): Book {
  if (bytes.byteLength > MAX_GSC_BYTES) refuse(TOO_BIG)
  // An .xlsx is a zip. SheetJS would otherwise read any text (a CSV, an HTML page) as a one-sheet workbook.
  if (bytes.byteLength < ZIP_MAGIC.length || !ZIP_MAGIC.every((b, i) => bytes[i] === b)) refuse(NOT_XLSX)
  let wb: XLSX.WorkBook
  try {
    wb = XLSX.read(bytes, {
      type: 'array', dense: true, cellFormula: false, cellHTML: false, cellText: false, cellNF: false,
      cellStyles: false, cellDates: false, bookVBA: false, sheetStubs: false,
    })
  } catch {
    return refuse(UNREADABLE)
  }
  if (wb.SheetNames.length === 0 || wb.SheetNames.length > 10) refuse(UNREADABLE)
  const sheets = new Map<string, Sheet>()
  for (const name of wb.SheetNames) {
    const data = (wb.Sheets[name]?.['!data'] ?? []) as (XLSX.CellObject[] | undefined)[]
    if (data.length > MAX_ROWS) refuse(TOO_MANY_ROWS)
    sheets.set(name, data.map((row) => (row ? Array.from({ length: Math.min(row.length, 10) }, (_, c) => cellValue(row[c])) : [])))
  }
  const created = wb.Props?.CreatedDate
  const createdDate = created instanceof Date && !Number.isNaN(created.getTime()) ? created.toISOString().slice(0, 10) : null
  return { sheets, createdDate }
}

const text = (v: Cell | undefined) => (typeof v === 'string' ? v.trim() : '')
const blank = (v: Cell | undefined) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')

/** Column index of each wanted header in row 0, or null when any is missing. */
function columns<K extends string>(sheet: Sheet | undefined, want: Record<K, string>): Record<K, number> | null {
  if (!sheet) return null
  const header = (sheet[0] ?? []).map((h) => text(h).toLowerCase())
  const out = {} as Record<K, number>
  for (const [k, label] of Object.entries(want) as [K, string][]) {
    const i = header.indexOf(label.toLowerCase())
    if (i < 0) return null
    out[k] = i
  }
  return out
}

/** Property → value from the Metadata sheet, keys lower-cased. */
/** Metadata as key → value. A key repeated with a different value (ignoring case) maps to null: the scope is unclear. */
function metadata(sheet: Sheet | undefined): Map<string, string | null> {
  const out = new Map<string, string | null>()
  for (const row of (sheet ?? []).slice(1)) {
    const key = text(row[0]).toLowerCase()
    if (!key) continue
    const value = text(row[1])
    const seen = out.get(key)
    out.set(key, seen === undefined || seen?.toLowerCase() === value.toLowerCase() ? value : null)
  }
  return out
}

const INDEXING_CHART = { date: 'Date', notIndexed: 'Not indexed', indexed: 'Indexed' }
const CWV_CHART = { date: 'Date', poor: 'Poor', ni: 'Need improvement', good: 'Good' }
const REASON_TABLE = { name: 'Reason', count: 'Pages' }
const CWV_TABLE = { severity: 'Severity', name: 'Issue', count: 'URLs' }

function kindOf(book: Book): Report | 'cwv_unknown' | null {
  const { sheets } = book
  if (columns(sheets.get('Chart'), INDEXING_CHART) && columns(sheets.get('Critical issues'), REASON_TABLE)) return 'page_indexing'
  if (columns(sheets.get('Chart'), CWV_CHART) && columns(sheets.get('Table'), CWV_TABLE)) {
    const device = metadata(sheets.get('Metadata')).get('device')?.toLowerCase()
    return device === 'mobile' ? 'cwv_mobile' : device === 'desktop' ? 'cwv_desktop' : 'cwv_unknown'
  }
  return null
}

/** Which GSC export this is, from its sheets and Metadata; null when it isn't one (or a CWV export names no device). */
export function detectGscReport(bytes: Uint8Array): Report | null {
  try {
    const kind = kindOf(readBook(bytes))
    return kind === 'cwv_unknown' ? null : kind
  } catch {
    return null
  }
}

const isCount = (v: Cell | undefined): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0

/** 'YYYY-MM-DD' from a text date or an Excel serial; null for anything else. */
function isoDate(v: Cell | undefined): string | null {
  if (typeof v === 'string') return /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : null
  if (typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 2_958_466) {
    const d = XLSX.SSF.parse_date_code(v)
    return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null
  }
  return null
}

/**
 * The latest dated row whose counts are all present. A blank day is skipped; any other unreadable cell refuses. Two
 * rows for the latest day must agree, or the published counts would depend on row order (Thomas, #617); an identical
 * repeat is accepted, and a conflict on an earlier day is not checked since it is never published.
 */
function latestChartRow<K extends string>(sheet: Sheet, cols: Record<K | 'date', number>, counts: K[]): Record<K, number> {
  let best: { date: string; cells: number[] } | null = null
  let bestConflicts = false
  for (const row of sheet.slice(1)) {
    if (row.every((c) => blank(c))) continue
    const date = isoDate(row[cols.date])
    if (!date) return refuse(BAD_CHART)
    const cells = counts.map((k) => row[cols[k]])
    if (cells.every((c) => blank(c))) continue
    if (!cells.every(isCount)) return refuse(BAD_CHART)
    if (!best || date > best.date) {
      best = { date, cells }
      bestConflicts = false
    } else if (date === best.date && cells.some((c, i) => c !== best!.cells[i])) {
      bestConflicts = true
    }
  }
  if (!best) return refuse(NO_CHART_ROW)
  if (bestConflicts) return refuse(BAD_CHART)
  const { cells } = best
  return Object.fromEntries(counts.map((k, i) => [k, cells[i]])) as Record<K, number>
}

/** Data rows of an issues table: name and count, plus severity when asked. Blank rows are skipped. */
function issueRows(sheet: Sheet, cols: { name: number; count: number; severity?: number }): { name: string; count: number; severity: string }[] {
  const rows = sheet.slice(1).filter((r) => !r.every((c) => blank(c)))
  if (rows.length > MAX_ISSUE_ROWS) refuse(TOO_MANY_ROWS)
  return rows.map((r) => {
    const name = text(r[cols.name])
    const count = r[cols.count]
    if (!name || name.length > MAX_NAME_CHARS || !isCount(count)) refuse(BAD_ISSUES)
    const severity = cols.severity === undefined ? '' : text(r[cols.severity])
    return { name, count: count as number, severity }
  })
}

function run<T>(fn: () => T): Parsed<T> {
  try {
    return { ok: true, value: fn() }
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, reason: e.message }
    throw e
  }
}

/** The Page indexing export: the latest day's indexed / not-indexed totals and every reason row (zero counts kept). */
export function parseGscPageIndexing(bytes: Uint8Array): Parsed<GscIndexingResult> {
  return run(() => {
    const book = readBook(bytes)
    const kind = kindOf(book)
    if (kind === 'cwv_mobile' || kind === 'cwv_desktop') refuse(WRONG_SLOT[kind])
    if (kind !== 'page_indexing') refuse(NOT_INDEXING)
    // Only Metadata says the counts are property-wide, and every real export carries it (Paul, #617): no Sitemap
    // row, or Sitemap rows that disagree, is refused rather than assumed to be All known pages.
    const sitemap = metadata(book.sheets.get('Metadata')).get('sitemap')
    if (!sitemap) refuse(UNSCOPED)
    else if (sitemap.toLowerCase() !== 'all known pages') refuse(FILTERED)

    const chart = book.sheets.get('Chart')!
    const { indexed, notIndexed } = latestChartRow(chart, columns(chart, INDEXING_CHART)!, ['indexed', 'notIndexed'])
    const issues: SourceIssue[] = []
    for (const name of ['Critical issues', 'Non-critical issues']) {
      const sheet = book.sheets.get(name)
      if (!sheet) continue
      const cols = columns(sheet, REASON_TABLE) ?? refuse(BAD_ISSUES)
      for (const r of issueRows(sheet, cols)) {
        issues.push({ source: 'gsc_indexing', nativeName: r.name, nativeSeverity: '', urlCount: r.count })
      }
    }
    return { exportDate: book.createdDate, indexed, notIndexed, issues }
  })
}

/** A Core Web Vitals export for `device`: the latest day's poor / needs-improvement / good URLs and the issue rows. */
export function parseGscCwv(bytes: Uint8Array, device: Device): Parsed<GscCwvResult> {
  return run(() => {
    const book = readBook(bytes)
    const kind = kindOf(book)
    if (kind === null) refuse(NOT_CWV)
    else if (kind === 'cwv_unknown') refuse(NO_DEVICE)
    else if (kind !== `cwv_${device}`) refuse(WRONG_SLOT[kind])

    const chart = book.sheets.get('Chart')!
    const { poor, ni, good } = latestChartRow(chart, columns(chart, CWV_CHART)!, ['poor', 'ni', 'good'])
    const table = book.sheets.get('Table')!
    const issues: SourceIssue[] = issueRows(table, columns(table, CWV_TABLE)!).map((r) => {
      if (r.severity !== 'Poor' && r.severity !== 'Need improvement') refuse(BAD_ISSUES)
      return { source: 'gsc_cwv', nativeName: r.name, nativeSeverity: r.severity, urlCount: r.count, device }
    })
    return { exportDate: book.createdDate, device, poor, ni, good, issues }
  })
}
