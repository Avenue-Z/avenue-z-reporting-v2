import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('./client', async (orig) => ({
  ...(await orig<typeof import('./client')>()),
  profoundPost: vi.fn(),
}))
vi.mock('./assets', async (orig) => ({
  ...(await orig<typeof import('./assets')>()),
  getProfoundAssets: vi.fn(),
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))

import { profoundPost } from './client'
import { getProfoundAssets, type ProfoundAsset } from './assets'
import { getClientBySlug } from '@/lib/db/queries'
import type { ProfoundNamedRow } from './report-rows'
import { buildProfoundBrandRows, getProfoundVisibilityV2 } from './visibility-v2'
import { bucketDaily } from '@/lib/aeo/bucket'

const assets: ProfoundAsset[] = [
  { name: 'Avenue Z', website: 'avenuez.com', alternateDomains: [], isOwned: true },
  { name: 'iPullRank', website: 'ipullrank.com', alternateDomains: [], isOwned: false },
  { name: 'NoSite', website: null, alternateDomains: [], isOwned: false },
]
const vis = (name: string, v: number, s: number): ProfoundNamedRow => ({
  dims: { asset_name: name },
  metrics: { visibility_score: v, share_of_voice: s },
})
const cite = (host: string, share: number): ProfoundNamedRow => ({
  dims: { hostname: host },
  metrics: { citation_share: share, count: 10 },
})

const current = [vis('Avenue Z', 0.1859, 0.0224), vis('iPullRank', 0.3, 0.05), vis('NoSite', 0.1, 0.01), vis('Siege Media', 0.9, 0.5)]
const prior = [vis('Avenue Z', 0.1, 0.02), vis('iPullRank', 0.25, 0.04)]
const cites = [cite('www.avenuez.com', 0.02), cite('blog.ipullrank.com', 0.01), cite('ipullrank.com', 0.03)]

describe('buildProfoundBrandRows', () => {
  const rows = buildProfoundBrandRows(assets, current, prior, cites, [cite('avenuez.com', 0.01)], 'Avenue Z')

  it('drops untracked names and ranks by visibility', () => {
    expect(rows.map((r) => r.name)).toEqual(['iPullRank', 'Avenue Z', 'NoSite'])
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3])
  })
  it('sums citation share over matching hostnames as percent', () => {
    const by = Object.fromEntries(rows.map((r) => [r.name, r]))
    expect(by['Avenue Z'].usedAsSource).toBeCloseTo(2.0)
    expect(by['iPullRank'].usedAsSource).toBeCloseTo(4.0)
    expect(by['NoSite'].usedAsSource).toBeNull()
    expect(by['Avenue Z'].usedAsSourcePrior).toBeCloseTo(1.0)
  })
  it('has null prior without a prior row', () => {
    expect(rows.find((r) => r.name === 'NoSite')!.visibilityPrior).toBeNull()
    expect(rows.find((r) => r.name === 'NoSite')!.sovPrior).toBeNull()
  })
  it('converts fractions to percents and flags you', () => {
    const az = rows.find((r) => r.name === 'Avenue Z')!
    expect(az.visibility).toBeCloseTo(18.59)
    expect(az.visibilityPrior).toBeCloseTo(10)
    expect(az.isYou).toBe(true)
    expect(rows.find((r) => r.name === 'iPullRank')!.isYou).toBe(false)
  })
  it('flags only the resolved you', () => {
    const r = buildProfoundBrandRows(assets, current, prior, cites, [], 'Avenue Z')
    expect(r.find((x) => x.name === 'Avenue Z')!.isYou).toBe(true)
    expect(r.find((x) => x.name === 'iPullRank')!.isYou).toBe(false)
  })
  it('gives 0 when the asset has a domain with no matching hostname', () => {
    const r = buildProfoundBrandRows(assets, current, prior, [cite('other.com', 0.5)], [cite('other.com', 0.5)], 'Avenue Z')
    expect(r.find((x) => x.name === 'Avenue Z')!.usedAsSource).toBe(0)
    expect(r.find((x) => x.name === 'Avenue Z')!.usedAsSourcePrior).toBe(0)
  })
  // Final review I1: a window with no citation rows at all has no figure, never a fabricated 0 (Peec's rule).
  it('is null, not 0, for a window with no citation rows', () => {
    const r = buildProfoundBrandRows(assets, current, prior, [], [], 'Avenue Z')
    expect(r.find((x) => x.name === 'Avenue Z')!.usedAsSource).toBeNull()
    expect(r.find((x) => x.name === 'Avenue Z')!.usedAsSourcePrior).toBeNull()
  })
  // Final review I2: a brand new this period has no prior in any column.
  it('has a null Citation share prior for a brand with no prior row, even when the prior window cites it', () => {
    const r = buildProfoundBrandRows(assets, current, [vis('iPullRank', 0.25, 0.04)], cites, [cite('avenuez.com', 0.01)], 'Avenue Z')
    const az = r.find((x) => x.name === 'Avenue Z')!
    expect(az.visibilityPrior).toBeNull()
    expect(az.sovPrior).toBeNull()
    expect(az.usedAsSourcePrior).toBeNull()
  })
  // Final review M4: a tracked asset with no row this window is still listed (0 visibility, 0 SoV), so the client can always be pinned.
  it('lists a tracked asset missing from the current answer at 0, with its prior, ranked by visibility', () => {
    const r = buildProfoundBrandRows(assets, [vis('iPullRank', 0.3, 0.05), vis('NoSite', 0.1, 0.01)], prior, cites, [cite('avenuez.com', 0.01)], 'Avenue Z')
    expect(r.map((x) => [x.name, x.rank])).toEqual([['iPullRank', 1], ['NoSite', 2], ['Avenue Z', 3]])
    const az = r.find((x) => x.name === 'Avenue Z')!
    expect(az.visibility).toBe(0)
    expect(az.sov).toBe(0)
    expect(az.visibilityPrior).toBeCloseTo(10)
    expect(az.sovPrior).toBeCloseTo(2)
    expect(az.usedAsSourcePrior).toBeCloseTo(1)
    expect(az.isYou).toBe(true)
    const none = buildProfoundBrandRows(assets, [vis('iPullRank', 0.3, 0.05)], [], cites, [], 'Avenue Z').find((x) => x.name === 'NoSite')!
    expect([none.visibility, none.sov, none.visibilityPrior, none.sovPrior]).toEqual([0, 0, null, null])
  })
})

// Thomas, PR #587 (comment 4775913149): an empty current visibility report is no data, not every brand measured at 0.0%. With
// current [] and a prior of visibility 10 / share of voice 2, no row may show a drop that was never measured.
describe('buildProfoundBrandRows with an empty current report', () => {
  it('lists no brand at all', () => {
    expect(buildProfoundBrandRows(assets, [], [vis('Avenue Z', 0.1, 0.02)], cites, [cite('avenuez.com', 0.01)], 'Avenue Z')).toEqual([])
  })
  it('still lists an unmentioned asset at 0 when the report has other rows', () => {
    const r = buildProfoundBrandRows(assets, [vis('iPullRank', 0.3, 0.05)], [vis('Avenue Z', 0.1, 0.02)], cites, [], 'Avenue Z')
    const az = r.find((x) => x.name === 'Avenue Z')!
    expect([az.visibility, az.sov, az.visibilityPrior, az.sovPrior]).toEqual([0, 0, 10, 2])
  })
})

describe('getProfoundVisibilityV2', () => {
  beforeEach(() => {
    vi.mocked(profoundPost).mockReset()
    vi.mocked(getClientBySlug).mockResolvedValue({ profoundCategoryId: 'cat1', peecYourBrand: 'Avenue Z' } as never)
    vi.mocked(getProfoundAssets).mockResolvedValue(assets)
    vi.mocked(profoundPost).mockImplementation((async (path: string, body: { dimensions: string[]; metrics: string[] }) => {
      const dims = [...body.dimensions].sort()
      const metrics = [...body.metrics].sort()
      return {
        info: { query: { dimensions: dims, metrics } },
        data: [{ dimensions: dims.map((d) => (d === 'date' ? '2026-11-01' : d === 'hostname' ? 'avenuez.com' : 'Avenue Z')), metrics: metrics.map(() => 0.1) }],
      }
    }) as never)
  })

  it('scopes citations to visibility prompts and never filters visibility by analysis_type', async () => {
    const res = await getProfoundVisibilityV2('avenue-z', 'last_30_days', 'previous_period')
    const calls = vi.mocked(profoundPost).mock.calls as unknown as [string, { filters?: { field: string; value?: unknown }[] }][]
    const cit = calls.filter(([p]) => p === '/v1/reports/citations')
    const vc = calls.filter(([p]) => p === '/v1/reports/visibility')
    expect(cit.length).toBe(2)
    for (const [, b] of cit) expect(b.filters).toContainEqual({ field: 'analysis_type', operator: 'is', value: 'visibility' })
    expect(vc.length).toBe(3)
    for (const [, b] of vc) {
      expect((b.filters ?? []).some((f) => f.field === 'analysis_type')).toBe(false)
      expect(b.filters).toContainEqual({ field: 'asset_name', operator: 'in', value: ['Avenue Z', 'iPullRank', 'NoSite'] })
    }
    expect(res.usedAsSourceBasis).toBe('citations')
    expect(res.roster).toEqual(['Avenue Z', 'iPullRank', 'NoSite'])
    expect(res.trend.find((t) => t.name === 'Avenue Z')!.points[0]).toEqual({ date: '2026-11-01', visibility: 10 })
  })

  // Final review I3: a configured name that names no tracked brand flags nobody (never the own flag, never a substring).
  it('flags nobody when peecYourBrand names no tracked brand, even with an owned asset', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue({ profoundCategoryId: 'cat1', peecYourBrand: 'Rank' } as never)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const res = await getProfoundVisibilityV2('avenue-z', 'last_30_days', 'previous_period')
    expect(res.brands.some((b) => b.isYou)).toBe(false)
    expect(res.trend.some((t) => t.isYou)).toBe(false)
    expect(warn).toHaveBeenCalledWith('[aeo-v2] no tracked brand is named "Rank"')
    warn.mockRestore()
  })

  it('flags the owned asset as you when peecYourBrand is empty', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue({ profoundCategoryId: 'cat1', peecYourBrand: null } as never)
    const res = await getProfoundVisibilityV2('avenue-z', 'last_30_days', 'previous_period')
    expect(res.brands.filter((b) => b.isYou).map((b) => b.name)).toEqual(['Avenue Z'])
  })

  // Thomas, PR #587 (comment 4775913142): the client comes from the tracked assets, so the chart can find it whatever the window.
  it('exposes the client resolved from the tracked assets', async () => {
    const res = await getProfoundVisibilityV2('avenue-z', 'last_30_days', 'previous_period')
    expect(res.you).toBe('Avenue Z')
    vi.mocked(getClientBySlug).mockResolvedValue({ profoundCategoryId: 'cat1', peecYourBrand: 'iPullRank' } as never)
    expect((await getProfoundVisibilityV2('avenue-z', 'last_30_days', 'previous_period')).you).toBe('iPullRank')
  })

  // Final review M8: fail closed with an error card, as Peec does.
  it('throws without a category', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue({ profoundCategoryId: null } as never)
    await expect(getProfoundVisibilityV2('x', 'last_30_days', 'previous_period')).rejects.toThrow('[profound] no Profound category configured for x')
    expect(profoundPost).not.toHaveBeenCalled()
  })

  it('throws when the category has no tracked assets', async () => {
    vi.mocked(getProfoundAssets).mockResolvedValue([])
    await expect(getProfoundVisibilityV2('x', 'last_30_days', 'previous_period')).rejects.toThrow('[profound] no tracked assets for x')
    expect(profoundPost).not.toHaveBeenCalled()
  })
})

// Test-gap hunt (slice 2): the windows each request is sent with, and that each answer lands in the right column. The default
// mock above answers every window alike, so a swapped window or an ignored comparison mode passed it.
describe('getProfoundVisibilityV2 windows', () => {
  const RANGE = 'custom:2026-10-25,2026-11-23'
  type Body = { start_date: string; end_date: string; dimensions: string[]; metrics: string[]; date_interval?: string }
  const sent = () => (vi.mocked(profoundPost).mock.calls as unknown as [string, Body][])
  const labels = () => sent().map(([path, b]) => `${path} ${[...b.dimensions].sort().join('+')} ${b.start_date}..${b.end_date}`).sort()

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
    vi.mocked(profoundPost).mockReset()
    vi.mocked(getClientBySlug).mockResolvedValue({ profoundCategoryId: 'cat1', peecYourBrand: 'Avenue Z' } as never)
    vi.mocked(getProfoundAssets).mockResolvedValue(assets)
    vi.mocked(profoundPost).mockImplementation((async (path: string, body: Body) => {
      const dims = [...body.dimensions].sort()
      const metrics = [...body.metrics].sort()
      const lastYear = body.start_date.startsWith('2025')
      const answer = (data: { dimensions: string[]; metrics: number[] }[]) => ({ info: { query: { dimensions: dims, metrics } }, data })
      // Metrics come back in alphabetical order: citation_share, count / share_of_voice, visibility_score / visibility_score.
      if (path === '/v1/reports/citations') return answer([{ dimensions: ['avenuez.com'], metrics: [lastYear ? 0.01 : 0.03, 5] }])
      if (dims.includes('date')) {
        // An untracked brand in the YTD answer must not get a line.
        return answer([{ dimensions: ['Avenue Z', '2026-01-05'], metrics: [0.2] }, { dimensions: ['Siege Media', '2026-01-05'], metrics: [0.9] }])
      }
      return answer([{ dimensions: ['Avenue Z'], metrics: lastYear ? [0.02, 0.1] : [0.04, 0.3] }])
    }) as never)
  })
  afterEach(() => vi.useRealTimers())

  it('sends current, same-period-last-year and daily year-to-date windows, and reads each into its column', async () => {
    const res = await getProfoundVisibilityV2('avenue-z', RANGE, 'previous_year')
    expect(labels()).toEqual([
      '/v1/reports/citations hostname 2025-10-25..2025-11-24',
      '/v1/reports/citations hostname 2026-10-25..2026-11-24',
      '/v1/reports/visibility asset_name 2025-10-25..2025-11-24',
      '/v1/reports/visibility asset_name 2026-10-25..2026-11-24',
      '/v1/reports/visibility asset_name+date 2026-01-01..2026-11-30',
    ])
    expect(sent().find(([, b]) => b.dimensions.includes('date'))![1].date_interval).toBe('day')
    const az = res.brands.find((b) => b.name === 'Avenue Z')!
    expect([az.visibility, az.visibilityPrior, az.sov, az.sovPrior, az.usedAsSource, az.usedAsSourcePrior].map((v) => Math.round(v! * 100) / 100))
      .toEqual([30, 10, 4, 2, 3, 1])
    // Every tracked asset has a line over the measured day (#590 ●1: no row is 0); the untracked Siege Media has none.
    expect(res.trend.map((t) => t.name)).toEqual(['Avenue Z', 'iPullRank', 'NoSite'])
    expect(res.trend.map((t) => t.points.map((p) => Math.round(p.visibility)))).toEqual([[20], [0], [0]])
  })

  it('sends the day after a range ending 22 Nov, for the current and the prior window alike', async () => {
    await getProfoundVisibilityV2('avenue-z', 'custom:2026-10-24,2026-11-22', 'previous_period')
    const ends = sent().filter(([, b]) => !b.dimensions.includes('date')).map(([, b]) => b.end_date)
    expect(ends.sort()).toEqual(['2026-10-24', '2026-10-24', '2026-11-23', '2026-11-23'])
  })

  it('a range ending today sends equal numbers of finished days in both windows', async () => {
    await getProfoundVisibilityV2('avenue-z', 'custom:2026-11-01,2026-11-30', 'previous_period')
    expect(labels().filter((l) => !l.includes('date'))).toEqual([
      '/v1/reports/citations hostname 2026-10-02..2026-10-31',
      '/v1/reports/citations hostname 2026-11-01..2026-11-30',
      '/v1/reports/visibility asset_name 2026-10-02..2026-10-31',
      '/v1/reports/visibility asset_name 2026-11-01..2026-11-30',
    ])
  })

  it('in the hours when UTC is a day ahead of US Eastern, nothing is sent past the Eastern today', async () => {
    vi.setSystemTime(new Date('2026-12-11T02:43:00Z')) // 21:43 on 10 Dec in New York: Profound's today is 10 Dec
    await getProfoundVisibilityV2('avenue-z', 'custom:2026-12-04,2026-12-10', 'previous_period')
    expect(labels()).toEqual([
      '/v1/reports/citations hostname 2026-11-27..2026-12-03',
      '/v1/reports/citations hostname 2026-12-04..2026-12-10',
      '/v1/reports/visibility asset_name 2026-11-27..2026-12-03',
      '/v1/reports/visibility asset_name 2026-12-04..2026-12-10',
      '/v1/reports/visibility asset_name+date 2026-01-01..2026-12-10',
    ])
  })

  it('at 2 am UTC on 1 January it is still 31 December in New York: the year to date is the whole year', async () => {
    vi.setSystemTime(new Date('2027-01-01T02:00:00Z'))
    await getProfoundVisibilityV2('avenue-z', 'custom:2026-12-01,2026-12-30', 'previous_period')
    expect(labels().filter((l) => l.includes('date'))).toEqual(['/v1/reports/visibility asset_name+date 2026-01-01..2026-12-31'])
  })

  // Issue 882: the year to date holds no finished day on 1 January, so the trend is all of last year until February.
  it('on 1 January the trend asks for all of last year', async () => {
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'))
    await getProfoundVisibilityV2('avenue-z', 'last_30_days', 'previous_period')
    expect(labels().filter((l) => l.includes('date'))).toEqual(['/v1/reports/visibility asset_name+date 2026-01-01..2027-01-01'])
    expect(sent()).toHaveLength(5)
  })

  it('today alone has no finished day, so neither it nor its comparison is sent; the year to date still goes out', async () => {
    await getProfoundVisibilityV2('avenue-z', 'custom:2026-11-30,2026-11-30', 'previous_period')
    expect(labels()).toEqual(['/v1/reports/visibility asset_name+date 2026-01-01..2026-11-30'])
  })

  it('compares with the previous period when asked', async () => {
    await getProfoundVisibilityV2('avenue-z', RANGE, 'previous_period')
    expect(labels().filter((l) => l.endsWith('2026-09-25..2026-10-25'))).toHaveLength(2)
  })
})

// Slice 2 review record (#590, its own ●1): Profound returns no row for an asset on a day no answer mentioned it, so averaging only
// the days present overstated small brands. A day any tracked asset has a row for is a measured day: an asset without one is 0.
describe('getProfoundVisibilityV2 year-to-date trend', () => {
  const WEEK = ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-10', '2026-01-11']
  beforeEach(() => {
    vi.mocked(profoundPost).mockReset()
    vi.mocked(getClientBySlug).mockResolvedValue({ profoundCategoryId: 'cat1', peecYourBrand: 'Avenue Z' } as never)
    vi.mocked(getProfoundAssets).mockResolvedValue(assets)
    vi.mocked(profoundPost).mockImplementation((async (_path: string, body: { dimensions: string[]; metrics: string[] }) => {
      const dims = [...body.dimensions].sort()
      const metrics = [...body.metrics].sort()
      const data = dims.includes('date')
        // Avenue Z at 70% on Monday only; iPullRank has a row every day of the week; NoSite never has one.
        ? [{ dimensions: ['Avenue Z', WEEK[0]], metrics: [0.7] }, ...WEEK.map((d) => ({ dimensions: ['iPullRank', d], metrics: [0.3] }))]
        : []
      return { info: { query: { dimensions: dims, metrics } }, data }
    }) as never)
  })

  it('fills a measured day with no row for an asset as 0, so the week averages 10%, not 70%', async () => {
    const res = await getProfoundVisibilityV2('avenue-z', 'last_30_days', 'previous_period')
    const az = res.trend.find((t) => t.name === 'Avenue Z')!
    expect(az.points).toHaveLength(7)
    expect(az.points.map((p) => p.date)).toEqual(WEEK)
    expect(bucketDaily(az.points, 'weekly')[0].visibility).toBeCloseTo(10)
    expect(bucketDaily(res.trend.find((t) => t.name === 'iPullRank')!.points, 'weekly')[0].visibility).toBeCloseTo(30)
  })

  it('gives every tracked asset the measured days, an unmentioned one at 0', async () => {
    const res = await getProfoundVisibilityV2('avenue-z', 'last_30_days', 'previous_period')
    const none = res.trend.find((t) => t.name === 'NoSite')!
    expect(none.points.map((p) => p.visibility)).toEqual(WEEK.map(() => 0))
  })
})
