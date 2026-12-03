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
const CURRENT = '2026-10-31..2026-11-29'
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
    const prior = '2025-10-31..2025-11-29'
    // brands and domains for the prior window
    expect(count(prior)).toBe(2)
    expect(count(YTD)).toBe(1)
    expect(others(CURRENT, prior, YTD)).toEqual([])
  })

  it('previous_period (and the default): every prior request is the previous period, the YTD request is unchanged', async () => {
    const prior = '2026-10-01..2026-10-30'
    await getProfoundOverview('c', RANGE, 'previous_period')
    expect(count(prior)).toBe(2)
    expect(count(YTD)).toBe(1)
    expect(others(CURRENT, prior, YTD)).toEqual([])
    windows = []
    await getProfoundOverview('c', RANGE)
    expect(count(prior)).toBe(2)
    expect(others(CURRENT, prior, YTD)).toEqual([])
  })
})
