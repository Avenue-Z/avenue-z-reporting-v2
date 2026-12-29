import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Every HubSpot report must follow the calendar into any year. The loaders used to be written for 2025 and 2026 only, so
// from January 1, 2027 every 2027 day read 0. One online ICP contact is created per day here, so a window's right answer is
// simply its number of days.
type Contact = { createdate: string; profile: string; hs_analytics_source: string; hs_analytics_first_form_name: string }
type Filter = { propertyName: string; operator: string; value: string }
const h = vi.hoisted(() => ({ contacts: [] as unknown[], yearLoads: [] as string[] }))

vi.mock('@/lib/db/queries', () => ({ getClientBySlug: async () => ({ slug: 'z', hubspotTokenEnvVar: 'HUBSPOT_YEAR_TEST_TOKEN' }) }))
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
vi.mock('./rate-limit', () => ({ createRateLimiter: () => (fn: () => unknown) => fn() }))
vi.mock('@hubspot/api-client', () => {
  const passes = (c: Contact, f: Filter) => {
    if (f.propertyName === 'createdate') return f.operator === 'GTE' ? Date.parse(c.createdate) >= Number(f.value) : Date.parse(c.createdate) < Number(f.value)
    return f.operator === 'NEQ' ? c.hs_analytics_source !== f.value : c.hs_analytics_source === f.value
  }
  class Client {
    crm = { contacts: { searchApi: { doSearch: async (q: { filterGroups: { filters: Filter[] }[]; limit: number; after: string }) => {
      if (q.limit === 200 && q.after === '0') h.yearLoads.push(new Date(Number(q.filterGroups[0].filters[0].value)).toISOString().slice(0, 4))
      const hit = (h.contacts as Contact[]).filter((c) => q.filterGroups[0].filters.every((f) => passes(c, f)))
      const from = Number(q.after)
      const next = from + q.limit < hit.length ? { next: { after: String(from + q.limit) } } : undefined
      return { total: hit.length, results: hit.slice(from, from + q.limit).map((properties) => ({ properties })), paging: next }
    } } } }
  }
  return { Client }
})

import * as hs from './client'

const DAY = 86_400_000
const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d)
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
/** Days in [from, to), never past today: what one contact a day must add up to. */
const days = (from: number, to: number) => Math.max(0, Math.round((Math.min(to, utcToday() + DAY) - from) / DAY))
const utcToday = () => Date.parse(`${iso(Date.now())}T00:00:00Z`)

function at(now: string) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) })
  h.contacts = []
  for (let t = utc(2025, 1, 1); t <= Date.now(); t += DAY) {
    h.contacts.push({ createdate: new Date(t).toISOString(), profile: 'ICP', hs_analytics_source: 'ORGANIC_SEARCH', hs_analytics_first_form_name: 'Contact us' })
  }
}

beforeEach(() => { vi.stubEnv('HUBSPOT_YEAR_TEST_TOKEN', 'test'); h.yearLoads.length = 0 })
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

const NOWS = [
  '2026-03-15T12:00:00Z', '2026-12-31T23:59:00Z', '2027-01-01T00:01:00Z', '2027-01-03T12:00:00Z', '2027-01-12T12:00:00Z',
  '2027-02-12T12:00:00Z', '2027-05-20T12:00:00Z', '2028-01-01T12:00:00Z', '2028-02-29T12:00:00Z', '2028-12-31T12:00:00Z',
]

describe.each(NOWS)('HubSpot contact numbers on %s', (now) => {
  beforeEach(() => at(now))
  const year = Number(now.slice(0, 4))
  const month = Number(now.slice(5, 7))

  it('counts this year to date, by total and by source', async () => {
    const ytd = days(utc(year, 1, 1), utc(year + 1, 1, 1))
    expect(await hs.getContactStats('z')).toMatchObject({ online: ytd, icp: ytd })
    expect(await hs.getContactBreakdown('z')).toEqual([{ source: 'ORGANIC_SEARCH', icp: ytd, mcp: 0, unidentified: 0 }])
    expect(await hs.getYearlyContactStats('z')).toMatchObject({ currentYear: year, currentYearTotal: ytd })
  })

  it('compares with the same days of last year', async () => {
    const day = Number(now.slice(8, 10))
    const same = year - 1 < 2025 ? 0 : days(utc(year - 1, 1, 1), Date.UTC(year - 1, month - 1, day + 1))
    expect((await hs.getContactStatsYoY('z')).online).toBe(same)
    expect(h.yearLoads).toEqual([String(year - 1)])
  })

  it('counts this month, last month and the last quarter, across New Year too', async () => {
    const m = await hs.getMonthlyContactBreakdown('z')
    const q = Math.floor((month - 1) / 3)
    expect(m.currentMonthTotal).toBe(days(utc(year, month, 1), utc(year, month + 1, 1)))
    expect(m.prevMonthTotal).toBe(days(utc(year, month - 1, 1), utc(year, month, 1)))
    expect(m.prevQuarterMonthlyAvg).toBeCloseTo((year === 2026 && q === 0 ? days(utc(2025, 10, 1), utc(2026, 1, 1)) : days(utc(year, (q - 1) * 3 + 1, 1), utc(year, q * 3 + 1, 1))) / 3)
    // The bars are this year's months only, never last year's.
    expect(m.months.map((x) => x.monthKey)).toEqual(Array.from({ length: month }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`))
  })

  it('counts this quarter, last quarter and the same quarter last year', async () => {
    const q = Math.floor((month - 1) / 3)
    const r = await hs.getQuarterlyContactStats('z')
    expect(r.currentQuarterTotal).toBe(days(utc(year, q * 3 + 1, 1), utc(year, q * 3 + 4, 1)))
    expect(r.prevQuarterTotal).toBe(days(utc(year, q * 3 - 2, 1), utc(year, q * 3 + 1, 1)))
    expect(r.prevYearQuarterTotal).toBe(days(utc(year - 1, q * 3 + 1, 1), utc(year - 1, q * 3 + 4, 1)))
  })

  it('counts this week and last week, in a week that crosses New Year too', async () => {
    const dow = (new Date().getUTCDay() + 6) % 7
    const monday = utcToday() - dow * DAY
    const w = await hs.getWeeklyContactStats('z')
    expect(w.currentWeekTotal).toBe(Math.min(5, dow + 1))
    expect(w.prevWeekTotal).toBe(days(monday - 7 * DAY, monday))
  })

  it('starts the weekly year-to-date list at the week of January 1', async () => {
    const weeks = await hs.getWeeklyYTDContacts('z')
    expect(weeks.reduce((s, x) => s + x.total, 0)).toBe(days(utc(year, 1, 1), utc(year + 1, 1, 1)))
    expect(Date.parse(`${weeks[0].weekStart}T00:00:00Z`)).toBeGreaterThan(utc(year, 1, 1) - 7 * DAY)
  })

  it.each([['this year', 0], ['the last 30 days', 30], ['the last 400 days', 400]] as const)('counts every day of %s', async (_n, back) => {
    const from = Math.max(utc(2025, 1, 1), back === 0 ? utc(year, 1, 1) : utcToday() - back * DAY)
    const want = days(from, utcToday() + DAY)
    const [a, b] = [iso(from), iso(utcToday())]
    expect((await hs.getContactStatsForRange('z', a, b)).online).toBe(want)
    const trend = await hs.getDailyContactTrend('z', a, b)
    expect(trend.every((d) => d.total === 1)).toBe(true)
    expect(trend).toHaveLength(want)
    expect((await hs.getFormBreakdown('z', a, b))[0].total).toBe(want)
    expect((await hs.getDailyFormTrend('z', a, b)).days.every((d) => d.forms['Contact us'] === 1)).toBe(true)
  })
})

describe('which years are loaded', () => {
  beforeEach(() => at('2027-01-12T12:00:00Z'))

  it('loads only the years a range touches', async () => {
    await hs.getContactStatsForRange('z', '2026-12-01', '2026-12-31')
    expect(h.yearLoads).toEqual(['2026'])
  })

  it('never loads a year before 2025 or after this one, whatever range the URL asks for', async () => {
    await hs.getContactStatsForRange('z', '1990-01-01', '2090-12-31')
    expect([...h.yearLoads].sort()).toEqual(['2025', '2026', '2027'])
  })
})
