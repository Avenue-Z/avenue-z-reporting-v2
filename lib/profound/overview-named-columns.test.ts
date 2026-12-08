import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Thomas, PR #583 review: Profound returns a report's dimensions AND metrics in alphabetical order, not the order
 * requested, and says which order it used in info.query. These tests answer every request the way Profound does
 * (columns sorted by name, info.query set) and check the v1 Overview reads each number by name. Only `fetch` is
 * faked (plus the cache wrapper and the client lookup), so the real getProfoundOverview runs.
 */
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ profoundCategoryId: 'cat_test', peecYourBrand: 'Brand', domain: 'brand.example' })),
}))

import { getProfoundOverview } from './client'
import { profoundRows } from './rows'

const RANGE = 'custom:2026-10-31,2026-11-29'
const CURRENT = '2026-10-31'
const PRIOR = '2026-10-01'
const YTD = '2026-01-01'

type Named = { dims: Record<string, string>; metrics: Record<string, number> }
type Body = { start_date: string; dimensions: string[]; metrics: string[]; filters?: unknown }

// Brand metrics, true values: Brand is the client (visibility 18%, SOV 2%, position 3.5), Rival a competitor.
const brand = (name: string, vis: number, sov: number, pos: number): Named =>
  ({ dims: { asset_name: name }, metrics: { visibility_score: vis, share_of_voice: sov, average_position: pos } })
const day = (asset: string, date: string, vis: number): Named =>
  ({ dims: { asset_name: asset, date }, metrics: { visibility_score: vis } })
const domain = (category: string, hostname: string, share: number, count: number): Named =>
  ({ dims: { citation_category: category, hostname }, metrics: { citation_share: share, count } })

function fixture(path: string, b: Body): Named[] {
  const key = `${path.split('/').pop()}|${b.dimensions.join(',')}|${b.start_date}${b.filters ? '|brand' : ''}`
  switch (key) {
    case `visibility|asset_name|${CURRENT}`: return [brand('Brand', 0.18, 0.02, 3.5), brand('Rival', 0.40, 0.05, 2.1)]
    case `visibility|asset_name|${PRIOR}`:   return [brand('Brand', 0.10, 0.01, 4.0), brand('Rival', 0.35, 0.04, 2.0)]
    case `visibility|date,asset_name|${CURRENT}`:
      return [day('Brand', '2026-11-02', 0.2), day('Rival', '2026-11-02', 0.5)]
    case `visibility|date,asset_name|${YTD}`:
      return [day('Brand', '2026-11-02', 0.2), day('Brand', '2026-11-03', 0.3), day('Rival', '2026-11-02', 0.5)]
    case `visibility|model|${CURRENT}|brand`:
      return [
        { dims: { model: 'ChatGPT' }, metrics: { visibility_score: 0.25, share_of_voice: 0.03, average_position: 3.0 } },
        { dims: { model: 'Perplexity' }, metrics: { visibility_score: 0.10, share_of_voice: 0.01, average_position: 5.0 } },
      ]
    case `visibility|prompt|${CURRENT}|brand`:
      return [
        { dims: { prompt: 'best aeo agency' }, metrics: { visibility_score: 0.30, share_of_voice: 0.04, average_position: 2.0 } },
        { dims: { prompt: 'seo tips' }, metrics: { visibility_score: 0.05, share_of_voice: 0.01, average_position: 6.0 } },
      ]
    case `visibility|prompt,topic|${CURRENT}`:
      return [{ dims: { prompt: 'best aeo agency', topic: 'Agencies' }, metrics: { visibility_score: 0.30 } }]
    case `citations|hostname,citation_category|${CURRENT}`:
      return [
        domain('owned', 'brand.example', 0.1, 10),
        domain('earned_media', 'news.example', 0.3, 30),
        domain('competition', 'rival.example', 0.2, 20),
      ]
    case `citations|hostname,citation_category|${PRIOR}`:
      return [domain('owned', 'brand.example', 0.05, 4), domain('earned_media', 'news.example', 0.25, 20)]
    case `citations|citation_category|${CURRENT}`:
      return [
        { dims: { citation_category: 'earned_media' }, metrics: { citation_share: 0.6 } },
        { dims: { citation_category: 'owned' }, metrics: { citation_share: 0.4 } },
      ]
    default: throw new Error(`no fixture for ${key}`)
  }
}

/** Answer as Profound does: columns in alphabetical order, the order used in info.query. */
function profoundAnswer(b: Body, rows: Named[]) {
  const dims = [...b.dimensions].sort()
  const metrics = [...b.metrics].sort()
  return {
    info: { query: { dimensions: dims, metrics } },
    data: rows.map((r) => ({ dimensions: dims.map((d) => r.dims[d] ?? null), metrics: metrics.map((m) => r.metrics[m]) })),
  }
}

let answer: (path: string, b: Body) => unknown
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
  vi.stubEnv('PROFOUND_AI_ACCESS_TOKEN', 'test-key')
  answer = (path, b) => profoundAnswer(b, fixture(path, b))
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const b = JSON.parse(init?.body ?? '{}') as Body
    return new Response(JSON.stringify(answer(new URL(url).pathname, b)), { status: 200 })
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('getProfoundOverview brand rankings request (PR #607, finding 2)', () => {
  it('asks for the highest visibility first in both windows, and sends no order_by elsewhere', async () => {
    await getProfoundOverview('c', RANGE)
    const bodies = vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse((init as { body: string }).body) as Body & { order_by?: unknown })
    const rankings = bodies.filter((b) => b.dimensions.join(',') === 'asset_name')
    expect(rankings.map((b) => b.start_date).sort()).toEqual([PRIOR, CURRENT])
    for (const b of rankings) expect(b.order_by).toEqual({ visibility_score: 'desc' })
    for (const b of bodies.filter((x) => x.dimensions.join(',') !== 'asset_name')) expect(b.order_by).toBeUndefined()
  })
})

describe('the client is one exact match on the configured name (PR #624 review, round 4)', () => {
  // Thomas's capped-page fixture: Profound answers the rankings sorted by visibility and cut at the 2,000-row limit.
  // The page can then hold a higher-visibility brand whose name only contains the client's ("Brand Labs" for "Brand").
  type Paged = Body & { order_by?: Record<string, string>; pagination?: { limit: number } }
  const capped = (rows: Named[]) => (path: string, b: Paged) => {
    if (!(path.endsWith('/visibility') && b.dimensions.join() === 'asset_name')) return profoundAnswer(b, fixture(path, b))
    const page = [...rows]
      .sort((x, y) => y.metrics.visibility_score - x.metrics.visibility_score)
      .slice(0, b.pagination?.limit)
    return profoundAnswer(b, page)
  }
  const filler = (n: number, vis: number) => Array.from({ length: n }, (_, i) => brand(`Other ${i}`, vis, 0.001, 5))

  it('2,001 rows, the client and a similar name both in the page: only the configured brand is the client', async () => {
    answer = capped([brand('Brand Labs', 0.60, 0.06, 1.5), brand('Rival', 0.40, 0.05, 2.1), brand('Brand', 0.18, 0.02, 3.5), ...filler(1998, 0.01)])
    const o = await getProfoundOverview('c', RANGE)
    expect(o.brandRankings).toHaveLength(2000)
    const yours = o.brandRankings.filter((b) => b.isYou)
    expect(yours.map((b) => b.name)).toEqual(['Brand'])
    expect(yours[0].visibility).toBeCloseTo(18)
    expect(o.brandRankings.find((b) => b.name === 'Brand Labs')?.isYou).toBe(false)
    // Competitor averages count Brand Labs as a competitor, and never the client.
    const competitors = o.brandRankings.filter((b) => b.name !== 'Brand')
    expect(o.competitorAverages.visibility).toBeCloseTo(competitors.reduce((s, b) => s + b.visibility, 0) / competitors.length)
  })

  it('2,001 rows, only the similar name makes the cutoff: the client stays unidentified', async () => {
    answer = capped([brand('Brand Labs', 0.60, 0.06, 1.5), brand('Rival', 0.40, 0.05, 2.1), ...filler(1998, 0.01), brand('Brand', 0.001, 0.0001, 9)])
    const o = await getProfoundOverview('c', RANGE)
    expect(o.brandRankings).toHaveLength(2000)
    expect(o.brandRankings.some((b) => b.name === 'Brand')).toBe(false)
    expect(o.brandRankings.filter((b) => b.isYou)).toEqual([])
    expect(o.periodChange.visibilityMover).not.toBeNull()
  })

  it('the literal configured spelling wins over a more visible variant that normalizes alike (round 5)', async () => {
    // Thomas: "Brand" 18% and "  BRAND " 60%. The model and prompt requests filter on `asset_name is Brand`, so the
    // ranking must name the same row, or the KPI shows 60% beside a per-model 18%.
    answer = capped([brand('  BRAND ', 0.60, 0.06, 1.5), brand('Brand', 0.18, 0.02, 3.5), brand('Rival', 0.40, 0.05, 2.1)])
    const o = await getProfoundOverview('c', RANGE)
    const yours = o.brandRankings.filter((b) => b.isYou)
    expect(yours.map((b) => b.name)).toEqual(['Brand'])
    expect(yours[0].visibility).toBeCloseTo(18)
    const modelBodies = vi.mocked(fetch).mock.calls
      .map(([, init]) => JSON.parse((init as { body: string }).body) as Body & { filters?: { value: string }[] })
      .filter((b) => b.dimensions.join() === 'model')
    expect(modelBodies.map((b) => b.filters?.[0]?.value)).toEqual(['Brand'])
  })

  it('without the literal spelling, a unique case or spacing variant is the client', async () => {
    answer = capped([brand('  BRAND ', 0.18, 0.02, 3.5), brand('Rival', 0.40, 0.05, 2.1)])
    const o = await getProfoundOverview('c', RANGE)
    expect(o.brandRankings.filter((b) => b.isYou).map((b) => b.name)).toEqual(['  BRAND '])
  })

  it('without the literal spelling, two variants that normalize alike leave the client unidentified', async () => {
    answer = capped([brand('  BRAND ', 0.18, 0.02, 3.5), brand('brand', 0.10, 0.01, 4), brand('Rival', 0.40, 0.05, 2.1)])
    const o = await getProfoundOverview('c', RANGE)
    expect(o.brandRankings.filter((b) => b.isYou)).toEqual([])
  })
})

// #654 (Thomas, re-review of #624): in the fallback, the ranking that matched can be spelled differently from the
// configured name. The model and prompt reports must filter on the matched row's own name, so they describe the row the
// rankings marked, whatever Profound's `is` filter does with case. The fake here is case-sensitive, the worst case.
describe('the model and prompt reports filter on the matched ranking\'s spelling (#654)', () => {
  type Filtered = Body & { filters?: { value: string }[] }
  const bodies = (dims: string) => vi.mocked(fetch).mock.calls
    .map(([, init]) => JSON.parse((init as { body: string }).body) as Filtered)
    .filter((b) => b.dimensions.join() === dims)
  const caseSensitive = (path: string, b: Body) => {
    const filtered = (b as Filtered).filters?.[0]?.value
    if (filtered !== undefined && filtered !== 'Brand') return profoundAnswer(b, [])
    return profoundAnswer(b, fixture(path, b))
  }

  it('"brand" configured against "Brand" ranked: both tables come from the request filtered on "Brand"', async () => {
    const { getClientBySlug } = await import('@/lib/db/queries')
    vi.mocked(getClientBySlug).mockResolvedValueOnce({ profoundCategoryId: 'cat_test', peecYourBrand: 'brand', domain: 'brand.example' } as never)
    answer = caseSensitive
    const o = await getProfoundOverview('c-lower', RANGE)
    expect(o.brandRankings.filter((b) => b.isYou).map((b) => b.name)).toEqual(['Brand'])
    // Sent first with the configured spelling, in parallel with the rankings, then again with the matched one.
    expect(bodies('model').map((b) => b.filters?.[0]?.value)).toEqual(['brand', 'Brand'])
    expect(bodies('prompt').map((b) => b.filters?.[0]?.value)).toEqual(['brand', 'Brand'])
    expect(o.llmBreakdown.map((m) => m.model)).toEqual(['ChatGPT', 'Perplexity'])
    expect(o.trackedPrompts.map((p) => p.text)).toEqual(['best aeo agency', 'seo tips'])
  })

  it('the literal spelling configured: one request each, no second round trip', async () => {
    answer = caseSensitive
    const o = await getProfoundOverview('c-literal', RANGE)
    expect(bodies('model').map((b) => b.filters?.[0]?.value)).toEqual(['Brand'])
    expect(bodies('prompt').map((b) => b.filters?.[0]?.value)).toEqual(['Brand'])
    expect(o.llmBreakdown).toHaveLength(2)
  })

  it('no client identified: no second round trip', async () => {
    const { getClientBySlug } = await import('@/lib/db/queries')
    vi.mocked(getClientBySlug).mockResolvedValueOnce({ profoundCategoryId: 'cat_test', peecYourBrand: 'Nobody', domain: 'brand.example' } as never)
    answer = caseSensitive
    await getProfoundOverview('c-nobody', RANGE)
    expect(bodies('model').map((b) => b.filters?.[0]?.value)).toEqual(['Nobody'])
  })
})

// #656 review: the weekly and YTD trend lines picked the client by substring, so a tracked "Brand Labs" was drawn as the
// client. They now use the tiles' rule.
describe('the trend lines pick the client by the tiles\' rule (#656 review)', () => {
  it('a tracked "Brand Labs" is a competitor on the trend lines, not the client', async () => {
    answer = (path, b) => {
      const rows = fixture(path, b)
      const trend = b.dimensions.join() === 'date,asset_name'
      return profoundAnswer(b, trend ? [...rows, day('Brand Labs', '2026-11-02', 0.9)] : rows)
    }
    const o = await getProfoundOverview('c', RANGE)
    expect(o.dailyVisibility[0].visibility).toBeCloseTo(20)
    expect(o.weeklyVisibility[0].visibility).toBeCloseTo(20)
    // Brand Labs joins Rival among the competitors: (50 + 90) / 2.
    expect(o.competitorDailyVisibility[0].visibility).toBeCloseTo(70)
  })
})

describe('a brand with no row in the prior window (PR #624 review, round 3)', () => {
  // Each window is its own top 2,000 by visibility, so a brand in today's page can sit below the cap in the prior
  // window. Its changes are then unknown, not 0: hasPrior is false, and every consumer shows a dash.
  it('is marked hasPrior: false, while a brand present in both windows is hasPrior: true', async () => {
    answer = (path, b) =>
      path.endsWith('/visibility') && b.dimensions.join() === 'asset_name' && b.start_date === PRIOR
        ? profoundAnswer(b, [brand('Rival', 0.35, 0.04, 2.0)])
        : profoundAnswer(b, fixture(path, b))
    const o = await getProfoundOverview('c', RANGE)
    const you = o.brandRankings.find((x) => x.isYou)!
    const rival = o.brandRankings.find((x) => !x.isYou)!
    expect(you.hasPrior).toBe(false)
    expect(rival.hasPrior).toBe(true)
    expect(rival.visibilityDelta).toBeCloseTo(5)
  })

  it('every brand present in both windows is hasPrior: true', async () => {
    const o = await getProfoundOverview('c', RANGE)
    expect(o.brandRankings.map((x) => x.hasPrior)).toEqual([true, true])
  })
})

describe('getProfoundOverview reads Profound columns by name', () => {
  it('brand rankings: visibility, SOV and position for the client and a competitor, with deltas', async () => {
    const o = await getProfoundOverview('c', RANGE)
    const [rival, you] = o.brandRankings
    expect(rival).toMatchObject({ rank: 1, name: 'Rival', isYou: false })
    expect(rival.visibility).toBeCloseTo(40)
    expect(rival.sov).toBeCloseTo(5)
    expect(rival.position).toBeCloseTo(2.1)
    expect(rival.visibilityDelta).toBeCloseTo(5)
    expect(rival.positionDelta).toBeCloseTo(0.1)
    expect(you).toMatchObject({ rank: 2, name: 'Brand', isYou: true })
    expect(you.visibility).toBeCloseTo(18)
    expect(you.sov).toBeCloseTo(2)
    expect(you.position).toBeCloseTo(3.5)
    expect(you.visibilityDelta).toBeCloseTo(8)
    expect(you.sovDelta).toBeCloseTo(1)
    expect(you.positionDelta).toBeCloseTo(-0.5)
    expect(o.competitorAverages.visibility).toBeCloseTo(40)
    expect(o.competitorAverages.sov).toBeCloseTo(5)
    expect(o.competitorAverages.position).toBeCloseTo(2.1)
  })

  it('per-model breakdown', async () => {
    const o = await getProfoundOverview('c', RANGE)
    expect(o.llmBreakdown.map((m) => m.model)).toEqual(['ChatGPT', 'Perplexity'])
    expect(o.llmBreakdown[0].visibility).toBeCloseTo(25)
    expect(o.llmBreakdown[0].sov).toBeCloseTo(3)
    expect(o.llmBreakdown[0].position).toBeCloseTo(3)
    expect(o.llmBreakdown[1].visibility).toBeCloseTo(10)
    expect(o.llmBreakdown[1].position).toBeCloseTo(5)
  })

  it('trend points (date x asset_name, returned as asset_name, date)', async () => {
    const o = await getProfoundOverview('c', RANGE)
    expect(o.dailyVisibility.map((p) => p.date)).toEqual(['2026-11-02', '2026-11-03'])
    expect(o.dailyVisibility[0].visibility).toBeCloseTo(20)
    expect(o.dailyVisibility[1].visibility).toBeCloseTo(30)
    expect(o.competitorDailyVisibility).toHaveLength(1)
    expect(o.competitorDailyVisibility[0].visibility).toBeCloseTo(50)
    expect(o.weeklyVisibility).toHaveLength(1)
    expect(o.weeklyVisibility[0].weekStart).toBe('2026-11-02')
    expect(o.weeklyVisibility[0].visibility).toBeCloseTo(20)
  })

  it('domain rows (hostname x citation_category, returned as citation_category, hostname)', async () => {
    const o = await getProfoundOverview('c', RANGE)
    expect(o.topDomains.map((d) => [d.domain, d.type, d.citationCount, d.priorCitationCount])).toEqual([
      ['news.example', 'Editorial', 30, 20],
      ['rival.example', 'Competitor', 20, 0],
      ['brand.example', 'Own', 10, 4],
    ])
    expect(o.topDomains[0].retrieved).toBeCloseTo(30)
    expect(o.topDomains[0].retrievedDelta).toBeCloseTo(5)
    expect(o.totalCitations).toBe(60)
    expect(o.totalCitationsPrior).toBe(24)
    expect(o.yourBrandCitations).toBe(10)
    expect(o.yourBrandCitationsPrior).toBe(4)
    expect(o.domainTypes).toEqual([{ type: 'Editorial', percentage: 60 }, { type: 'Own', percentage: 40 }])
  })

  it('tracked prompts, with the provider topic where Profound has one', async () => {
    const o = await getProfoundOverview('c', RANGE)
    const [a, b] = o.trackedPrompts
    expect(a).toMatchObject({ text: 'best aeo agency', group: 'Agencies', topicSource: 'provider' })
    expect(a.visibility).toBeCloseTo(30)
    expect(a.sov).toBeCloseTo(4)
    expect(a.position).toBeCloseTo(2)
    expect(b).toMatchObject({ text: 'seo tips', group: 'SEO & Search', topicSource: 'inferred' })
    expect(b.visibility).toBeCloseTo(5)
    expect(b.position).toBeCloseTo(6)
  })
})

describe('a response whose columns cannot be named fails loudly', () => {
  it('profoundRows throws without info.query, and on a row whose length differs from it', () => {
    expect(() => profoundRows({ info: {}, data: [] })).toThrow(/info\.query/)
    expect(() => profoundRows({
      info: { query: { dimensions: ['asset_name'], metrics: ['average_position', 'visibility_score'] } },
      data: [{ dimensions: ['Brand'], metrics: [3.5] }],
    })).toThrow(/info\.query/)
  })

  it('the Overview rejects, and logs the client and the request, when a response has no info.query', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    answer = (path, b) => {
      const res = profoundAnswer(b, fixture(path, b))
      return path.endsWith('/visibility') && b.dimensions.join() === 'asset_name' ? { info: {}, data: res.data } : res
    }
    await expect(getProfoundOverview('c', RANGE)).rejects.toThrow(/info\.query/)
    expect(err.mock.calls.some((c) => String(c[0]).includes('[profound]') && String(c[0]).includes('client=c')
      && String(c[0]).includes('/v1/reports/visibility') && String(c[0]).includes('dimensions=asset_name')
      && String(c[0]).includes('metrics=visibility_score,share_of_voice,average_position'))).toBe(true)
  })

  it('an empty answer that carries info.query gives empty tables, not a rejection', async () => {
    // Live, 2 Dec 2026: a brand-filtered request matching no asset returns data [] WITH info.query. The model and
    // prompt requests are filtered to the client's brand, so a brand name Profound does not know lands here.
    answer = (path, b) => (b.filters ? profoundAnswer(b, []) : profoundAnswer(b, fixture(path, b)))
    const o = await getProfoundOverview('c', RANGE)
    expect(o.llmBreakdown).toEqual([])
    expect(o.trackedPrompts).toEqual([])
    expect(o.brandRankings).toHaveLength(2)
  })

  it('the Overview rejects when info.query does not carry a column it asked for', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    answer = (path, b) => {
      const res = profoundAnswer(b, fixture(path, b))
      if (!(path.endsWith('/visibility') && b.dimensions.join() === 'model')) return res
      // Profound names share_of_voice something else: the column must not silently read as 0.
      const metrics = res.info.query.metrics.map((m) => (m === 'share_of_voice' ? 'sov' : m))
      return { ...res, info: { query: { ...res.info.query, metrics } } }
    }
    await expect(getProfoundOverview('c', RANGE)).rejects.toThrow(/share_of_voice/)
  })
})
