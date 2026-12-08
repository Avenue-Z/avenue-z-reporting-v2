import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
const getClientBySlug = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (s: string) => getClientBySlug(s) }))

import { AI_BOT_TYPES, crawlerVisitsByPath, getProfoundCrawlerVisits, isNonPagePath, MAX_PATH_LENGTH, MAX_PATHS, ROW_LIMIT } from './crawler-visits'

type Row = { metrics: number[]; dimensions: (string | null)[] }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const page = (data: Row[], total: number) => json(200, { info: { total_rows: total }, data })
/** The first-tracked-day response: one `date` row, or none. */
const firstDay = (day: string | null) => page(day ? [{ metrics: [1], dimensions: [`${day}T00:00:00`] }] : [], day ? 1 : 0)
const bodyOf = (call: unknown[]) => JSON.parse((call[1] as { body: string }).body)

describe('crawlerVisitsByPath', () => {
  test('keys by urlJoinKey and sums paths that normalize the same', () => {
    expect(crawlerVisitsByPath([
      { metrics: [5], dimensions: ['/blog/a/'] },
      { metrics: [2], dimensions: ['/blog/a'] },
      { metrics: [7], dimensions: ['/'] },
    ])).toEqual({ '/blog/a': 7, '/': 7 })
  })
  test('skips rows with no path, a non-numeric count, or a non-page path', () => {
    expect(crawlerVisitsByPath([
      { metrics: [3], dimensions: [null] },
      { metrics: [3], dimensions: [''] },
      { metrics: [Number.NaN], dimensions: ['/x'] },
      { metrics: [], dimensions: ['/y'] },
      { metrics: [9], dimensions: ['/robots.txt'] },
      { metrics: [1], dimensions: ['/z'] },
    ])).toEqual({ '/z': 1 })
  })
})

describe('isNonPagePath', () => {
  test.each([
    '/robots.txt', '/sitemap_index.xml', '/sitemap.xml', '/post-sitemap.xml', '/wp-json/oembed/1.0/embed',
    '/wp-content/uploads/a.png', '/wp-includes/js/x.js', '/wp-admin', '/feed', '/blog/feed', '/xmlrpc.php', '/wp-login.php', '/blog/wp-cron.php',
    '/.env', '/favicon.ico', '/llms.txt', '/assets/app.css', '/files/guide.pdf',
  ])('%s is not a page', (p) => expect(isNonPagePath(p)).toBe(true))
  test.each(['/', '/blog/a', '/feedback', '/sitemap-guide-for-brokers', '/about.html', '/wp-guide', '/index.php', '/products.php'])(
    '%s is a page', (p) => expect(isNonPagePath(p)).toBe(false),
  )
})

describe('getProfoundCrawlerVisits', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    getClientBySlug.mockResolvedValue({ slug: 'acme', domain: 'acme.com' })
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('PROFOUND_AI_ACCESS_TOKEN', 'test-key')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

  test('asks for the first tracked day, then AI bot visits per page over the range', async () => {
    fetchMock.mockResolvedValueOnce(firstDay('2026-03-01')).mockResolvedValueOnce(page([{ metrics: [4], dimensions: ['/a'] }], 1))
    const out = await getProfoundCrawlerVisits('acme', '2026-09-15', '2026-10-14')
    expect(out).toEqual({ status: 'ok', domain: 'acme.com', byPath: { '/a': 4 }, from: '2026-09-15' })
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.tryprofound.com/v2/reports/bots')
    const filters = [{ field: 'bot_type', operator: 'in', value: [...AI_BOT_TYPES] }]
    expect(bodyOf(fetchMock.mock.calls[0])).toMatchObject({ domain: 'acme.com', dimensions: ['date'], order_by: { date: 'asc' }, pagination: { limit: 1 }, filters })
    expect(bodyOf(fetchMock.mock.calls[0]).end_date).toBeUndefined() // all data to date
    expect(bodyOf(fetchMock.mock.calls[1])).toMatchObject({
      domain: 'acme.com',
      start_date: '2026-09-15',
      end_date: '2026-10-14 23:59:59', // includes the last day; a bare date is midnight
      metrics: ['count'],
      dimensions: ['path'],
      order_by: { count: 'desc', path: 'asc' }, // busiest first, deterministic on ties
      filters,
      pagination: { limit: ROW_LIMIT },
    })
    expect(AI_BOT_TYPES).toEqual(['ai_assistant', 'ai_training', 'ai_agent'])
  })

  test('a range starting before tracking began is measured from the first tracked day', async () => {
    fetchMock.mockResolvedValueOnce(firstDay('2026-03-04')).mockResolvedValueOnce(page([{ metrics: [1], dimensions: ['/a'] }], 1))
    const out = await getProfoundCrawlerVisits('acme', '2026-01-01', '2026-06-30')
    expect(out).toMatchObject({ status: 'ok', from: '2026-03-04' })
    expect(bodyOf(fetchMock.mock.calls[1]).start_date).toBe('2026-03-04')
  })

  test('a range that ends before tracking began says so, with no per-page call', async () => {
    fetchMock.mockResolvedValueOnce(firstDay('2026-03-04'))
    expect(await getProfoundCrawlerVisits('acme', '2025-06-01', '2025-12-31')).toEqual({ status: 'not-tracked-yet', trackedFrom: '2026-03-04' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('a site with no AI crawler data at all is measured over the full range (zero visits)', async () => {
    fetchMock.mockResolvedValueOnce(firstDay(null)).mockResolvedValueOnce(page([], 0))
    expect(await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).toEqual({ status: 'ok', domain: 'acme.com', byPath: {}, from: '2026-11-01' })
  })

  test('one per-page request; keeps only the MAX_PATHS busiest pages, and logs it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const rows = Array.from({ length: MAX_PATHS + 10 }, (_, i) => ({ metrics: [MAX_PATHS + 10 - i], dimensions: [`/p${i}`] }))
    fetchMock.mockResolvedValueOnce(firstDay('2026-01-01')).mockResolvedValueOnce(page(rows, 80_000))
    const out = await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    if (out.status !== 'ok') throw new Error('expected ok')
    expect(Object.keys(out.byPath)).toHaveLength(MAX_PATHS)
    expect(out.byPath['/p0']).toBe(MAX_PATHS + 10) // busiest kept
    expect(out.byPath[`/p${MAX_PATHS + 9}`]).toBeUndefined() // least crawled dropped
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('kept the'))
    warn.mockRestore()
  })

  test('the cached result stays under the 2 MB data-cache limit, even with worst-case-length paths', () => {
    const rows = Array.from({ length: ROW_LIMIT }, (_, i) => ({
      metrics: [9_999_999],
      dimensions: [`/${'x'.repeat(MAX_PATH_LENGTH - 7)}${String(i).padStart(6, '0')}`], // exactly MAX_PATH_LENGTH
    }))
    const byPath = crawlerVisitsByPath(rows)
    expect(Object.keys(byPath).length).toBeGreaterThan(0)
    const stored = { status: 'ok', domain: 'acme.com', byPath, from: '2026-01-01' }
    expect(JSON.stringify(stored).length).toBeLessThan(2 * 1024 * 1024)
  })

  test('the 2 MB bound holds for multi-byte paths too (bytes, not characters)', () => {
    // 3-byte characters: 170 of them is 510 bytes, just under MAX_PATH_LENGTH.
    const rows = Array.from({ length: ROW_LIMIT }, (_, i) => ({
      metrics: [9_999_999],
      dimensions: [`/${'€'.repeat(168)}${String(i).padStart(6, '0')}`],
    }))
    const byPath = crawlerVisitsByPath(rows)
    expect(Object.keys(byPath).length).toBeGreaterThan(0)
    const stored = JSON.stringify({ status: 'ok', domain: 'acme.com', byPath, from: '2026-01-01' })
    expect(Buffer.byteLength(stored)).toBeLessThan(2 * 1024 * 1024)
  })

  test('over-long paths are dropped as junk', () => {
    expect(crawlerVisitsByPath([
      { metrics: [5], dimensions: [`/${'a'.repeat(MAX_PATH_LENGTH)}`] },
      { metrics: [1], dimensions: ['/real-page'] },
    ])).toEqual({ '/real-page': 1 })
  })

  test('a small site is not logged as trimmed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    fetchMock.mockResolvedValueOnce(firstDay('2026-01-01')).mockResolvedValueOnce(page([{ metrics: [1], dimensions: ['/a'] }], 1))
    await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  test('a client with no domain is not connected, with no API call', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'acme', domain: null })
    expect(await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).toEqual({ status: 'not-connected' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('403 (domain not in our Profound account) is not connected, not an error', async () => {
    fetchMock.mockResolvedValueOnce(json(403, { detail: 'Access to this domain is forbidden for the user' }))
    expect(await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).toEqual({ status: 'not-connected' })
  })

  test('any other failure throws, naming the client and status', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { detail: 'bad key' }))
    await expect(getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).rejects.toThrow(/acme.*401/)
    fetchMock.mockResolvedValueOnce(firstDay('2026-01-01')).mockResolvedValueOnce(json(503, { detail: 'too broad' }))
    await expect(getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).rejects.toThrow(/acme.*503/)
  })

  test('a 200 with no data array throws rather than reading as zero visits', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { info: {} }))
    await expect(getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).rejects.toThrow(/acme/)
  })
})
