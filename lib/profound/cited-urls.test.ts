// lib/profound/cited-urls.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { joinWindows } from '@/lib/aeo/cited-urls'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
const getClientBySlug = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (s: string) => getClientBySlug(s) }))

import {
  profoundPageKey,
  profoundPageLabel,
  parseAnswerStream,
  parseCategoryRows,
  profoundSource,
  mapProfoundWindow,
  getProfoundCitedUrls,
} from './cited-urls'

const sse = (total: number, answers: string[][]) =>
  `event: summary\ndata: ${JSON.stringify({ total_results: total, count: total, next_cursor: null })}\n\n` +
  answers.map((c) => `event: result\ndata: ${JSON.stringify({ citations: c })}\n\n`).join('')

describe('profoundPageKey', () => {
  it.each([
    ['https://www.siegemedia.com//services/geo?utm_source=chatgpt.com', 'siegemedia.com/services/geo'],
    ['https://a.com/', 'a.com'],
    ['https://a.com/?x=1', 'a.com/?x=1'],
    // One parameter whose value holds an encoded `&`, and two parameters: different pages, different keys.
    ['https://a.com/s?q=x%26page%3D2', 'a.com/s?q=x%26page%3D2'],
    ['https://a.com/s?q=x&page=2', 'a.com/s?q=x&page=2'],
    ['https://minuttia.com/best/#:~:text=x', 'minuttia.com/best/'],
    ['https://www.youtube.com/watch?v=abc&utm_source=x', 'youtube.com/watch?v=abc'],
    ['https://seller-us.tiktok.com/partners/us/?seller_type=2', 'seller-us.tiktok.com/partners/us/?seller_type=2'],
  ])('%s', (raw, key) => expect(profoundPageKey(raw)).toBe(key))
  it('unparseable is null', () => expect(profoundPageKey('not a url')).toBeNull())
})

describe('parseAnswerStream', () => {
  it('reads summary and results', () => {
    const out = parseAnswerStream(sse(2, [['https://a.com/'], ['https://b.com/']]))
    expect(out.totalResults).toBe(2)
    expect(out.answers).toHaveLength(2)
    expect(out.answers[0].citations).toEqual(['https://a.com/'])
  })
  it('an error event throws', () => {
    expect(() => parseAnswerStream('event: error\ndata: {"message":"x"}\n\n')).toThrow()
  })
  it('a non-JSON data line throws', () => {
    expect(() => parseAnswerStream('event: result\ndata: nope\n\n')).toThrow()
  })
})

// Thomas, #582 round 2: the key is form-encoded, so it can't be what the table shows or filters on.
describe('profoundPageLabel', () => {
  it.each([
    ['https://b.com/x?u=https://b.com/p', 'b.com/x?u=https://b.com/p', 'b.com/x?u=https%3A%2F%2Fb.com%2Fp'],
    ['https://a.com/caf%C3%A9', 'a.com/café', 'a.com/caf%C3%A9'],
    ['https://a.com/s?q=café', 'a.com/s?q=café', 'a.com/s?q=caf%C3%A9'],
    ['https://a.com/s?ids=1,2', 'a.com/s?ids=1,2', 'a.com/s?ids=1%2C2'],
    ['https://a.com/s?u=~me&utm_source=x', 'a.com/s?u=~me', 'a.com/s?u=%7Eme'],
    ['https://www.a.com/', 'a.com', 'a.com'],
  ])('%s reads as %s (key %s)', (raw, label, key) => {
    expect(profoundPageLabel(raw)).toBe(label)
    expect(profoundPageKey(raw)).toBe(key)
  })
  it('keeps a malformed escape as received', () => {
    expect(profoundPageLabel('https://a.com/100%zz')).toBe('a.com/100%zz')
  })
})

describe('mapProfoundWindow', () => {
  const A = 'https://www.a.com/page'
  const B = 'https://b.com/x'
  it('dedupes a page within one answer', () => {
    const w = mapProfoundWindow(
      { totalResults: 3, answers: [{ citations: [A, A + '?utm_source=chatgpt.com'] }, { citations: [A] }, { citations: [B] }] },
      [],
    )
    const a = w.rows.find((r) => r.key === 'a.com/page')!
    expect(a.answersUsing).toBe(2)
    expect(a.citations).toBe(3)
    expect(w.totalAnswers).toBe(3)
    expect(w.complete).toBe(true)
    const out = joinWindows('profound', w, null)
    const row = out.rows.find((r) => r.key === 'a.com/page')!
    expect(row.usedPct).toBeCloseTo(66.7, 1)
    expect(row.citationRate).toBe(1.5)
  })
  it('shows the readable URL while joining on the encoded key', () => {
    const w = mapProfoundWindow({ totalResults: 1, answers: [{ citations: ['https://b.com/x?u=https://b.com/p'] }] }, [])
    expect(w.rows[0].key).toBe('b.com/x?u=https%3A%2F%2Fb.com%2Fp')
    expect(w.rows[0].url).toBe('b.com/x?u=https://b.com/p')
  })
  it('category join', () => {
    const cats = [
      { url: 'a.com/page', hostname: 'a.com', category: 'owned' },
      { url: 'rival.com/x', hostname: 'rival.com', category: 'competition' },
    ]
    const w = mapProfoundWindow(
      { totalResults: 1, answers: [{ citations: ['https://a.com/page', 'https://rival.com/other', 'https://nobody.com/z'] }] },
      cats,
    )
    const by = Object.fromEntries(w.rows.map((r) => [r.key, [r.sourceType, r.sourceLabel]]))
    expect(by['a.com/page']).toEqual(['own', 'Own'])
    expect(by['rival.com/other']).toEqual(['competitor', 'Competitor'])
    expect(by['nobody.com/z']).toEqual(['third_party', 'Other'])
  })
  it('short stream is incomplete', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const w = mapProfoundWindow({ totalResults: 3, answers: [{ citations: [] }, { citations: [] }] }, [])
    expect(w.complete).toBe(false)
    warn.mockRestore()
  })
})

describe('profoundSource', () => {
  it.each([
    ['earned_media', 'third_party', 'Earned media'],
    ['earned_institutions', 'third_party', 'Institution'],
    ['pr_wire', 'third_party', 'PR wire'],
    ['social', 'third_party', 'Social'],
    ['weird', 'third_party', 'Other'],
  ])('%s', (c, t, l) => expect(profoundSource(c)).toEqual({ sourceType: t, sourceLabel: l }))
})

describe('parseCategoryRows', () => {
  it('honours info.query.dimensions order', () => {
    const a = parseCategoryRows({
      info: { query: { dimensions: ['citation_category', 'hostname', 'url'] } },
      data: [{ dimensions: ['owned', 'a.com', 'a.com/p'] }],
    })
    expect(a).toEqual([{ url: 'a.com/p', hostname: 'a.com', category: 'owned' }])
    const b = parseCategoryRows({
      info: { query: { dimensions: ['url', 'hostname', 'citation_category'] } },
      data: [{ dimensions: ['a.com/p', 'a.com', 'owned'] }],
    })
    expect(b).toEqual(a)
  })

  it('throws when rows arrive without the dimension order, and allows an empty answer', () => {
    expect(() => parseCategoryRows({ info: {}, data: [{ dimensions: ['owned', 'a.com', 'a.com/p'] }] })).toThrow(/info\.query\.dimensions/)
    expect(parseCategoryRows({ info: {}, data: [] })).toEqual([])
  })
})

describe('getProfoundCitedUrls', () => {
  const win = { startDate: '2026-10-01', endDate: '2026-10-31' }
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    process.env.PROFOUND_AI_ACCESS_TOKEN = 'k'
    getClientBySlug.mockResolvedValue({ profoundCategoryId: 'cat1' })
    fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('/v2/prompts/answers/stream')) {
        return new Response(sse(1, [['https://a.com/p']]), { status: 200 })
      }
      return new Response(
        JSON.stringify({ info: { total_rows: 1, query: { dimensions: ['citation_category', 'hostname', 'url'] } }, data: [{ metrics: [1], dimensions: ['owned', 'a.com', 'a.com/p'] }] }),
        { status: 200 },
      )
    })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('requests carry the Visibility filter', async () => {
    const out = await getProfoundCitedUrls('c', win, null)
    expect(out.rows[0].sourceType).toBe('own')
    const calls = fetchMock.mock.calls.map(([u, init]) => [String(u), JSON.parse(init.body as string)] as const)
    const stream = calls.find(([u]) => u.includes('/v2/prompts/answers/stream'))![1]
    expect(stream.filter).toEqual({ field: 'analysis_type', op: 'is', value: 'visibility' })
    expect(stream.include).toEqual(['citations'])
    const v1 = calls.find(([u]) => u.includes('/v1/reports/citations'))![1]
    expect(v1.filters[0].field).toBe('analysis_type')
    expect(calls.some(([u]) => u.includes('/v1/reports/visibility'))).toBe(false)
  })

  it('the answer stream keeps the range as given; the category report ends one day later, as Profound leaves its end date out', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
    try {
      await getProfoundCitedUrls('c', { startDate: '2026-11-08', endDate: '2026-12-07' }, null)
    } finally {
      vi.useRealTimers()
    }
    const bodies = (needle: string) => fetchMock.mock.calls.filter(([u]) => String(u).includes(needle)).map(([, init]) => JSON.parse(init.body as string))
    expect(bodies('/v2/prompts/answers/stream').map((b) => b.end_date)).toEqual(['2026-12-07'])
    expect(bodies('/v1/reports/citations').map((b) => b.end_date)).toEqual(['2026-12-08'])
  })

  it('a current range with no finished day sends no category request, and still streams the answers', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
    try {
      await getProfoundCitedUrls('c', { startDate: '2026-12-10', endDate: '2026-12-10' }, null)
    } finally {
      vi.useRealTimers()
    }
    const urls = fetchMock.mock.calls.map(([u]) => String(u))
    expect(urls.filter((u) => u.includes('/v1/reports/citations'))).toHaveLength(0)
    expect(urls.filter((u) => u.includes('/v2/prompts/answers/stream'))).toHaveLength(1)
  })

  it('stream request is no-store', async () => {
    await getProfoundCitedUrls('c', win, null)
    const init = fetchMock.mock.calls.find(([u]) => String(u).includes('/v2/prompts/answers/stream'))![1]
    expect(init.cache).toBe('no-store')
  })

  it('stream request carries an abort signal', async () => {
    await getProfoundCitedUrls('c', win, null)
    const init = fetchMock.mock.calls.find(([u]) => String(u).includes('/v2/prompts/answers/stream'))![1]
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('prior makes two streams and one categories request', async () => {
    await getProfoundCitedUrls('c', win, { startDate: '2026-09-01', endDate: '2026-09-30' })
    const urls = fetchMock.mock.calls.map(([u]) => String(u))
    expect(urls.filter((u) => u.includes('/v2/prompts/answers/stream'))).toHaveLength(2)
    expect(urls.filter((u) => u.includes('/v1/reports/citations'))).toHaveLength(1)
  })

  it('the prior stream asks for the prior window and its answers become prior values', async () => {
    const prior = { startDate: '2026-09-01', endDate: '2026-09-30' }
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string)
      if (String(url).includes('/v2/prompts/answers/stream')) {
        // Current window: 1 of 1 answers cites the page. Prior window: 1 of 4.
        return body.start_date === prior.startDate
          ? new Response(sse(4, [['https://a.com/p'], ['https://b.com/q'], ['https://b.com/q'], ['https://b.com/q']]), { status: 200 })
          : new Response(sse(1, [['https://a.com/p']]), { status: 200 })
      }
      return new Response(
        JSON.stringify({ info: { total_rows: 1, query: { dimensions: ['citation_category', 'hostname', 'url'] } }, data: [{ metrics: [1], dimensions: ['owned', 'a.com', 'a.com/p'] }] }),
        { status: 200 },
      )
    })
    const out = await getProfoundCitedUrls('c', win, prior)
    const streams = fetchMock.mock.calls
      .filter(([u]) => String(u).includes('/v2/prompts/answers/stream'))
      .map(([, init]) => JSON.parse(init.body as string))
      .map((b) => [b.start_date, b.end_date])
      .sort()
    expect(streams).toEqual([['2026-09-01', '2026-09-30'], ['2026-10-01', '2026-10-31']])
    const row = out.rows.find((r) => r.key === 'a.com/p')!
    expect(row.usedPct).toBe(100)
    expect(row.prior?.usedPct).toBe(25)
  })

  it('a categories answer without info.query rejects the call instead of caching every page as Other', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes('/v2/prompts/answers/stream')
        ? new Response(sse(1, [['https://a.com/p']]), { status: 200 })
        : new Response(JSON.stringify({ info: {}, data: [{ metrics: [1], dimensions: ['owned', 'a.com', 'a.com/p'] }] }), { status: 200 }),
    )
    await expect(getProfoundCitedUrls('c', win, null)).rejects.toThrow(/info\.query\.dimensions/)
    err.mockRestore()
  })

  it('a failing prior stream rejects the call', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    let streams = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes('/v2/prompts/answers/stream')) {
        streams += 1
        if (streams === 2) return new Response('boom', { status: 500 })
        return new Response(sse(1, [['https://a.com/p']]), { status: 200 })
      }
      return new Response(JSON.stringify({ info: { query: { dimensions: ['citation_category', 'hostname', 'url'] } }, data: [] }), { status: 200 })
    })
    await expect(getProfoundCitedUrls('c', win, { startDate: '2026-09-01', endDate: '2026-09-30' })).rejects.toThrow(/500/)
    err.mockRestore()
  })

  it('a window over 92 days is tooLong and never fetches', async () => {
    const out = await getProfoundCitedUrls('c', { startDate: '2026-01-01', endDate: '2026-04-03' }, null)
    expect(out.tooLong).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // Thomas, #582 round 2: a 92-day range whose year-ago window spans 29 Feb 2024 (93 days) must still fetch.
  it('a 93-day comparison window across a leap day is fetched', async () => {
    const out = await getProfoundCitedUrls('c', { startDate: '2025-01-01', endDate: '2025-04-02' }, { startDate: '2024-01-01', endDate: '2024-04-02' })
    expect(out.tooLong).toBe(false)
    expect(fetchMock).toHaveBeenCalled()
    const starts = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body as string).start_date)
    expect(starts).toContain('2024-01-01')
  })

  it('no category id gives an empty result', async () => {
    getClientBySlug.mockResolvedValue({ profoundCategoryId: null })
    expect((await getProfoundCitedUrls('c', win, null)).rows).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('a non-2xx stream logs and throws', async () => {
    fetchMock.mockImplementation(async () => new Response('too broad', { status: 503 }))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(getProfoundCitedUrls('c', win, null)).rejects.toThrow(/503/)
    expect(err).toHaveBeenCalledWith('[cited-sources] profound fetch failed', {
      client: 'c', start: win.startDate, end: win.endDate, priorStart: null, priorEnd: null,
    })
    err.mockRestore()
  })
})
