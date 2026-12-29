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

  it('in the hours when UTC is a day ahead of US Eastern, nothing is sent past the Eastern today', async () => {
    vi.setSystemTime(new Date('2026-12-11T02:43:00Z')) // 21:43 on 10 Dec in New York: Profound's today is 10 Dec
    await getProfoundOverview('c', 'custom:2026-12-04,2026-12-10', 'previous_period')
    // 6 finished days each: 4 to 9 Dec is sent as 4 to 10 Dec (end date left out), and the prior 27 Nov to 2 Dec as 27 Nov to 3 Dec
    expect(count('2026-12-04..2026-12-10')).toBe(7)
    expect(count('2026-11-27..2026-12-03')).toBe(2)
    expect(count('2026-01-01..2026-12-10')).toBe(1)
    expect(windows.every((w) => w.split('..')[1] <= '2026-12-10')).toBe(true)
  })

  it('at 2 am UTC on 1 January it is still 31 December in New York: the year to date is the whole year', async () => {
    vi.setSystemTime(new Date('2027-01-01T02:00:00Z'))
    await getProfoundOverview('c', 'custom:2026-12-01,2026-12-30', 'previous_period')
    expect(count('2026-01-01..2026-12-31')).toBe(1)
  })

  // Issue 882: the year to date holds no finished day on 1 January, so the trend asks for all of last year until February.
  it('on 1 January the trend asks for all of last year, and the Overview still resolves with no rows', async () => {
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'))
    const res = await getProfoundOverview('c', 'last_30_days')
    expect(windows.some((x) => x.startsWith('2027-01-01'))).toBe(false)
    expect(count('2026-01-01..2027-01-01')).toBe(1)
    expect(windows).toHaveLength(10) // the other nine reports, each sent once
    expect(res.dailyVisibility).toEqual([])
    expect(res.competitorDailyVisibility).toEqual([])
  })

  it('today alone has no finished day, so neither it nor its comparison is sent; the year to date still goes out', async () => {
    const res = await getProfoundOverview('c', 'custom:2026-11-30,2026-11-30', 'previous_period')
    expect(windows).toEqual(['2026-01-01..2026-11-30'])
    expect(res.brandRankings).toEqual([])
  })
})
