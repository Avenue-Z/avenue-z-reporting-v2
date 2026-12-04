import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A brand or domain with no row in the comparison window is flagged `hasPrior: false` (spec 5.3: a consumer shows
 * `–`, never `0.0 pts`), while its v1 deltas stay 0 so every v1 part renders as before. Only `fetch` is faked (plus
 * the cache wrapper and the client lookup), so this runs the real getProfoundOverview.
 */
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ profoundCategoryId: 'cat_test', peecYourBrand: 'Brand', domain: 'brand.example' })),
}))

import { getProfoundOverview } from './client'

const RANGE = 'custom:2026-10-31,2026-11-29'
const CURRENT_START = '2026-10-31'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
  vi.stubEnv('PROFOUND_AI_ACCESS_TOKEN', 'test-key')
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) as { start_date?: string; dimensions?: string[]; metrics?: string[] } : {}
    const isCurrent = body.start_date === CURRENT_START
    const dims = (body.dimensions ?? []).join(',')
    let data: { metrics: number[]; dimensions: string[] }[] = []
    // Names the columns as the cells below are laid out (request order), so a positional reader and a by-name reader
    // (PR #606's profoundRows, which needs info.query) read the same fixture. Other queries answer no rows.
    let query = { dimensions: body.dimensions ?? [], metrics: body.metrics ?? [] }
    if (url.endsWith('/v1/reports/visibility') && dims === 'asset_name') {
      query = { dimensions: ['asset_name'], metrics: ['visibility_score', 'share_of_voice', 'average_position'] }
      data = isCurrent
        ? [{ metrics: [0.6, 0.3, 2], dimensions: ['Brand'] }, { metrics: [0.4, 0.2, 3], dimensions: ['Newcomer'] }]
        : [{ metrics: [0.3, 0.1, 4], dimensions: ['Brand'] }]
    } else if (url.endsWith('/v1/reports/citations') && dims === 'hostname,citation_category') {
      query = { dimensions: ['hostname', 'citation_category'], metrics: ['citation_share', 'count'] }
      data = isCurrent
        ? [{ metrics: [0.4, 8], dimensions: ['old.example', 'Editorial'] }, { metrics: [0.3, 5], dimensions: ['new.example', 'Editorial'] }]
        : [{ metrics: [0.2, 4], dimensions: ['old.example', 'Editorial'] }]
    }
    return new Response(JSON.stringify({ info: { query }, data }), { status: 200 })
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('getProfoundOverview hasPrior', () => {
  it('flags a brand with no prior row false (delta still 0) and a brand in both windows true', async () => {
    const o = await getProfoundOverview('c', RANGE)
    const you = o.brandRankings.find((b) => b.name === 'Brand')!
    const fresh = o.brandRankings.find((b) => b.name === 'Newcomer')!
    expect(you.hasPrior).toBe(true)
    expect(you.visibilityDelta).toBeCloseTo(30)
    expect(fresh.hasPrior).toBe(false)
    expect(fresh.visibilityDelta).toBe(0)
    expect(fresh.sovDelta).toBe(0)
    expect(fresh.positionDelta).toBe(0)
  })

  it('flags a domain with no prior row false (deltas still 0) and a domain in both windows true', async () => {
    const o = await getProfoundOverview('c', RANGE)
    const old = o.topDomains.find((d) => d.domain === 'old.example')!
    const fresh = o.topDomains.find((d) => d.domain === 'new.example')!
    expect(old.hasPrior).toBe(true)
    expect(old.retrievedDelta).toBeCloseTo(20)
    expect(fresh.hasPrior).toBe(false)
    expect(fresh.retrievedDelta).toBe(0)
    expect(fresh.citationRateDelta).toBe(0)
  })
})
