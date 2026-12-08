import { describe, it, expect, vi, beforeEach } from 'vitest'

// The Sentiment Insights card reads Profound's v2 sentiment report. The v1 report answers 422
// sentiment_v1_date_range_unsupported for any window ending on or after 2026-07-09 (reproduced live 2026-12-08 for
// last 30 days and for 2026-01-01..2026-12-06), which emptied the card for every Profound client.
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
const getClientBySlug = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (s: string) => getClientBySlug(s) }))
const profoundPost = vi.fn()
vi.mock('./client', async (orig) => ({ ...(await orig<object>()), profoundPost: (...a: unknown[]) => profoundPost(...a) }))

import { positiveShare, selectedProfoundModels, claimRowsToThemes, sourceUrl } from './sentiment-normalize'
import { getProfoundSentiment, sentimentCacheTags, CLAIM_MAX_PAGES } from './sentiment'

type Body = Record<string, unknown>
const bodyOf = (call: unknown[]) => call[1] as Body
const isClaims = (b: Body) => JSON.stringify(b.group_by) === '["claim"]'

// Shaped like the live /v2/reports/sentiment answers for Avenue Z, 2026-11-07..2026-12-06.
const OVERALL = { info: { next_cursor: null }, data: [{ positive_sentiment: 74.04433638852755, negative_sentiment: 25.955663611472453 }] }
const claim = (name: string, positive: number, occurrence: number, cited: string[] | null = []) => ({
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

  it('only untracked models picked: an honest empty card, and Profound is not asked', async () => {
    answer()
    const out = await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, ['Claude'])
    expect(profoundPost).not.toHaveBeenCalled()
    expect(out).toEqual({ positivePct: null, positivePctDelta: null, positiveThemes: [], negativeThemes: [] })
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

  it('stops paging at the cap and says so, so a cursor that never ends cannot loop', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    profoundPost.mockImplementation(async (_p: string, body: Body) =>
      isClaims(body) ? { info: { next_cursor: 'again' }, data: [CLAIMS[0]] } : OVERALL)
    await getProfoundSentiment('avenue-z', '2026-11-07,2026-12-06', null, null)
    expect(profoundPost.mock.calls.map(bodyOf).filter(isClaims)).toHaveLength(CLAIM_MAX_PAGES)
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
  it('yields an EMPTY set (not all) when only untracked models are selected', () => {
    // Selecting only models Profound has no sentiment for must NOT silently widen back to all models.
    expect(selectedProfoundModels(['Claude', 'Copilot'])).toEqual(new Set())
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
