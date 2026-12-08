import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// Records the cache key args, so a test can check the domain is part of the key.
const cacheKeys = vi.hoisted(() => [] as unknown[][])
vi.mock('@/lib/cache', () => ({
  cached: (_v: string, _n: string, fn: (...a: unknown[]) => unknown) => (...a: unknown[]) => { cacheKeys.push(a); return fn(...a) },
}))
const getClientBySlug = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (s: string) => getClientBySlug(s) }))

import { AI_BOT_TYPES, crawlerVisitsByPath, FEED_LAG_DAYS, getProfoundCrawlerVisits, isNonPagePath, MAX_PATH_LENGTH, MAX_PATHS, ROW_LIMIT } from './crawler-visits'

type Row = { metrics: number[]; dimensions: (string | null)[] }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const page = (data: Row[], total: number) => json(200, { info: { total_rows: total }, data })
/** A first- or last-tracked-day response: one `date` row, or none. */
const trackedDay = (day: string | null) => page(day ? [{ metrics: [1], dimensions: [`${day}T00:00:00`] }] : [], day ? 1 : 0)
const bodyOf = (call: unknown[]) => JSON.parse((call[1] as { body: string }).body)
type Body = { dimensions: string[]; order_by: { date?: string } }

/** Answers like Profound: the first/last tracked day queries by their order, the per-page query with `paths`. */
function profound(fetchMock: ReturnType<typeof vi.fn>, opts: { first: string | null; last: string | null; paths?: () => Response }) {
  fetchMock.mockImplementation(async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as Body
    if (body.dimensions[0] === 'date') return trackedDay(body.order_by.date === 'asc' ? opts.first : opts.last)
    return opts.paths ? opts.paths() : page([], 0)
  })
}
const pathCall = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.find((c) => bodyOf(c).dimensions[0] === 'path')
const dateCall = (fetchMock: ReturnType<typeof vi.fn>, order: string) => fetchMock.mock.calls.find((c) => bodyOf(c).dimensions[0] === 'date' && bodyOf(c).order_by.date === order)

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

})

describe('isNonPagePath', () => {
  test.each([
    '/robots.txt', '/sitemap_index.xml', '/sitemap.xml', '/post-sitemap.xml', '/wp-json/oembed/1.0/embed',
    '/wp-content/uploads/a.png', '/wp-includes/js/x.js', '/wp-admin', '/feed', '/blog/feed', '/xmlrpc.php', '/wp-login.php', '/blog/wp-cron.php', '/_next/image', '/cdn-cgi/l/email-protection',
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
    cacheKeys.length = 0
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

  test('asks for the first and last tracked day, then AI bot visits per page over the range', async () => {
    profound(fetchMock, { first: '2026-03-01', last: '2026-12-08', paths: () => page([{ metrics: [4], dimensions: ['/a'] }], 1) })
    const out = await getProfoundCrawlerVisits('acme', '2026-09-15', '2026-10-14')
    expect(out).toEqual({ status: 'ok', domain: 'acme.com', byPath: { '/a': 4 }, from: '2026-09-15', to: '2026-10-14' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.tryprofound.com/v2/reports/bots')
    const filters = [{ field: 'bot_type', operator: 'in', value: [...AI_BOT_TYPES] }]
    for (const order of ['asc', 'desc']) {
      const body = bodyOf(dateCall(fetchMock, order)!)
      expect(body).toMatchObject({ domain: 'acme.com', dimensions: ['date'], pagination: { limit: 1 }, filters })
      expect(body.end_date).toBeUndefined() // all data to date
    }
    expect(bodyOf(pathCall(fetchMock)!)).toMatchObject({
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
    profound(fetchMock, { first: '2026-03-04', last: '2026-12-08' })
    expect(await getProfoundCrawlerVisits('acme', '2026-01-01', '2026-06-30')).toMatchObject({ status: 'ok', from: '2026-03-04', to: '2026-06-30' })
    expect(bodyOf(pathCall(fetchMock)!).start_date).toBe('2026-03-04')
  })

  test('a range that ends before tracking began says so, with no per-page call', async () => {
    profound(fetchMock, { first: '2026-03-04', last: '2026-12-08' })
    expect(await getProfoundCrawlerVisits('acme', '2025-06-01', '2025-12-31')).toEqual({ status: 'not-tracked-yet', trackedFrom: '2026-03-04' })
    expect(pathCall(fetchMock)).toBeUndefined()
  })

  test('a feed that stopped before the range says so, never "no visits"', async () => {
    profound(fetchMock, { first: '2026-03-04', last: '2026-10-15' })
    expect(await getProfoundCrawlerVisits('acme', '2026-11-08', '2026-12-07')).toEqual({ status: 'stopped', trackedTo: '2026-10-15' })
    expect(pathCall(fetchMock)).toBeUndefined()
  })

  test('a feed that stopped inside the range ends the range at its last day', async () => {
    profound(fetchMock, { first: '2026-03-04', last: '2026-11-20' })
    expect(await getProfoundCrawlerVisits('acme', '2026-11-08', '2026-12-07')).toMatchObject({ status: 'ok', from: '2026-11-08', to: '2026-11-20' })
    expect(bodyOf(pathCall(fetchMock)!).end_date).toBe('2026-11-20 23:59:59')
  })

  test(`up to ${FEED_LAG_DAYS} days of lag is normal and keeps the full range`, async () => {
    profound(fetchMock, { first: '2026-03-04', last: '2026-12-05' })
    expect(await getProfoundCrawlerVisits('acme', '2026-11-08', '2026-12-07')).toMatchObject({ status: 'ok', to: '2026-12-07' })
  })

  test('a site Profound can read but has never logged an AI crawler on is "no data", not zero visits', async () => {
    profound(fetchMock, { first: null, last: null })
    expect(await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).toEqual({ status: 'no-data' })
    expect(pathCall(fetchMock)).toBeUndefined()
  })

  test('one per-page request; keeps only the MAX_PATHS busiest pages, and logs it', async () => {
    const rows = Array.from({ length: MAX_PATHS + 10 }, (_, i) => ({ metrics: [MAX_PATHS + 10 - i], dimensions: [`/p${i}`] }))
    profound(fetchMock, { first: '2026-01-01', last: '2026-12-08', paths: () => page(rows, 80_000) })
    const out = await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')
    expect(fetchMock).toHaveBeenCalledTimes(3)
    if (out.status !== 'ok') throw new Error('expected ok')
    expect(Object.keys(out.byPath)).toHaveLength(MAX_PATHS)
    expect(out.byPath['/p0']).toBe(MAX_PATHS + 10) // busiest kept
    expect(out.byPath[`/p${MAX_PATHS + 9}`]).toBeUndefined() // least crawled dropped
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('kept the'))
  })

  test('a small site is not logged as trimmed', async () => {
    profound(fetchMock, { first: '2026-01-01', last: '2026-12-08', paths: () => page([{ metrics: [1], dimensions: ['/a'] }], 1) })
    await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')
    expect(console.warn).not.toHaveBeenCalled()
  })

  test('the cache key includes the domain, so a newly set domain is used at once', async () => {
    profound(fetchMock, { first: '2026-01-01', last: '2026-12-08' })
    await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')
    expect(cacheKeys).toEqual([['acme', 'acme.com', '2026-11-01', '2026-11-30']])
  })

  test('a client with no domain is not connected, with no API call and nothing cached', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'acme', domain: null })
    expect(await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).toEqual({ status: 'not-connected' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(cacheKeys).toEqual([])
  })

  test('403 (domain not in our Profound account) is not connected, not an error, and is logged', async () => {
    fetchMock.mockImplementation(async () => json(403, { detail: 'Access to this domain is forbidden for the user' }))
    expect(await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).toEqual({ status: 'not-connected' })
    expect(console.warn).toHaveBeenCalledTimes(1)
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/acme \(acme\.com\): 403/))
  })

  test('any other failure throws, naming the client and status', async () => {
    fetchMock.mockImplementation(async () => json(401, { detail: 'bad key' }))
    await expect(getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).rejects.toThrow(/acme.*401/)
    profound(fetchMock, { first: '2026-01-01', last: '2026-12-08', paths: () => json(503, { detail: 'too broad' }) })
    await expect(getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).rejects.toThrow(/acme.*503/)
  })

  test('a 200 with no data array throws rather than reading as zero visits', async () => {
    fetchMock.mockImplementation(async () => json(200, { info: {} }))
    await expect(getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).rejects.toThrow(/acme/)
  })
})
