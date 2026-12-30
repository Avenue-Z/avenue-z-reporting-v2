import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Issue 882: the year-to-date AEO views went blank at New Year (7 PM New York on Dec 31, when the UTC year turns).
// Only `fetch`, the cache wrapper and the client lookup are faked, so this runs the real overview fetchers and the real
// Executive Overview card.
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ peecCustomerProjectId: 'or_test', profoundCategoryId: 'cat_test', peecYourBrand: 'Brand', domain: 'brand.example' })),
}))

import { buildStages } from '@/components/report-sections/executive-overview/stages'
import { getPeecOverview } from '@/lib/peec/client'
import { getProfoundOverview } from '@/lib/profound/client'
import { AEO_REFERENCE_RANGE, trendRowsToShow, trendWindow } from './trend-window'

const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const at = (s: string) => new Date(s)

describe('trendWindow', () => {
  it('is Jan 1 to today, unchanged, for the rest of the year', () => {
    expect(trendWindow(at('2026-11-30T12:00:00Z'))).toEqual({ startDate: '2026-01-01', endDate: '2026-11-30', year: 2026, lastYearCandidate: null })
  })
  it('stays in the old year until midnight New York, and never reaches into the new one', () => {
    expect(trendWindow(at('2027-01-01T00:30:00Z'))).toEqual({ startDate: '2026-01-01', endDate: '2026-12-31', year: 2026, lastYearCandidate: null })
  })
  it('also asks for last year until the new year has four full Monday to Sunday weeks', () => {
    expect(trendWindow(at('2027-01-01T05:30:00Z'))).toEqual({ startDate: '2026-01-01', endDate: '2027-01-01', year: 2027, lastYearCandidate: 2026 })
    // 2027's first full week is Jan 4 to 10, the fourth ends Sunday Jan 31.
    expect(trendWindow(at('2027-02-01T04:30:00Z')).lastYearCandidate).toBe(2026) // 11:30 PM on Jan 31 in New York
    expect(trendWindow(at('2027-02-01T05:30:00Z'))).toEqual({ startDate: '2027-01-01', endDate: '2027-02-01', year: 2027, lastYearCandidate: null })
  })
  it('switches once a year, between Jan 29 and Feb 4, on a Monday, whatever day Jan 1 falls on', () => {
    for (let y = 2027; y <= 2040; y++) {
      const flags = Array.from({ length: 365 }, (_, i) => trendWindow(new Date(Date.UTC(y, 0, 1 + i, 17))).lastYearCandidate !== null)
      const first = flags.indexOf(false)
      expect(flags.slice(first).some(Boolean)).toBe(false)
      expect(first).toBeGreaterThanOrEqual(28)
      expect(first).toBeLessThanOrEqual(34)
      expect(new Date(Date.UTC(y, 0, 1 + first)).getUTCDay()).toBe(1)
    }
  })
})

describe('trendRowsToShow', () => {
  const january = trendWindow(at('2027-01-06T17:00:00Z'))
  const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => iso(Date.parse(from) + i * DAY))
  const pick = (rows: string[], w = january) => trendRowsToShow(rows, (d) => d, w)

  it('shows last year alone, and names it, while it has more days than this year', () => {
    const last = days('2026-01-22', 344)
    expect(pick([...last, ...days('2027-01-01', 6)])).toEqual({ rows: last, lastYear: 2026 })
  })
  it('shows this year for a client with less of last year than of this one', () => {
    const now = days('2027-01-01', 6)
    expect(pick([...days('2026-12-30', 2), ...now])).toEqual({ rows: now, lastYear: null })
    expect(pick(now)).toEqual({ rows: now, lastYear: null })
  })
  it('counts days, not rows, so many brands on few days do not win', () => {
    const now = days('2027-01-01', 6)
    expect(pick([...Array(50).fill('2026-12-31'), ...now]).lastYear).toBeNull()
  })
  it('leaves every row alone for the rest of the year', () => {
    const rows = days('2026-01-01', 3)
    expect(pick(rows, trendWindow(at('2026-06-01T12:00:00Z')))).toEqual({ rows, lastYear: null })
  })
  it('does not throw on a row with no date', () => {
    expect(trendRowsToShow([{ d: undefined }, { d: '2027-01-02' }], (r) => r.d, january)).toEqual({ rows: [{ d: '2027-01-02' }], lastYear: null })
  })
})

describe('the AEO views across New Year', () => {
  /** Days with data, inclusive. */
  let dataFrom = '2026-01-22'
  const eachDay = (from: string, to: string) => {
    const out: string[] = []
    const last = iso(Date.now())
    for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) if (iso(t) >= dataFrom && iso(t) <= last) out.push(iso(t))
    return out
  }

  beforeEach(() => {
    dataFrom = '2026-01-22'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'skc-test')
    vi.stubEnv('PROFOUND_AI_ACCESS_TOKEN', 'test-key')
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      const b = (init?.body ? JSON.parse(init.body) : {}) as { start_date: string; end_date: string; dimensions?: string[]; metrics?: string[]; offset?: number }
      const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200 })
      if (url.includes('profound')) {
        const dims = [...(b.dimensions ?? [])].sort(), metrics = [...(b.metrics ?? [])].sort()
        const data = dims.join() === 'asset_name,date'
          ? eachDay(b.start_date, iso(Date.parse(b.end_date) - DAY)).map((d) => ({ dimensions: ['Brand', d], metrics: [0.3] }))
          : []
        return json({ info: { query: { dimensions: dims, metrics } }, data })
      }
      if (!url.endsWith('/reports/brands') || b.offset) return json({ data: [], totalCount: 0 })
      const byDay = b.dimensions?.[0] === 'date'
      const rows = eachDay(b.start_date, b.end_date).flatMap((date) => ['Brand', 'Rival'].map((name) => ({
        brand: { id: name, name }, date, visibility: 0.3, visibility_count: 30, visibility_total: 100, share_of_voice: 0.05,
        sentiment: 0, sentiment_sum: 0, sentiment_count: 0, position: 1, position_sum: 1, position_count: 1,
      })))
      return json({ data: byDay ? rows : b.dimensions ? [] : rows.slice(-2), totalCount: 0 })
    }))
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  const card = async () => buildStages({
    totals: null, cmpTotals: null, trendRows: [], peecConnected: true, now: new Date(),
    peec: await getPeecOverview('c', AEO_REFERENCE_RANGE),
  } as unknown as Parameters<typeof buildStages>[0]).find((s) => s.key === 'aeo')!

  it.each([
    ['Dec 31, 7:30 PM New York', '2027-01-01T00:30:00Z'], ['Jan 1', '2027-01-01T17:00:00Z'], ['Jan 4', '2027-01-04T17:00:00Z'],
    ['Jan 6', '2027-01-06T17:00:00Z'], ['Jan 13', '2027-01-13T17:00:00Z'], ['Feb 1', '2027-02-01T17:00:00Z'],
  ])('%s: the Executive Overview card has its visibility, change and share of voice', async (_label, now) => {
    vi.setSystemTime(at(now))
    const c = await card()
    expect(c.metric).toBe('30.0%')
    expect(c.delta).toBeCloseTo(0)
    expect(c.subMetric).toBe('5.0% share of voice, last 12 months')
  })

  describe.each([['Peec', getPeecOverview], ['Profound', getProfoundOverview]] as const)('%s trend chart', (_name, get) => {
    const trend = async (now: string) => {
      vi.setSystemTime(at(now))
      const d = await get('c', 'last_30_days')
      return { first: d.dailyVisibility[0]?.date.slice(0, 10), last: d.dailyVisibility.at(-1)?.date.slice(0, 10), lastYear: d.trendLastYear }
    }
    it('is the year to date before New Year', async () => {
      expect(await trend('2026-12-29T17:00:00Z')).toMatchObject({ first: '2026-01-22', lastYear: null })
    })
    it('still draws 2026 on New Year\'s Eve after 7 PM New York', async () => {
      const t = await trend('2027-01-01T00:30:00Z')
      expect(t).toMatchObject({ first: '2026-01-22', lastYear: null })
      expect(t.last! <= '2026-12-31').toBe(true)
    })
    it.each(['2027-01-01T17:00:00Z', '2027-01-31T17:00:00Z'])('draws all of 2026 and says so (%s)', async (now) => {
      expect(await trend(now)).toEqual({ first: '2026-01-22', last: '2026-12-31', lastYear: 2026 })
    })
    it('goes back to the year to date on Feb 1', async () => {
      expect(await trend('2027-02-01T17:00:00Z')).toMatchObject({ first: '2027-01-01', lastYear: null })
    })
    it('draws January for a client tracked only since New Year', async () => {
      dataFrom = '2027-01-01'
      expect(await trend('2027-01-06T17:00:00Z')).toMatchObject({ first: '2027-01-01', lastYear: null })
    })
  })
})

it('no page asks an AEO provider for year_to_date: it is empty every January', () => {
  const files = ['components', 'lib', 'app'].flatMap((dir) =>
    readdirSync(join(process.cwd(), dir), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f)).map((f) => join(dir, f)))
  const bad = files.filter((f) => /get(Peec|Profound)Overview\([^)]*year_to_date/.test(readFileSync(join(process.cwd(), f), 'utf8')))
  expect(bad).toEqual([])
})
