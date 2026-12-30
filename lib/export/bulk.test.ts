import { expect, test, vi } from 'vitest'
import { bulkFilename, bulkRequest, runBulkExport, type PageResult } from './bulk'
import type { ExportPage } from './pages'

const page = (section: ExportPage['section'], subsection: string | null = null): ExportPage =>
  ({ key: `${section}:${subsection ?? ''}`, section, subsection, reportTitle: section, label: subsection ?? 'Overview' })
const RANGES = { clientSlug: 'renaissance', dateRange: '2026-09-01:2026-09-30', compareRange: 'previous_period', models: 'ChatGPT,Gemini', fromSection: 'paid-media', lockedMonths: false }
const BODY = { clientSlug: RANGES.clientSlug, dateRange: RANGES.dateRange, compareRange: RANGES.compareRange, models: RANGES.models }

// Spec 2026-10-14 B5: every page takes the current page's raw ranges, except the Executive Overview's fixed window
// (#354), and only AEO pages take the models filter.
test('the Executive Overview always posts its fixed window and no comparison', () => {
  expect(bulkRequest(page('executive-overview'), RANGES)).toEqual({
    clientSlug: 'renaissance', section: 'executive-overview', subsection: null, dateRange: 'last_30_days', compareRange: null, models: null,
  })
})

test('an AEO page posts the ranges and the models filter', () => {
  expect(bulkRequest(page('peec-ai', 'pr-influence'), RANGES)).toEqual({ ...BODY, section: 'peec-ai', subsection: 'pr-influence' })
})

test('a Paid Media or Organic Social page posts the ranges and no models filter', () => {
  expect(bulkRequest(page('paid-media', 'meta'), RANGES)).toEqual({ ...BODY, section: 'paid-media', subsection: 'meta', models: null })
  expect(bulkRequest(page('organic-social'), RANGES)).toMatchObject({ dateRange: RANGES.dateRange, compareRange: RANGES.compareRange, models: null })
})

// B5, as the sidebar carries ranges (carriesRange): for a client with locked Organic Social months, the range does not
// cross between Organic Social and the other reports; the page across takes its default (Organic Social: its month).
test('with locked months, the range does not cross between Organic Social and the other reports', () => {
  const locked = { ...RANGES, lockedMonths: true }
  expect(bulkRequest(page('organic-social'), locked)).toMatchObject({ dateRange: 'last_30_days', compareRange: null })
  expect(bulkRequest(page('paid-media'), locked)).toMatchObject({ dateRange: RANGES.dateRange, compareRange: RANGES.compareRange })
  const fromOrganic = { ...locked, fromSection: 'organic-social', dateRange: 'custom:2026-09-01,2026-09-30' }
  expect(bulkRequest(page('organic-social', 'organic-instagram'), fromOrganic)).toMatchObject({ dateRange: 'custom:2026-09-01,2026-09-30', compareRange: RANGES.compareRange })
  expect(bulkRequest(page('peec-ai'), fromOrganic)).toMatchObject({ dateRange: 'last_30_days', compareRange: null })
})

// B4: dated in the requester's timezone, like the single-page name.
test("the combined file's name says how many pages it holds", () => {
  expect(bulkFilename('Renaissance', 3, new Date('2026-10-14T15:00:00Z'), 'America/New_York')).toBe('Renaissance – Report (3 pages) – 2026-10-14.pdf')
  expect(bulkFilename('Renaissance', 3, new Date('2026-10-15T02:00:00Z'), 'America/New_York')).toBe('Renaissance – Report (3 pages) – 2026-10-14.pdf')
})

const ok = (n: number): PageResult => ({ ok: true, pdf: new ArrayBuffer(n), filename: `${n}.pdf` })

// B6: one page at a time, in order, with progress before each.
test('pages are exported one at a time, in order, with progress before each', async () => {
  const pages = [page('executive-overview'), page('peec-ai'), page('paid-media')]
  const log: string[] = []
  let inFlight = 0
  const exportOne = vi.fn(async (p: ExportPage) => {
    inFlight++
    expect(inFlight).toBe(1)
    log.push(`export ${p.key}`)
    await new Promise((r) => setTimeout(r, 1))
    inFlight--
    return ok(1)
  })
  const results = await runBulkExport(pages, exportOne, { onProgress: (i, p) => log.push(`progress ${i} ${p.key}`) })
  expect(log).toEqual([
    'progress 0 executive-overview:', 'export executive-overview:',
    'progress 1 peec-ai:', 'export peec-ai:',
    'progress 2 paid-media:', 'export paid-media:',
  ])
  expect(results.results.map((r) => r.page)).toEqual(pages)
  expect(results.cancelled).toBe(false)
})

// B7: a failure is kept and the run carries on.
test('a failed page is recorded and the run carries on', async () => {
  const pages = [page('executive-overview'), page('peec-ai'), page('paid-media')]
  const { results } = await runBulkExport(pages, async (p) => (p.section === 'peec-ai' ? { ok: false, error: 'This report is still loading.' } : ok(2)), {})
  expect(results.map((r) => r.result.ok)).toEqual([true, false, true])
  expect(results[1].result).toEqual({ ok: false, error: 'This report is still loading.' })
})

test('the signal is passed to each export', async () => {
  const abort = new AbortController()
  const exportOne = vi.fn(async () => ok(1))
  await runBulkExport([page('peec-ai')], exportOne, { signal: abort.signal })
  expect(exportOne).toHaveBeenCalledWith(expect.objectContaining({ section: 'peec-ai' }), abort.signal)
})

// B6: Cancel stops the run: no further page is exported. Thomas, #386 export-pdf-button.tsx:311: the pages it finished
// come back with it, so the person can still download them.
test('cancelling stops before the next page and hands back the pages it finished', async () => {
  const abort = new AbortController()
  const exportOne = vi.fn(async () => {
    abort.abort()
    return ok(1)
  })
  const run = await runBulkExport([page('executive-overview'), page('peec-ai')], exportOne, { signal: abort.signal })
  expect(exportOne).toHaveBeenCalledTimes(1)
  expect(run.cancelled).toBe(true)
  expect(run.results.map((r) => r.page.key)).toEqual(['executive-overview:'])
})

test('a page cancelled mid-request is left out; the pages before it come back', async () => {
  const abort = new AbortController()
  const run = await runBulkExport([page('executive-overview'), page('peec-ai'), page('paid-media')], async (p) => {
    if (p.section === 'executive-overview') return ok(1)
    abort.abort()
    throw new DOMException('Aborted', 'AbortError')
  }, { signal: abort.signal })
  expect(run).toEqual({ cancelled: true, results: [{ page: page('executive-overview'), result: ok(1) }] })
})

test('an error that is not a cancel still rejects the run', async () => {
  const run = runBulkExport([page('peec-ai')], async () => { throw new Error('a bug') }, { signal: new AbortController().signal })
  await expect(run).rejects.toThrow('a bug')
})

// The AEO Informed Social tab (plan Task 10): only its own page takes the range the export was started with.
test('only the AEO Informed Social page takes aeo; every other body is unchanged', () => {
  const withAeo = { ...RANGES, fromSection: 'organic-social', aeo: 'all' as const }
  expect(bulkRequest(page('organic-social', 'organic-aeo-informed'), withAeo)).toMatchObject({ subsection: 'organic-aeo-informed', aeo: 'all' })
  for (const p of [page('organic-social'), page('organic-social', 'organic-instagram'), page('peec-ai'), page('paid-media', 'meta'), page('executive-overview')]) {
    const body = bulkRequest(p, withAeo)
    expect('aeo' in body, p.key).toBe(false)
  }
  const fromElsewhere = bulkRequest(page('organic-social', 'organic-aeo-informed'), { ...RANGES, fromSection: 'organic-social' })
  expect('aeo' in fromElsewhere).toBe(false)
})

// AEO Overview v2 (final review C1): the Overview exports through the bulk picker, so its Show deltas switch and trend selection
// must reach its own request; every other page's body is unchanged.
test('only the AEO Overview page takes deltas and aeoTrend', () => {
  const fromOverview = { ...RANGES, fromSection: 'peec-ai', deltas: 'off' as const, aeoTrend: 'guardian,amwins' }
  expect(bulkRequest(page('peec-ai'), fromOverview)).toEqual({
    ...BODY, section: 'peec-ai', subsection: null, deltas: 'off', aeoTrend: 'guardian,amwins',
  })
  for (const p of [page('peec-ai', 'pr-influence'), page('peec-ai', 'content-impact'), page('paid-media', 'meta'), page('organic-social'), page('executive-overview')]) {
    const body = bulkRequest(p, fromOverview)
    expect('deltas' in body || 'aeoTrend' in body, p.key).toBe(false)
  }
})

test('the AEO Overview page without deltas or aeoTrend in the ranges carries neither key', () => {
  const body = bulkRequest(page('peec-ai'), { ...RANGES, fromSection: 'peec-ai' })
  expect('deltas' in body || 'aeoTrend' in body).toBe(false)
})

// AEO Overview v2 (slice 3): the topic matrix's mode reaches the Overview's own request only.
test('only the AEO Overview page takes aeoMatrix', () => {
  const fromOverview = { ...RANGES, fromSection: 'peec-ai', aeoMatrix: 'platforms' as const }
  expect(bulkRequest(page('peec-ai'), fromOverview)).toEqual({ ...BODY, section: 'peec-ai', subsection: null, aeoMatrix: 'platforms' })
  for (const p of [page('peec-ai', 'pr-influence'), page('peec-ai', 'content-impact'), page('paid-media', 'meta'), page('organic-social'), page('executive-overview')]) {
    expect('aeoMatrix' in bulkRequest(p, fromOverview), p.key).toBe(false)
  }
  expect('aeoMatrix' in bulkRequest(page('peec-ai'), { ...RANGES, fromSection: 'peec-ai' })).toBe(false)
})

// AEO Overview v2 (slice 5): the gauge grid's metric reaches the Overview's own request only.
test('only the AEO Overview page takes aeoGauge', () => {
  const fromOverview = { ...RANGES, fromSection: 'peec-ai', aeoGauge: 'source' as const }
  expect(bulkRequest(page('peec-ai'), fromOverview)).toEqual({ ...BODY, section: 'peec-ai', subsection: null, aeoGauge: 'source' })
  for (const p of [page('peec-ai', 'pr-influence'), page('peec-ai', 'content-impact'), page('paid-media', 'meta'), page('organic-social'), page('executive-overview')]) {
    expect('aeoGauge' in bulkRequest(p, fromOverview), p.key).toBe(false)
  }
  expect('aeoGauge' in bulkRequest(page('peec-ai'), { ...RANGES, fromSection: 'peec-ai' })).toBe(false)
})

// The Technical Audit snapshot the export started from goes to that page only; every other body is as it was.
test('the Technical Audit page takes the snapshot the export started from, and only it', () => {
  const r = { ...RANGES, snapshot: '2026-10-01' }
  expect(bulkRequest(page('peec-ai', 'technical-audit'), r)).toEqual({ ...BODY, section: 'peec-ai', subsection: 'technical-audit', snapshot: '2026-10-01' })
  expect(bulkRequest(page('peec-ai', 'pr-influence'), r)).toEqual({ ...BODY, section: 'peec-ai', subsection: 'pr-influence' })
  expect(bulkRequest(page('peec-ai', 'technical-audit'), RANGES)).toEqual({ ...BODY, section: 'peec-ai', subsection: 'technical-audit' })
})

test('only the Social Listening page takes slCols; every other body is unchanged', () => {
  const withCols = { ...RANGES, fromSection: 'organic-social', slCols: 'b-ytd' }
  expect(bulkRequest(page('organic-social', 'organic-social-listening'), withCols)).toMatchObject({ subsection: 'organic-social-listening', slCols: 'b-ytd' })
  for (const p of [page('organic-social'), page('organic-social', 'organic-aeo-informed'), page('peec-ai'), page('paid-media', 'meta'), page('executive-overview')]) {
    expect('slCols' in bulkRequest(p, withCols), p.key).toBe(false)
  }
  expect('slCols' in bulkRequest(page('organic-social', 'organic-social-listening'), { ...RANGES, fromSection: 'organic-social' })).toBe(false)
})

test('only the Social Listening page takes slSort; every other body is unchanged', () => {
  const withSort = { ...RANGES, fromSection: 'organic-social', slSort: 'engagement' as const }
  expect(bulkRequest(page('organic-social', 'organic-social-listening'), withSort)).toMatchObject({ subsection: 'organic-social-listening', slSort: 'engagement' })
  for (const p of [page('organic-social'), page('organic-social', 'organic-aeo-informed'), page('peec-ai'), page('executive-overview')]) {
    expect('slSort' in bulkRequest(p, withSort), p.key).toBe(false)
  }
})

// PR 532 review, finding 1: a bulk export started on the AEO Overview with No Comparison keeps `none` on the AEO
// pages only; every other page gets no comparison value, so it opens on its own default.
test('compareRange none reaches the AEO pages only', () => {
  const none = { ...RANGES, compareRange: 'none', fromSection: 'peec-ai' }
  expect(bulkRequest(page('peec-ai'), none).compareRange).toBe('none')
  expect(bulkRequest(page('peec-ai', 'content-impact'), none).compareRange).toBe('none')
  for (const p of [page('paid-media'), page('paid-media', 'meta'), page('paid-media', 'linkedin'), page('paid-media', 'paid-search'), page('organic-social'), page('organic-social', 'organic-instagram')]) {
    expect(bulkRequest(p, none), p.key).toMatchObject({ dateRange: RANGES.dateRange, compareRange: null })
  }
})

test.each(['previous_year', 'previous_period', 'custom:2026-08-01,2026-08-31'])('compareRange %s is carried to every page unchanged', (compareRange) => {
  const r = { ...RANGES, compareRange, fromSection: 'peec-ai' }
  for (const p of [page('peec-ai'), page('paid-media', 'meta'), page('organic-social')]) expect(bulkRequest(p, r).compareRange).toBe(compareRange)
})

test('only the Social Listening page takes slBrand; every other body is unchanged', () => {
  const r = { ...RANGES, fromSection: 'organic-social', slBrand: 'unowned' as const }
  expect(bulkRequest(page('organic-social', 'organic-social-listening'), r)).toMatchObject({ slBrand: 'unowned' })
  for (const p of [page('organic-social', 'organic-instagram'), page('organic-social', null), page('peec-ai', null)]) expect(bulkRequest(p, r)).not.toHaveProperty('slBrand')
  expect(bulkRequest(page('organic-social', 'organic-social-listening'), { ...RANGES, fromSection: 'organic-social' })).not.toHaveProperty('slBrand')
})
