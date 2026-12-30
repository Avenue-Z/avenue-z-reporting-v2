import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The two things issue 882 also needs on production's code, which dev already had: Peec's daily rows read to the end, and
// Profound never sent a date range it refuses. Only fetch, the cache wrapper and the client lookup are faked.
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ peecCustomerProjectId: 'or_test', profoundCategoryId: 'cat_test', peecYourBrand: 'Brand', domain: 'brand.example' })),
}))

import { getPeecOverview } from '@/lib/peec/client'
import { getProfoundOverview } from '@/lib/profound/client'

const DAY = 86_400_000
const days = (from: string, to: string) => {
  const out: string[] = []
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) out.push(new Date(t).toISOString().slice(0, 10))
  return out
}
type Body = { start_date: string; end_date: string; dimensions?: string[]; limit?: number; offset?: number }
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'skc-test')
  vi.stubEnv('PROFOUND_AI_ACCESS_TOKEN', 'test-key')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

it('reads every daily row Peec has, so a project with many brands keeps its newest days', async () => {
  vi.setSystemTime(new Date('2026-12-30T17:00:00Z'))
  const brands = ['Brand', ...Array.from({ length: 49 }, (_, i) => `Rival ${i}`)] // 50 a day: 10,000 rows is 200 days
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const b = (init?.body ? JSON.parse(init.body) : {}) as Body
    if (!url.endsWith('/reports/brands') || b.dimensions?.[0] !== 'date') return json({ data: [], totalCount: 0 })
    const rows = days(b.start_date, b.end_date).flatMap((date) => brands.map((name) => ({
      brand: { id: name, name }, date, visibility_count: 30, visibility_total: 100, share_of_voice: 0.02,
      sentiment_sum: 0, sentiment_count: 0, position_sum: 1, position_count: 1 })))
    return json({ data: rows.slice(b.offset ?? 0, (b.offset ?? 0) + (b.limit ?? 100)) })
  }))
  const d = await getPeecOverview('c', 'last_365_days')
  expect(d.dailyVisibility).toHaveLength(364)
  expect(d.dailyVisibility.at(-1)!.date).toBe('2026-12-30')
  expect(d.weeklyVisibility.at(-1)!.weekStart).toBe('2026-12-28')
})

describe('Profound answers the trend request', () => {
  // As Profound does: 422 when the end is after today in New York, or is not after the start.
  const refuse = (b: Body, todayNY: string) => b.end_date > todayNY || b.start_date >= b.end_date
  it.each([
    ['an ordinary evening', '2026-12-31T01:00:00Z', '2026-12-30'], ['New Year\'s Eve, 8 PM', '2027-01-01T01:00:00Z', '2026-12-31'],
    ['just after midnight on Jan 1', '2027-01-01T05:10:00Z', '2027-01-01'], ['Jan 1, noon', '2027-01-01T17:00:00Z', '2027-01-01'],
    ['Feb 1, noon', '2027-02-01T17:00:00Z', '2027-02-01'],
  ])('%s', async (_when, now, todayNY) => {
    vi.setSystemTime(new Date(now))
    const trend: Body[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { body?: string }) => {
      const b = JSON.parse(init!.body!) as Body
      if (b.start_date.endsWith('-01-01')) trend.push(b)
      if (refuse(b, todayNY)) return json({ detail: 'refused' }, 422)
      const byDay = b.dimensions?.[0] === 'date'
      return json({ info: {}, data: byDay ? days(b.start_date, b.end_date).slice(0, -1).map((d) => ({ dimensions: [d, 'Brand'], metrics: [0.3] })) : [] })
    }))
    const d = await getProfoundOverview('c', 'last_30_days')
    expect(trend).toHaveLength(1)
    expect(d.dailyVisibility.length).toBeGreaterThan(28)
  })
})
