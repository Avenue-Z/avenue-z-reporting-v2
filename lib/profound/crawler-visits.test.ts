import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
const getClientBySlug = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (s: string) => getClientBySlug(s) }))

import { AI_BOT_TYPES, crawlerVisitsByPath, getProfoundCrawlerVisits, MAX_PAGES, PAGE_LIMIT } from './crawler-visits'

type Row = { metrics: number[]; dimensions: (string | null)[] }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const page = (data: Row[], total: number) => json(200, { info: { total_rows: total }, data })

describe('crawlerVisitsByPath', () => {
  test('keys by urlJoinKey and sums paths that normalize the same', () => {
    expect(crawlerVisitsByPath([
      { metrics: [5], dimensions: ['/blog/a/'] },
      { metrics: [2], dimensions: ['/blog/a'] },
      { metrics: [7], dimensions: ['/'] },
    ])).toEqual({ '/blog/a': 7, '/': 7 })
  })
  test('skips rows with no path or a non-numeric count', () => {
    expect(crawlerVisitsByPath([
      { metrics: [3], dimensions: [null] },
      { metrics: [3], dimensions: [''] },
      { metrics: [Number.NaN], dimensions: ['/x'] },
      { metrics: [], dimensions: ['/y'] },
      { metrics: [1], dimensions: ['/z'] },
    ])).toEqual({ '/z': 1 })
  })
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

  test('asks for AI bot types only, per page, over the given dates', async () => {
    fetchMock.mockResolvedValueOnce(page([{ metrics: [4], dimensions: ['/a'] }], 1))
    const out = await getProfoundCrawlerVisits('acme', '2026-09-15', '2026-10-14')
    expect(out).toEqual({ status: 'ok', byPath: { '/a': 4 }, complete: true })
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('https://api.tryprofound.com/v2/reports/bots')
    const body = JSON.parse(init.body)
    expect(body).toMatchObject({
      domain: 'acme.com',
      start_date: '2026-09-15',
      end_date: '2026-10-14 23:59:59', // includes the last day; a bare date is midnight
      metrics: ['count'],
      dimensions: ['path'],
      filters: [{ field: 'bot_type', operator: 'in', value: [...AI_BOT_TYPES] }],
      pagination: { limit: PAGE_LIMIT, offset: 0 },
    })
    expect(AI_BOT_TYPES).toEqual(['ai_assistant', 'ai_training', 'ai_agent'])
  })

  test('pages until it has every row', async () => {
    fetchMock
      .mockResolvedValueOnce(page(Array.from({ length: PAGE_LIMIT }, (_, i) => ({ metrics: [1], dimensions: [`/p${i}`] })), PAGE_LIMIT + 1))
      .mockResolvedValueOnce(page([{ metrics: [9], dimensions: ['/last'] }], PAGE_LIMIT + 1))
    const out = await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).pagination).toEqual({ limit: PAGE_LIMIT, offset: PAGE_LIMIT })
    expect(out.status === 'ok' && Object.keys(out.byPath).length).toBe(PAGE_LIMIT + 1)
    expect(out.status === 'ok' && out.complete).toBe(true)
  })

  test('stops at MAX_PAGES and marks the result incomplete', async () => {
    const full = () => page(Array.from({ length: PAGE_LIMIT }, () => ({ metrics: [1], dimensions: ['/same'] })), PAGE_LIMIT * (MAX_PAGES + 5))
    fetchMock.mockImplementation(async () => full())
    const out = await getProfoundCrawlerVisits('acme', '2026-01-01', '2026-11-30')
    expect(fetchMock).toHaveBeenCalledTimes(MAX_PAGES)
    expect(out.status === 'ok' && out.complete).toBe(false)
  })

  test('stops when a page comes back short, whatever total_rows says', async () => {
    fetchMock.mockResolvedValueOnce(page([{ metrics: [1], dimensions: ['/a'] }], 999_999))
    const out = await getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(out.status === 'ok' && out.complete).toBe(true)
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
    fetchMock.mockResolvedValueOnce(json(503, { detail: 'too broad' }))
    await expect(getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).rejects.toThrow(/acme.*503/)
  })

  test('a 200 with no data array throws rather than reading as zero visits', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { info: {} }))
    await expect(getProfoundCrawlerVisits('acme', '2026-11-01', '2026-11-30')).rejects.toThrow(/acme/)
  })
})
