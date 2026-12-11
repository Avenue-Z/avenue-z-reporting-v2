import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * PR 532 review, finding 5: the Overview fetcher's prior-window requests use the selected comparison. Only `fetch`
 * is faked (plus the cache wrapper and the client lookup), so this runs the real getProfoundOverview and reads the
 * date windows it actually sends to Profound.
 */
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ profoundCategoryId: 'cat_test', peecYourBrand: 'Brand', domain: 'brand.example' })),
}))

import { getProfoundOverview } from './client'

const RANGE = 'custom:2026-10-31,2026-11-29'
// Profound leaves the end date out, so each window is sent one day longer (never past today, 30 Nov here).
const CURRENT = '2026-10-31..2026-11-30'
const YTD = '2026-01-01..2026-11-30'
let windows: string[]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
  vi.stubEnv('PROFOUND_AI_ACCESS_TOKEN', 'test-key')
  windows = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) as { start_date?: string; end_date?: string; dimensions?: string[]; metrics?: string[] } : {}
    if (body.start_date) windows.push(`${body.start_date}..${body.end_date}`)
    // Profound always names its columns in info.query (alphabetically); the Overview refuses a response without it.
    const query = { dimensions: [...(body.dimensions ?? [])].sort(), metrics: [...(body.metrics ?? [])].sort() }
    return new Response(JSON.stringify({ info: { query }, data: [] }), { status: 200 })
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const count = (w: string) => windows.filter((x) => x === w).length
const others = (...known: string[]) => windows.filter((x) => !known.includes(x))

describe('getProfoundOverview comparison windows', () => {
  it('previous_year: every prior request is last year, the YTD request is unchanged', async () => {
    await getProfoundOverview('c', RANGE, 'previous_year')
    const prior = '2025-10-31..2025-11-30'
    // brands and domains for the prior window
    expect(count(prior)).toBe(2)
    expect(count(YTD)).toBe(1)
    expect(others(CURRENT, prior, YTD)).toEqual([])
  })

  it('previous_period (and the default): every prior request is the previous period, the YTD request is unchanged', async () => {
    const prior = '2026-10-01..2026-10-31'
    await getProfoundOverview('c', RANGE, 'previous_period')
    expect(count(prior)).toBe(2)
    expect(count(YTD)).toBe(1)
    expect(others(CURRENT, prior, YTD)).toEqual([])
    windows = []
    await getProfoundOverview('c', RANGE)
    expect(count(prior)).toBe(2)
    expect(others(CURRENT, prior, YTD)).toEqual([])
  })

  it('a range ending today sends equal numbers of finished days in both windows', async () => {
    await getProfoundOverview('c', 'custom:2026-11-01,2026-11-30', 'previous_period')
    // 30 Nov is today (unfinished): current is 1 Nov to 30 Nov (29 days), prior 2 Oct to 31 Oct (29 days)
    expect(count('2026-11-01..2026-11-30')).toBe(7)
    expect(count('2026-10-02..2026-10-31')).toBe(2)
  })

  it('on 1 January the year to date holds no finished day: no request for it, the Overview still resolves', async () => {
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'))
    const res = await getProfoundOverview('c', 'last_30_days')
    expect(windows.some((x) => x.startsWith('2027-01-01'))).toBe(false)
    expect(windows).toHaveLength(9) // the other nine reports, each sent once
    expect(res.dailyVisibility).toEqual([])
    expect(res.competitorDailyVisibility).toEqual([])
  })

  it('today alone has no finished day, so neither it nor its comparison is sent; the year to date still goes out', async () => {
    const res = await getProfoundOverview('c', 'custom:2026-11-30,2026-11-30', 'previous_period')
    expect(windows).toEqual(['2026-01-01..2026-11-30'])
    expect(res.brandRankings).toEqual([])
  })
})
