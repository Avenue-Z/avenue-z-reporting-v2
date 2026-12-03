import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as XLSX from 'xlsx'
import { MAX_GSC_BYTES, detectGscReport, parseGscCwv, parseGscPageIndexing } from './gsc-export'

// Real Renaissance exports, downloaded from Search Console on 2026-12-02.
const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '__fixtures__', name)))
const indexing = fixture('gsc-page-indexing.xlsx')
const mobile = fixture('gsc-cwv-mobile.xlsx')
const desktop = fixture('gsc-cwv-desktop.xlsx')

type Aoa = (string | number | null)[][]
/** A workbook shaped like a GSC export, written by SheetJS. `created` sets docProps/core.xml's created date. */
function workbook(sheets: Record<string, Aoa>, created?: Date): Uint8Array {
  const wb = XLSX.utils.book_new()
  for (const [name, aoa] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name)
  wb.Props = created ? { CreatedDate: created } : {}
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
}

const indexingSheets = (over: Partial<Record<string, Aoa>> = {}): Record<string, Aoa> => ({
  Chart: [['Date', 'Not indexed', 'Indexed', 'Impressions'], ['2026-11-01', 10, 20, 5], ['2026-11-02', 11, 21, 6]],
  'Critical issues': [['Reason', 'Source', 'Validation', 'Pages'], ['Not found (404)', 'Website', 'Not Started', 11]],
  'Non-critical issues': [['Reason', 'Source', 'Validation', 'Pages']],
  Metadata: [['Property', 'Value'], ['Sitemap', 'All known pages']],
  ...Object.fromEntries(Object.entries(over).filter(([, v]) => v !== undefined)),
})

const cwvSheets = (device: string | null, over: Partial<Record<string, Aoa>> = {}): Record<string, Aoa> => ({
  Chart: [['Date', 'Poor', 'Need improvement', 'Good'], [46355, 1, 2, 3], [46356, 4, 5, 6]],
  Table: [['Severity', 'Issue', 'Validation', 'URLs'], ['Poor', 'LCP issue: longer than 4s (mobile)', 'Not Started', 4]],
  Metadata: device === null ? [['Property', 'Value']] : [['Property', 'Value'], ['Device', device]],
  ...Object.fromEntries(Object.entries(over).filter(([, v]) => v !== undefined)),
})

const MARKER = 'zz-file-text-marker'

describe('detectGscReport', () => {
  it('identifies each fixture by content', () => {
    expect(detectGscReport(indexing)).toBe('page_indexing')
    expect(detectGscReport(mobile)).toBe('cwv_mobile')
    expect(detectGscReport(desktop)).toBe('cwv_desktop')
  })

  it('returns null for a CSV, a non-workbook zip, an unknown workbook and an empty file', () => {
    expect(detectGscReport(new TextEncoder().encode('Date,Poor,Need improvement,Good\n2026-11-30,0,0,1\n'))).toBeNull()
    expect(detectGscReport(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]))).toBeNull()
    expect(detectGscReport(workbook({ Sheet1: [['a', 'b'], [1, 2]] }))).toBeNull()
    expect(detectGscReport(new Uint8Array())).toBeNull()
  })

  it('returns null for a CWV export that does not name its device', () => {
    expect(detectGscReport(workbook(cwvSheets(null)))).toBeNull()
  })
})

describe('parseGscPageIndexing', () => {
  it('reads totals, reasons and the export date from the real export', () => {
    const r = parseGscPageIndexing(indexing)
    if (!r.ok) throw new Error(r.reason)
    expect(r.value.exportDate).toBe('2026-12-02')
    expect(r.value.indexed).toBe(1089)
    expect(r.value.notIndexed).toBe(965)
    expect(r.value.issues).toHaveLength(14)
    expect(r.value.issues.filter((i) => i.urlCount > 0)).toHaveLength(13)
    expect(r.value.issues.reduce((s, i) => s + i.urlCount, 0)).toBe(965)
    expect(r.value.issues).toContainEqual({ source: 'gsc_indexing', nativeName: 'Not found (404)', nativeSeverity: '', urlCount: 119 })
    expect(r.value.issues).toContainEqual({ source: 'gsc_indexing', nativeName: 'Excluded by ‘noindex’ tag', nativeSeverity: '', urlCount: 54 })
    expect(r.value.issues).toContainEqual({ source: 'gsc_indexing', nativeName: 'Server error (5xx)', nativeSeverity: '', urlCount: 0 })
  })

  it('refuses each CWV export, naming its slot', () => {
    expect(parseGscPageIndexing(mobile)).toEqual({ ok: false, reason: 'This is the Core Web Vitals mobile export; upload it in the mobile slot.' })
    expect(parseGscPageIndexing(desktop)).toEqual({ ok: false, reason: 'This is the Core Web Vitals desktop export; upload it in the desktop slot.' })
  })

  it('refuses a non-xlsx file, an unreadable zip and an oversized file', () => {
    const notXlsx = { ok: false, reason: "This isn't an Excel (.xlsx) file. Download the Excel export from Search Console." }
    expect(parseGscPageIndexing(new TextEncoder().encode('Date,Not indexed,Indexed\n2026-11-26,965,1089\n'))).toEqual(notXlsx)
    expect(parseGscPageIndexing(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 9, 9, 9, 9]))).toEqual({
      ok: false, reason: "This file can't be read as an Excel workbook. Download the Excel export from Search Console again.",
    })
    const big = new Uint8Array(MAX_GSC_BYTES + 1)
    big.set(indexing)
    expect(parseGscPageIndexing(big)).toEqual({ ok: false, reason: 'The file is larger than 2 MB.' })
  })

  it('refuses a workbook that is not a GSC export', () => {
    expect(parseGscPageIndexing(workbook({ Sheet1: [['a'], [1]] }))).toEqual({
      ok: false, reason: "This isn't a Search Console Page indexing export.",
    })
  })

  it('refuses an export filtered to a sitemap', () => {
    const bytes = workbook(indexingSheets({ Metadata: [['Property', 'Value'], ['Sitemap', 'https://example.com/sitemap.xml']] }))
    expect(parseGscPageIndexing(bytes)).toEqual({
      ok: false, reason: 'This Page indexing export is filtered to a sitemap. Choose All known pages in Search Console and export again.',
    })
  })

  it('uses the latest dated row with counts, whatever the row order, and skips a blank day', () => {
    const r = parseGscPageIndexing(workbook(indexingSheets({
      Chart: [['Date', 'Not indexed', 'Indexed'], ['2026-11-03', '', ''], ['2026-11-02', 30, 40], ['2026-11-01', 10, 20]],
    })))
    expect(r).toMatchObject({ ok: true, value: { notIndexed: 30, indexed: 40 } })
  })

  it('refuses two rows for the latest day with different counts, whatever their order (Thomas, #617)', () => {
    const chart = (a: [number, number], b: [number, number]): Aoa =>
      [['Date', 'Not indexed', 'Indexed'], ['2026-11-25', 1, 2], ['2026-11-26', ...a], ['2026-11-26', ...b]]
    const conflict = { ok: false, reason: "The export's Chart sheet has a row the page can't read." }
    expect(parseGscPageIndexing(workbook(indexingSheets({ Chart: chart([12, 34], [56, 78]) })))).toEqual(conflict)
    expect(parseGscPageIndexing(workbook(indexingSheets({ Chart: chart([56, 78], [12, 34]) })))).toEqual(conflict)
    expect(parseGscPageIndexing(workbook(indexingSheets({ Chart: chart([12, 34], [12, 34]) })))).toMatchObject({
      ok: true, value: { notIndexed: 12, indexed: 34 },
    })
  })

  it('accepts a conflicting duplicate of an earlier day: only the published day is checked', () => {
    const chart: Aoa = [['Date', 'Not indexed', 'Indexed'], ['2026-11-25', 1, 2], ['2026-11-25', 3, 4], ['2026-11-26', 5, 6]]
    expect(parseGscPageIndexing(workbook(indexingSheets({ Chart: chart })))).toMatchObject({ ok: true, value: { notIndexed: 5, indexed: 6 } })
  })

  it('refuses an export whose Metadata does not say it covers All known pages (Paul, #617)', () => {
    const unscoped = {
      ok: false,
      reason: "This Page indexing export doesn't say which pages it covers. Choose All known pages in Search Console and export again.",
    }
    const noSheet = indexingSheets()
    delete noSheet.Metadata
    expect(parseGscPageIndexing(workbook(noSheet))).toEqual(unscoped)
    expect(parseGscPageIndexing(workbook(indexingSheets({ Metadata: [['Property', 'Value']] })))).toEqual(unscoped)
    expect(parseGscPageIndexing(workbook(indexingSheets({ Metadata: [['Property', 'Value'], ['Sitemap', '']] })))).toEqual(unscoped)
  })

  it('refuses contradictory Sitemap rows in either order; an identical repeat is accepted (Thomas, #617)', () => {
    const unscoped = {
      ok: false,
      reason: "This Page indexing export doesn't say which pages it covers. Choose All known pages in Search Console and export again.",
    }
    const meta = (a: string, b: string): Aoa => [['Property', 'Value'], ['Sitemap', a], ['Sitemap', b]]
    const map = 'https://example.com/sitemap.xml'
    expect(parseGscPageIndexing(workbook(indexingSheets({ Metadata: meta(map, 'All known pages') })))).toEqual(unscoped)
    expect(parseGscPageIndexing(workbook(indexingSheets({ Metadata: meta('All known pages', map) })))).toEqual(unscoped)
    expect(parseGscPageIndexing(workbook(indexingSheets({ Metadata: meta('All known pages', 'all known pages') })))).toMatchObject({ ok: true })
  })

  it('reads reasons from both issue sheets and tolerates a missing Non-critical sheet', () => {
    const both = parseGscPageIndexing(workbook(indexingSheets({
      'Non-critical issues': [['Reason', 'Source', 'Validation', 'Pages'], ['Indexed, though blocked by robots.txt', 'Website', 'N/A', 2]],
    })))
    if (!both.ok) throw new Error(both.reason)
    expect(both.value.issues.map((i) => [i.nativeName, i.urlCount])).toEqual([['Not found (404)', 11], ['Indexed, though blocked by robots.txt', 2]])
    const sheets = indexingSheets()
    delete sheets['Non-critical issues']
    expect(parseGscPageIndexing(workbook(sheets)).ok).toBe(true)
  })

  it('refuses malformed counts without quoting the file', () => {
    const cases: Partial<Record<string, Aoa>>[] = [
      { Chart: [['Date', 'Not indexed', 'Indexed'], [MARKER, 1, 2]] },
      { Chart: [['Date', 'Not indexed', 'Indexed'], ['2026-11-01', -1, 2]] },
      { Chart: [['Date', 'Not indexed', 'Indexed'], ['2026-11-01', 1.5, 2]] },
      { Chart: [['Date', 'Not indexed', 'Indexed'], ['2026-11-01', MARKER, 2]] },
      { 'Critical issues': [['Reason', 'Source', 'Validation', 'Pages'], [MARKER, 'Website', 'N/A', MARKER]] },
      { 'Critical issues': [['Reason', 'Source', 'Validation', 'Pages'], [MARKER, 'Website', 'N/A', -3]] },
      { 'Critical issues': [['Reason', 'Source', 'Validation', 'Pages'], [MARKER.repeat(30), 'Website', 'N/A', 3]] },
      { 'Critical issues': [['Reason', 'Source', 'Validation', MARKER]] },
    ]
    for (const over of cases) {
      const r = parseGscPageIndexing(workbook(indexingSheets(over)))
      expect(r.ok, JSON.stringify(over)).toBe(false)
      if (!r.ok) expect(r.reason).not.toContain(MARKER)
    }
  })

  it('refuses a table with more rows than any real export', () => {
    const rows: Aoa = [['Reason', 'Source', 'Validation', 'Pages']]
    for (let i = 0; i < 501; i++) rows.push([`Reason ${i}`, 'Website', 'N/A', 1])
    expect(parseGscPageIndexing(workbook(indexingSheets({ 'Critical issues': rows })))).toEqual({
      ok: false, reason: "This Search Console export is larger than the page can read.",
    })
  })

  it('takes the export date from the file, else null (the upload falls back to today)', () => {
    const at = parseGscPageIndexing(workbook(indexingSheets(), new Date('2026-11-21T20:00:00Z')))
    expect(at).toMatchObject({ ok: true, value: { exportDate: '2026-11-21' } })
    expect(parseGscPageIndexing(workbook(indexingSheets()))).toMatchObject({ ok: true, value: { exportDate: null } })
  })
})

describe('parseGscCwv', () => {
  it('reads mobile counts from the real export', () => {
    const r = parseGscCwv(mobile, 'mobile')
    if (!r.ok) throw new Error(r.reason)
    expect(r.value).toMatchObject({ exportDate: '2026-12-02', device: 'mobile', poor: 0, ni: 0, good: 191 })
    expect(r.value.issues).toEqual([
      { source: 'gsc_cwv', nativeName: 'CLS issue: more than 0.1 (mobile)', nativeSeverity: 'Need improvement', urlCount: 0, device: 'mobile' },
      { source: 'gsc_cwv', nativeName: 'LCP issue: longer than 2.5s (mobile)', nativeSeverity: 'Need improvement', urlCount: 0, device: 'mobile' },
    ])
  })

  it('reads desktop counts from the real export', () => {
    const r = parseGscCwv(desktop, 'desktop')
    if (!r.ok) throw new Error(r.reason)
    expect(r.value).toMatchObject({ exportDate: '2026-12-02', device: 'desktop', poor: 0, ni: 9, good: 182 })
    expect(r.value.issues.filter((i) => i.urlCount > 0)).toEqual([
      { source: 'gsc_cwv', nativeName: 'CLS issue: more than 0.1 (desktop)', nativeSeverity: 'Need improvement', urlCount: 9, device: 'desktop' },
    ])
  })

  it('refuses the other device and the Page indexing export, naming the right slot', () => {
    expect(parseGscCwv(mobile, 'desktop')).toEqual({ ok: false, reason: 'This is the Core Web Vitals mobile export; upload it in the mobile slot.' })
    expect(parseGscCwv(desktop, 'mobile')).toEqual({ ok: false, reason: 'This is the Core Web Vitals desktop export; upload it in the desktop slot.' })
    expect(parseGscCwv(indexing, 'mobile')).toEqual({ ok: false, reason: 'This is the Page indexing export; upload it in the Page indexing slot.' })
  })

  it('refuses an export that does not name its device, or has no Metadata sheet', () => {
    const noDevice = { ok: false, reason: "This Core Web Vitals export doesn't say which device it is for. Export it again from Search Console." }
    expect(parseGscCwv(workbook(cwvSheets(null)), 'mobile')).toEqual(noDevice)
    const noSheet = cwvSheets('Mobile')
    delete noSheet.Metadata
    expect(parseGscCwv(workbook(noSheet), 'mobile')).toEqual(noDevice)
  })

  it('refuses contradictory Device rows in either order; an identical repeat is accepted', () => {
    const noDevice = { ok: false, reason: "This Core Web Vitals export doesn't say which device it is for. Export it again from Search Console." }
    const withDevices = (a: string, b: string) => ({ ...cwvSheets('Mobile'), Metadata: [['Property', 'Value'], ['Device', a], ['Device', b]] })
    expect(parseGscCwv(workbook(withDevices('Mobile', 'Desktop')), 'mobile')).toEqual(noDevice)
    expect(parseGscCwv(workbook(withDevices('Desktop', 'Mobile')), 'mobile')).toEqual(noDevice)
    expect(parseGscCwv(workbook(withDevices('Mobile', 'Mobile')), 'mobile')).toMatchObject({ ok: true })
  })

  it('refuses two rows for the latest day with different counts; identical rows are accepted', () => {
    const chart = (b: number[]): Aoa => [['Date', 'Poor', 'Need improvement', 'Good'], [46356, 1, 2, 3], [46356, ...b]]
    expect(parseGscCwv(workbook(cwvSheets('Mobile', { Chart: chart([1, 2, 4]) })), 'mobile')).toEqual({
      ok: false, reason: "The export's Chart sheet has a row the page can't read.",
    })
    expect(parseGscCwv(workbook(cwvSheets('Mobile', { Chart: chart([1, 2, 3]) })), 'mobile')).toMatchObject({
      ok: true, value: { poor: 1, ni: 2, good: 3 },
    })
  })

  it('reads a synthetic export with serial dates and the latest row', () => {
    const r = parseGscCwv(workbook(cwvSheets('Mobile')), 'mobile')
    expect(r).toMatchObject({ ok: true, value: { poor: 4, ni: 5, good: 6, issues: [{ nativeSeverity: 'Poor', urlCount: 4, device: 'mobile' }] } })
  })

  it('refuses malformed rows without quoting the file', () => {
    const cases: Partial<Record<string, Aoa>>[] = [
      { Chart: [['Date', 'Poor', 'Need improvement', 'Good'], [46356, MARKER, 1, 1]] },
      { Chart: [['Date', 'Poor', 'Need improvement']] },
      { Table: [['Severity', 'Issue', 'Validation', 'URLs'], [MARKER, 'x', 'N/A', 1]] },
      { Table: [['Severity', 'Issue', 'Validation', 'URLs'], ['Poor', MARKER, 'N/A', MARKER]] },
    ]
    for (const over of cases) {
      const r = parseGscCwv(workbook(cwvSheets('Mobile', over)), 'mobile')
      expect(r.ok, JSON.stringify(over)).toBe(false)
      if (!r.ok) expect(r.reason).not.toContain(MARKER)
    }
  })
})
