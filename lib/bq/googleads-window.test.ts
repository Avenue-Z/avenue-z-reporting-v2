import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('./freshness', () => ({ freshThrough: vi.fn() }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))

import { freshThrough } from './freshness'
import { getClientBySlug } from '@/lib/db/queries'
import { googleAdsWindow } from './googleads-window'
import { AW_OVERVIEW_TABLES, AW_PAGE_TABLES } from './googleads'

const row = (googleAdsAccountId: string) => ({ paidSearchConfig: { googleAdsAccountId, leadActions: [] } }) as never
/** Another client's account: it holds pre-backfill rows, so it keeps the default 2026-04-01 floor. */
const otherAccount = () => {
  vi.stubEnv('BQ_CLIENTS', 'renaissance,other')
  vi.mocked(getClientBySlug).mockResolvedValue(row('3449727460'))
}

// Noon UTC. resolveDateRange's toISO turns local midnight into a UTC date, which is a day early east of
// UTC (the open toISO follow-up in CLAUDE.md), so these hold on UTC (CI, Vercel) and US zones only.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-17T12:00:00Z'))
  vi.stubEnv('DATA_BACKEND_GOOGLEADS', 'bq')
  vi.stubEnv('BQ_CLIENTS', 'renaissance')
  vi.mocked(freshThrough).mockReset().mockResolvedValue('2026-11-16')
  vi.mocked(getClientBySlug).mockReset().mockResolvedValue(row('4136001852'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.mocked(console.warn).mockRestore()
})

describe('googleAdsWindow', () => {
  test('switched off: the range is untouched and BigQuery is never asked', async () => {
    vi.stubEnv('DATA_BACKEND_GOOGLEADS', '')
    expect(await googleAdsWindow('renaissance', 'this_month')).toEqual({ dateRange: 'this_month', notice: null })
    expect(freshThrough).not.toHaveBeenCalled()
    expect(getClientBySlug).not.toHaveBeenCalled()
  })

  test('a client off the allowlist is untouched', async () => {
    expect(await googleAdsWindow('kind-patches', 'this_month')).toEqual({ dateRange: 'this_month', notice: null })
  })

  test('a range the warehouse holds whole keeps its own string and shows no notice', async () => {
    expect(await googleAdsWindow('renaissance', 'last_30_days')).toEqual({ dateRange: 'last_30_days', notice: null })
  })

  test('a range ending today is served through yesterday, with the delayed notice', async () => {
    expect(await googleAdsWindow('renaissance', 'this_month')).toEqual({
      dateRange: 'custom:2026-11-01,2026-11-16',
      notice: { kind: 'clipped', from: null, through: '2026-11-16', empty: false, late: false },
    })
  })

  test('stale marts (the nightly has not landed) clip further, with the same notice, and say so in the log', async () => {
    vi.mocked(freshThrough).mockResolvedValue('2026-11-13')
    expect(await googleAdsWindow('renaissance', 'last_30_days')).toEqual({
      dateRange: 'custom:2026-10-18,2026-11-13',
      notice: { kind: 'clipped', from: null, through: '2026-11-13', empty: false, late: true },
    })
    const line = JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)
    expect(line).toMatchObject({ event: 'bq_fallback', source: 'googleads', slug: 'renaissance', reason: 'stale', served: 'none' })
  })

  test('a mart one day behind before 10:00 UTC clips quietly: the 08:00 nightly may not have landed', async () => {
    vi.setSystemTime(new Date('2026-11-17T09:30:00Z'))
    vi.mocked(freshThrough).mockResolvedValue('2026-11-15')
    expect((await googleAdsWindow('renaissance', 'last_30_days')).notice).toMatchObject({ through: '2026-11-15' })
    expect(console.warn).not.toHaveBeenCalled()
  })

  test('a mart one day behind from 10:00 UTC is a missed nightly, logged the same morning', async () => {
    vi.mocked(freshThrough).mockResolvedValue('2026-11-15')
    await googleAdsWindow('renaissance', 'last_30_days')
    expect(JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)).toMatchObject({ reason: 'stale', served: 'none' })
  })

  test.each([['custom:2026-1-1,2026-11-16'], ['custom:2026-01-01']])('a malformed range from the URL (%s) is unavailable, never served unclipped', async (r) => {
    expect(await googleAdsWindow('renaissance', r)).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
    expect(JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)).toMatchObject({ reason: 'unsupported', served: 'none' })
  })

  test("Renaissance's range starting before its history is clipped to start on its own floor, Feb 27", async () => {
    expect(await googleAdsWindow('renaissance', 'year_to_date')).toEqual({
      dateRange: 'custom:2026-02-27,2026-11-16',
      notice: { kind: 'clipped', from: '2026-02-27', through: '2026-11-16', empty: false, late: false },
    })
    expect(await googleAdsWindow('renaissance', '2026-02-01,2026-05-31')).toEqual({
      dateRange: 'custom:2026-02-27,2026-05-31',
      notice: { kind: 'clipped', from: '2026-02-27', through: null, empty: false, late: false },
    })
    expect(getClientBySlug).toHaveBeenCalledWith('renaissance')
  })

  test("a Renaissance range starting after Feb 27 but before Apr 1 is not clipped at the start", async () => {
    expect(await googleAdsWindow('renaissance', '2026-03-01,2026-05-31')).toEqual({ dateRange: '2026-03-01,2026-05-31', notice: null })
  })

  test("a Renaissance range entirely before its floor has nothing to fetch", async () => {
    expect(await googleAdsWindow('renaissance', 'last_year')).toEqual({
      dateRange: null,
      notice: { kind: 'clipped', from: '2026-02-27', through: null, empty: true, late: false },
    })
  })

  test('any other account keeps the default floor, Apr 1', async () => {
    otherAccount()
    expect(await googleAdsWindow('other', 'year_to_date')).toEqual({
      dateRange: 'custom:2026-04-01,2026-11-16',
      notice: { kind: 'clipped', from: '2026-04-01', through: '2026-11-16', empty: false, late: false },
    })
    expect(await googleAdsWindow('other', '2026-03-01,2026-05-31')).toEqual({
      dateRange: 'custom:2026-04-01,2026-05-31',
      notice: { kind: 'clipped', from: '2026-04-01', through: null, empty: false, late: false },
    })
    expect(await googleAdsWindow('other', 'last_year')).toEqual({
      dateRange: null,
      notice: { kind: 'clipped', from: '2026-04-01', through: null, empty: true, late: false },
    })
  })

  test("a failure looking up the client's floor is unavailable, logged, and never a live or unclipped range", async () => {
    vi.mocked(getClientBySlug).mockRejectedValue(new Error('Neon connection refused'))
    expect(await googleAdsWindow('renaissance', 'year_to_date')).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
    const line = JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)
    expect(line).toMatchObject({ event: 'bq_fallback', source: 'googleads', slug: 'renaissance', reason: 'error', served: 'none' })
  })

  test('a client row with no Google Ads account is unavailable (unsupported), never unclipped', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue({ paidSearchConfig: null } as never)
    expect(await googleAdsWindow('renaissance', 'year_to_date')).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
    expect(JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)).toMatchObject({ reason: 'unsupported', served: 'none' })
  })

  test('a range entirely after the newest day has nothing to fetch (This Week on a Monday)', async () => {
    vi.setSystemTime(new Date('2026-11-16T12:00:00Z')) // a Monday
    vi.mocked(freshThrough).mockResolvedValue('2026-11-15')
    expect(await googleAdsWindow('renaissance', 'this_week')).toEqual({
      dateRange: null,
      notice: { kind: 'clipped', from: null, through: '2026-11-15', empty: true, late: false },
    })
  })

  test('a BigQuery failure is unavailable, logged, and never a live range', async () => {
    vi.mocked(freshThrough).mockRejectedValue(new Error('403 Access Denied'))
    expect(await googleAdsWindow('renaissance', 'last_30_days')).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
    const line = JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)
    expect(line).toMatchObject({ event: 'bq_fallback', source: 'googleads', slug: 'renaissance', reason: 'error', served: 'none' })
  })

  // freshThrough answers null for an empty mart, an account with no rows, or a malformed day (freshness.test.ts).
  test.each([[null]])('a mart with no readable newest day for the account (%s) is unavailable', async (d) => {
    vi.mocked(freshThrough).mockResolvedValue(d as never)
    expect(await googleAdsWindow('renaissance', 'last_30_days')).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
  })

  test("every mart the Paid Search page reads is checked for the client's own account (#459 findings 1 and 2)", async () => {
    await googleAdsWindow('renaissance', 'last_30_days')
    for (const t of AW_PAGE_TABLES) expect(freshThrough).toHaveBeenCalledWith(t, '4136001852')
    expect(AW_PAGE_TABLES).toHaveLength(6)
  })

  test("one mart behind for the account clips the whole page to that day, and the log names it", async () => {
    vi.mocked(freshThrough).mockImplementation(async (t: string) => (t === 'mart_googleads_keyword_performance' ? '2026-11-12' : '2026-11-16'))
    expect(await googleAdsWindow('renaissance', 'last_30_days')).toEqual({
      dateRange: 'custom:2026-10-18,2026-11-12',
      notice: { kind: 'clipped', from: null, through: '2026-11-12', empty: false, late: true },
    })
    const line = JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)
    expect(line).toMatchObject({ reason: 'stale', detail: expect.stringContaining('mart_googleads_keyword_performance holds account 4136001852') })
  })

  test('the Overview checks only the marts it reads: a keyword mart behind does not clip it', async () => {
    vi.mocked(freshThrough).mockImplementation(async (t: string) => (t === 'mart_googleads_keyword_performance' ? '2026-11-12' : '2026-11-16'))
    expect(await googleAdsWindow('renaissance', 'last_30_days', AW_OVERVIEW_TABLES)).toEqual({ dateRange: 'last_30_days', notice: null })
    expect([...AW_OVERVIEW_TABLES]).toEqual(['mart_googleads_campaign_performance', 'mart_googleads_conversion_action'])
  })

  test('the account is looked up before BigQuery is asked: an account with no rows is never vouched for by the others', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue({ paidSearchConfig: null } as never)
    await googleAdsWindow('renaissance', 'last_30_days')
    expect(freshThrough).not.toHaveBeenCalled()
  })

  test.each([
    ['a range ending today, marts on schedule: not late', '2026-11-17T12:00:00Z', 'this_month', '2026-11-16', false],
    ['a range ending yesterday, before the 08:00 nightly has landed: not late', '2026-11-17T09:30:00Z', 'last_7_days', '2026-11-15', false],
    ['a range ending yesterday, the nightly missed: late', '2026-11-17T10:30:00Z', 'last_7_days', '2026-11-15', true],
  ])('%s (#461 finding 3)', async (_, now, range, through, late) => {
    vi.setSystemTime(new Date(now))
    vi.mocked(freshThrough).mockResolvedValue(through)
    expect((await googleAdsWindow('renaissance', range)).notice).toMatchObject({ kind: 'clipped', through, late })
  })
})
