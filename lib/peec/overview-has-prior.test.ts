import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A brand or domain with no row in the comparison window is flagged `hasPrior: false` (spec 5.3: a consumer shows
 * `–`, never `0.0 pts`), while its v1 deltas stay 0 so every v1 part renders as before. Only `fetch` is faked (plus
 * the cache wrapper and the client lookup), so this runs the real getPeecOverview.
 */
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ peecCustomerProjectId: 'or_test', peecYourBrand: 'Brand', domain: 'brand.example' })),
}))

import { getPeecOverview } from './client'

const RANGE = 'custom:2026-10-31,2026-11-29'
const CURRENT_START = '2026-10-31'

const brand = (id: string, name: string, visCount: number) => ({
  brand: { id, name },
  visibility: 0, visibility_count: visCount, visibility_total: 10,
  share_of_voice: 0.2, sentiment: 50, sentiment_sum: 50, sentiment_count: 1,
  position: 2, position_sum: 2, position_count: 1, mention_count: 1,
})
const domain = (d: string, retrieved: number) => ({
  domain: d, classification: 'EDITORIAL', retrieved_percentage: retrieved, citation_rate: 0.5,
  retrieval_count: 1, citation_count: 3, retrieved_chat_count: 1, total_chat_count: 1,
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
  vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'skc-test')
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) as { start_date?: string; dimensions?: string[] } : {}
    const isCurrent = body.start_date === CURRENT_START
    let data: unknown[] = []
    if (url.endsWith('/reports/brands') && !body.dimensions) {
      data = isCurrent
        ? [brand('b1', 'Brand', 6), brand('b2', 'Newcomer', 4)]
        : [brand('b1', 'Brand', 3)]
    } else if (url.endsWith('/reports/domains') && !body.dimensions) {
      data = isCurrent ? [domain('old.example', 0.4), domain('new.example', 0.3)] : [domain('old.example', 0.2)]
    }
    return new Response(JSON.stringify({ data, totalCount: data.length }), { status: 200 })
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('getPeecOverview hasPrior', () => {
  it('flags a brand with no prior row false (delta still 0) and a brand in both windows true', async () => {
    const o = await getPeecOverview('c', RANGE)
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
    const o = await getPeecOverview('c', RANGE)
    const old = o.topDomains.find((d) => d.domain === 'old.example')!
    const fresh = o.topDomains.find((d) => d.domain === 'new.example')!
    expect(old.hasPrior).toBe(true)
    expect(old.retrievedDelta).toBeCloseTo(20)
    expect(fresh.hasPrior).toBe(false)
    expect(fresh.retrievedDelta).toBe(0)
    expect(fresh.citationRateDelta).toBe(0)
  })
})
