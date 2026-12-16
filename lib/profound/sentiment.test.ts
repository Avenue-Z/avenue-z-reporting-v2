import { describe, it, expect, vi, beforeEach } from 'vitest'

// The Sentiment Insights card reads Profound's v2 sentiment report. The v1 report answers 422
// sentiment_v1_date_range_unsupported for any window ending on or after 2026-07-09 (reproduced live 2026-12-08 for
// last 30 days and for 2026-01-01..2026-12-06), which emptied the card for every Profound client.
const cachedAs = vi.hoisted(() => new Map<string, { version?: string }>())
vi.mock('@/lib/cache', () => ({
  cached: (_v: string, fn: string, impl: unknown, opts: { version?: string }) => { cachedAs.set(fn, opts); return impl },
}))
const getClientBySlug = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (s: string) => getClientBySlug(s) }))
const profoundPost = vi.fn()
vi.mock('./client', async (orig) => ({ ...(await orig<object>()), profoundPost: (...a: unknown[]) => profoundPost(...a) }))

import { positiveShare, selectedProfoundModels, claimRowsToThemes, sourceUrl, sentimentCoverage, PROFOUND_SENTIMENT_FROM } from './sentiment-normalize'
import { getProfoundSentiment, sentimentCacheTags, CLAIM_MAX_PAGES } from './sentiment'

type Body = Record<string, unknown>
const bodyOf = (call: unknown[]) => call[1] as Body
const isClaims = (b: Body) => JSON.stringify(b.group_by) === '["claim"]'

// Shaped like the live /v2/reports/sentiment answers for Avenue Z, 2026-11-07..2026-12-06.
const OVERALL = { info: { next_cursor: null }, data: [{ positive_sentiment: 74.04433638852755, negative_sentiment: 25.955663611472453 }] }
const claim = (name: string, positive: number, occurrence: number, cited: (string | null)[] | null = []) => ({
  claim: { id: `id-${name}`, name },
  positive_sentiment: positive,
  negative_sentiment: 100 - positive,
  occurrence,
  cited_websites: cited,
})
const CLAIMS = [
  claim('Leading AI Search Optimization', 100, 25.458, ['avenuez.com/ai-lab/', 'avenuez.com/blog/best-pr-firms-for-ai-companies/']),
  claim('Strong Industry Reputation', 100, 19.127),
  claim('Inconsistent Employee Experience', 0, 4.61, ['glassdoor.com/Reviews/Avenue-Z-Reviews-E9777739.htm']),
  claim('Prohibitively Expensive Services', 0, 2.14, null),
]

function answer(pages: Record<string, unknown>[][] = [CLAIMS]) {
  profoundPost.mockImplementation(async (_path: string, body: Body) => {
    if (!isClaims(body)) return OVERALL
    const i = body.cursor ? Number(body.cursor) : 0
    return { info: { next_cursor: i + 1 < pages.length ? String(i + 1) : null }, data: pages[i] }
  })
}

beforeEach(() => {
  profoundPost.mockReset()
  getClientBySlug.mockReset().mockResolvedValue({ slug: 'avenue-z', profoundCategoryId: 'cat1', peecYourBrand: 'Avenue Z' })
})

describe('getProfoundSentiment', () => {
  it('asks the v2 sentiment report, never the v1 report or the answers dump', async () => {
    answer()
    await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, null)
    const paths = profoundPost.mock.calls.map((c) => c[0])
    expect(paths.length).toBeGreaterThan(0)
    expect(paths.every((p) => p === '/v2/reports/sentiment')).toBe(true)
  })

  it('sends the client category, brand and window, the shares for the pill and the claims with their cited sites', async () => {
    answer()
    await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, null)
    const bodies = profoundPost.mock.calls.map(bodyOf)
    const overall = bodies.find((b) => !isClaims(b))!
    const claims = bodies.find(isClaims)!
    const base = { category_id: 'cat1', asset: 'Avenue Z', start_date: '2026-11-07', end_date: '2026-12-06' }
    expect(overall).toEqual({ ...base, group_by: [], metrics: ['positive_sentiment', 'negative_sentiment'] })
    expect(claims).toMatchObject({
      ...base,
      metrics: ['positive_sentiment', 'negative_sentiment', 'occurrence'],
      include_cited_websites: true,
      limit: 50,
      sort: { field: 'occurrence', dir: 'desc' },
    })
    expect(claims).not.toHaveProperty('filter')
  })

  it('maps the v2 answer into the card: pill share, polar claims with their share of answers, linkable sources', async () => {
    answer()
    const out = await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, null)
    expect(out.positivePct).toBeCloseTo(74.04, 2)
    expect(out.positivePctDelta).toBeNull()
    expect(out.positiveThemes.map((t) => t.title)).toEqual(['Leading AI Search Optimization', 'Strong Industry Reputation'])
    expect(out.positiveThemes[0]).toEqual({
      title: 'Leading AI Search Optimization',
      share: 25.458,
      urls: ['https://avenuez.com/ai-lab/', 'https://avenuez.com/blog/best-pr-firms-for-ai-companies/'],
    })
    expect(out.negativeThemes).toEqual([
      { title: 'Inconsistent Employee Experience', share: 4.61, urls: ['https://glassdoor.com/Reviews/Avenue-Z-Reviews-E9777739.htm'] },
      { title: 'Prohibitively Expensive Services', share: 2.14, urls: [] },
    ])
  })

  it('scopes both calls to the picked models by Profound display name (the filter Profound echoes and applies)', async () => {
    answer()
    await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, ['ChatGPT', 'Gemini'])
    const filter = { field: 'model', op: 'in', value: ['ChatGPT', 'Google Gemini'] }
    for (const b of profoundPost.mock.calls.map(bodyOf)) expect(b.filter).toEqual(filter)
  })

  it('Claude and Copilot are asked for by the names the v2 filter accepts (live: "Claude", "Microsoft Copilot")', async () => {
    answer()
    await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, ['Claude', 'Copilot'])
    expect(profoundPost).toHaveBeenCalledTimes(2)
    for (const b of profoundPost.mock.calls.map(bodyOf)) expect(b.filter).toEqual({ field: 'model', op: 'in', value: ['Claude', 'Microsoft Copilot'] })
  })

  it('a window wholly before Profound\'s v2 sentiment starts: no call, and the result says so', async () => {
    answer()
    const out = await getProfoundSentiment('avenue-z', '2025-01-01,2025-12-31', null, null)
    expect(profoundPost).not.toHaveBeenCalled()
    expect(out).toEqual({ positivePct: null, positivePctDelta: null, positiveThemes: [], negativeThemes: [], coverage: 'none' })
  })

  it('a window that starts before v2 sentiment keeps its data and is marked partial', async () => {
    answer()
    const out = await getProfoundSentiment('avenue-z', '2026-01-01,2026-12-06', null, null)
    expect(out.coverage).toBe('partial')
    expect(out.positivePct).toBeCloseTo(74.04, 2)
  })

  it('a window from the start date on is fully covered', async () => {
    answer()
    expect((await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, null)).coverage).toBe('all')
  })

  it('a window with no classified answers (data: []) has no pill share, not 0%', async () => {
    profoundPost.mockResolvedValue({ info: { next_cursor: null }, data: [] })
    const out = await getProfoundSentiment('avenue-z', '2026-07-01,2026-07-08', null, null)
    expect(out.positivePct).toBeNull()
    expect(out.positiveThemes).toEqual([])
  })

  it('follows the cursor until Profound says there is no next page', async () => {
    answer([[CLAIMS[0]], [CLAIMS[2]], [CLAIMS[1]]])
    const out = await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, null)
    const cursors = profoundPost.mock.calls.map(bodyOf).filter(isClaims).map((b) => b.cursor)
    expect(cursors).toEqual([undefined, '1', '2'])
    expect(out.positiveThemes).toHaveLength(2)
    expect(out.negativeThemes).toHaveLength(1)
  })

  it('stops paging once both lists hold 8: rows come most frequent first, so a later page cannot change the card', async () => {
    const full = [
      ...Array.from({ length: 8 }, (_, i) => claim(`P${i}`, 100, 20 - i)),
      ...Array.from({ length: 8 }, (_, i) => claim(`N${i}`, 0, 10 - i)),
    ]
    answer([full, [claim('Later', 100, 1)]])
    const out = await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, null)
    expect(profoundPost.mock.calls.map(bodyOf).filter(isClaims)).toHaveLength(1)
    expect(out.positiveThemes).toHaveLength(8)
    expect(out.negativeThemes).toHaveLength(8)
  })

  it('keeps paging while one list is short', async () => {
    const posOnly = Array.from({ length: 9 }, (_, i) => claim(`P${i}`, 100, 20 - i))
    answer([posOnly, [claim('N', 0, 1)]])
    const out = await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, null)
    expect(profoundPost.mock.calls.map(bodyOf).filter(isClaims)).toHaveLength(2)
    expect(out.negativeThemes.map((t) => t.title)).toEqual(['N'])
  })

  it('stops paging at the cap of 10 pages and says so, so a cursor that never ends cannot loop', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    profoundPost.mockImplementation(async (_p: string, body: Body) =>
      isClaims(body) ? { info: { next_cursor: 'again' }, data: [CLAIMS[0]] } : OVERALL)
    await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, null)
    expect(CLAIM_MAX_PAGES).toBe(10)
    expect(profoundPost.mock.calls.map(bodyOf).filter(isClaims)).toHaveLength(10)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('slug=avenue-z'))
    warn.mockRestore()
  })

  it('rejects when Profound fails, so the section logs it', async () => {
    profoundPost.mockRejectedValue(new Error('Profound API error 422: /v2/reports/sentiment'))
    await expect(getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, null)).rejects.toThrow(/422/)
  })
})

describe('claimRowsToThemes', () => {
  it('splits by dominant polarity, drops exact ties and nameless rows, sorts by share and caps each side', () => {
    const rows = [
      claim('Tie', 50, 30),
      { ...claim('', 100, 99) },
      { claim: null, positive_sentiment: 100, negative_sentiment: 0, occurrence: 98 },
      ...Array.from({ length: 10 }, (_, i) => claim(`P${i}`, 100, i + 1)),
      claim('N1', 0, 1),
      claim('N2', 20, 3),
    ]
    const { positiveThemes, negativeThemes } = claimRowsToThemes(rows, 8)
    expect(positiveThemes.map((t) => t.title)).toEqual(['P9', 'P8', 'P7', 'P6', 'P5', 'P4', 'P3', 'P2'])
    expect(negativeThemes.map((t) => t.title)).toEqual(['N2', 'N1'])
  })

  it('treats a missing or non-finite metric as 0 rather than NaN', () => {
    const { positiveThemes } = claimRowsToThemes([
      { claim: { name: 'X' }, positive_sentiment: 100, negative_sentiment: null, occurrence: Number.NaN },
    ], 8)
    expect(positiveThemes).toEqual([{ title: 'X', share: 0, urls: [] }])
  })
})

describe('claimRowsToThemes sources', () => {
  it('drops blank and repeated sites, and keeps at most 5 in Profound\'s order', () => {
    const cited = ['a.example/1', '', null, 'a.example/1', 'b.example/2', 'c.example/3', 'd.example/4', 'e.example/5', 'f.example/6']
    const { positiveThemes } = claimRowsToThemes([claim('X', 100, 1, cited)], 8)
    expect(positiveThemes[0].urls).toEqual([
      'https://a.example/1', 'https://b.example/2', 'https://c.example/3', 'https://d.example/4', 'https://e.example/5',
    ])
  })
})

describe('sentimentCoverage', () => {
  it('is pinned to the first day v2 has sentiment (live, Avenue Z: 2026-07-13 empty, 2026-07-14 has data)', () => {
    expect(PROFOUND_SENTIMENT_FROM).toBe('2026-07-14')
  })
  it('none when the window ends before it, partial when it starts before it, all otherwise', () => {
    expect(sentimentCoverage('2026-07-01', '2026-07-13')).toBe('none')
    expect(sentimentCoverage('2026-07-01', '2026-07-14')).toBe('partial')
    expect(sentimentCoverage('2026-07-13', '2026-08-01')).toBe('partial')
    expect(sentimentCoverage('2026-07-14', '2026-08-01')).toBe('all')
  })
})

describe('sourceUrl', () => {
  it('adds https:// to the scheme-less sites Profound returns, and keeps a full URL as it is', () => {
    expect(sourceUrl('avenuez.com/ai-lab/')).toBe('https://avenuez.com/ai-lab/')
    expect(sourceUrl('http://a.example/x')).toBe('http://a.example/x')
    expect(sourceUrl('https://a.example/x')).toBe('https://a.example/x')
  })
})

describe('positiveShare', () => {
  it('computes the positive share of classified sentiment', () => {
    expect(positiveShare(74.04, 25.96)).toBeCloseTo(74.04, 2)
    expect(positiveShare(10, 0)).toBe(100)
  })
  it('returns null (not 0) when nothing is classified', () => {
    expect(positiveShare(0, 0)).toBeNull()
  })
})

describe('selectedProfoundModels', () => {
  it('returns null (all models) for no filter', () => {
    expect(selectedProfoundModels(null)).toBeNull()
    expect(selectedProfoundModels([])).toBeNull()
  })
  it('maps AEO models to Profound model names', () => {
    expect(selectedProfoundModels(['ChatGPT'])).toEqual(new Set(['ChatGPT']))
    expect(selectedProfoundModels(['Gemini', 'Google'])).toEqual(new Set(['Google Gemini', 'Google AI Overviews']))
  })
  it('maps Claude and Copilot to the names the v2 model filter accepts', () => {
    expect(selectedProfoundModels(['Claude', 'Copilot'])).toEqual(new Set(['Claude', 'Microsoft Copilot']))
  })
})

describe('getProfoundSentiment cache version', () => {
  // Pinned so a change is deliberate: bump it (and this line) whenever the request or the result's shape changes, or a
  // deploy serves the previous shape from the cache for up to an hour.
  it('is v5-profound-sentiment-v2-coverage', () => {
    expect(cachedAs.get('getProfoundSentiment')?.version).toBe('v5-profound-sentiment-v2-coverage')
  })
})

describe('sentimentCacheTags (#138 P7: client dimension in cache key)', () => {
  it('includes a client dimension keyed off clientSlug, so two clients never collide', () => {
    const tagsA = sentimentCacheTags(['acme', 'last_30_days', null, null])
    const tagsB = sentimentCacheTags(['other-client', 'last_30_days', null, null])
    expect(tagsA.client).toBe('acme')
    expect(tagsB.client).toBe('other-client')
  })

  it('falls back to "default" when clientSlug is null or undefined (legacy no-slug path)', () => {
    expect(sentimentCacheTags([null, 'last_30_days', null, null]).client).toBe('default')
    expect(sentimentCacheTags([undefined, 'last_30_days', null, null]).client).toBe('default')
  })

  it('still carries dateRange, compareRange, and models exactly as before', () => {
    const tags = sentimentCacheTags(['acme', 'last_30_days', null, ['ChatGPT']])
    expect(tags.dateRange).toBe('last_30_days')
    expect(tags.compareRange).toBe('none')
    expect(tags.models).toBeTruthy()
  })
})
