import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * PR 532 review, finding 5: the Overview fetcher's prior-window requests use the selected comparison. Only `fetch`
 * is faked (plus the cache wrapper and the client lookup, as the other lib/peec tests do), so this runs the real
 * getPeecOverview and reads the date windows it actually sends to Peec.
 */
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ peecCustomerProjectId: 'or_test', peecYourBrand: 'Brand', domain: 'brand.example' })),
}))

import { getPeecOverview } from './client'

const RANGE = 'custom:2026-10-31,2026-11-29'
const CURRENT = '2026-10-31..2026-11-29'
const YTD = '2026-01-01..2026-11-30'
let windows: string[]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
  vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'skc-test')
  windows = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) as { start_date?: string; end_date?: string } : {}
    if (body.start_date) windows.push(`${body.start_date}..${body.end_date}`)
    return new Response(JSON.stringify({ data: [], totalCount: 0 }), { status: 200 })
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const count = (w: string) => windows.filter((x) => x === w).length
const others = (...known: string[]) => windows.filter((x) => !known.includes(x))

describe('getPeecOverview comparison windows', () => {
  it('previous_year: every prior request is last year, the YTD request is unchanged', async () => {
    await getPeecOverview('c', RANGE, 'previous_year')
    const prior = '2025-10-31..2025-11-29'
    // brands, domains and prompt-level brands for the prior window
    expect(count(prior)).toBe(3)
    expect(count(YTD)).toBe(1)
    expect(others(CURRENT, prior, YTD)).toEqual([])
  })

  it('previous_period (and the default): every prior request is the previous period, the YTD request is unchanged', async () => {
    const prior = '2026-10-01..2026-10-30'
    await getPeecOverview('c', RANGE, 'previous_period')
    expect(count(prior)).toBe(3)
    expect(count(YTD)).toBe(1)
    expect(others(CURRENT, prior, YTD)).toEqual([])
    windows = []
    await getPeecOverview('c', RANGE)
    expect(count(prior)).toBe(3)
    expect(others(CURRENT, prior, YTD)).toEqual([])
  })
})
