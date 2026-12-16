import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * #653 (Thomas, review of #642): the Peec overview took the client by substring, so with "Renaissance" configured and
 * only "Renaissance Benefits" tracked, every v1 tile showed that brand's figures as the client's while the rank tile
 * (exact) said "Brand not identified". Every Peec tile now uses the shared exact-first rule (matchClientName). Only
 * `fetch` is faked (plus the cache wrapper and the client lookup), so this runs the real getPeecOverview.
 */
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
const configured = vi.hoisted(() => ({ brand: 'Renaissance' }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ peecCustomerProjectId: 'or_test', peecYourBrand: configured.brand, domain: 'brand.example' })),
}))

import { getPeecOverview } from './client'

const RANGE = 'custom:2026-10-31,2026-11-29'
const row = (id: string, name: string, visCount: number, extra: Record<string, unknown> = {}) => ({
  brand: { id, name },
  visibility: 0, visibility_count: visCount, visibility_total: 10,
  share_of_voice: 0.2, sentiment: 50, sentiment_sum: 50, sentiment_count: 1,
  position: 2, position_sum: 2, position_count: 1, mention_count: 1, ...extra,
})
let brands: ReturnType<typeof row>[] = []

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
  vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'skc-test')
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) as { dimensions?: string[] } : {}
    const dims = body.dimensions?.join() ?? ''
    let data: unknown[] = []
    if (url.endsWith('/reports/brands') && dims === '') data = brands
    // Per-model rows: one per brand on ChatGPT, so the client's per-model figure shows which brand was taken.
    if (url.endsWith('/reports/brands') && dims === 'model_channel_id,model_id') {
      data = brands.map((b) => ({ ...b, model: { id: 'chatgpt-scraper' }, model_channel: { id: 'openai-0' } }))
    }
    return new Response(JSON.stringify({ data, totalCount: data.length }), { status: 200 })
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const yours = (o: Awaited<ReturnType<typeof getPeecOverview>>) => o.brandRankings.filter((b) => b.isYou).map((b) => b.name)

describe('the Peec overview takes the client by the shared exact-first rule (#653)', () => {
  it('Thomas\'s case: "Renaissance" configured, only "Renaissance Benefits" tracked: no client, no client figures', async () => {
    configured.brand = 'Renaissance'
    brands = [row('b1', 'Renaissance Benefits', 6), row('b2', 'Guardian', 4)]
    const o = await getPeecOverview('c-653a', RANGE)
    expect(yours(o)).toEqual([])
    expect(o.llmBreakdown).toEqual([])
    // Both brands are competitors in the average.
    expect(o.competitorAverages.visibility).toBeCloseTo(50)
  })

  it('the exact name beside a longer one: only the exact one is the client, the other is a competitor', async () => {
    configured.brand = 'Renaissance'
    brands = [row('b1', 'Renaissance Benefits', 8), row('b2', 'Renaissance', 3), row('b3', 'Guardian', 4)]
    const o = await getPeecOverview('c-653b', RANGE)
    expect(yours(o)).toEqual(['Renaissance'])
    expect(o.llmBreakdown.map((m) => [m.model, m.visibility])).toEqual([['ChatGPT', 30]])
    expect(o.competitorAverages.visibility).toBeCloseTo(60)
  })

  it('a unique case or spacing variant is the client; two of them leave it unidentified', async () => {
    configured.brand = 'renaissance'
    brands = [row('b1', 'Renaissance', 3), row('b2', 'Guardian', 4)]
    expect(yours(await getPeecOverview('c-653c', RANGE))).toEqual(['Renaissance'])
    brands = [row('b1', 'Renaissance', 3), row('b2', 'RENAISSANCE', 2)]
    expect(yours(await getPeecOverview('c-653d', RANGE))).toEqual([])
  })
})
