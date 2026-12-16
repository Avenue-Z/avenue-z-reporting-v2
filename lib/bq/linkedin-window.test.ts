import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('./freshness', () => ({ freshThrough: vi.fn() }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))

import { freshThrough } from './freshness'
import { getClientBySlug } from '@/lib/db/queries'
import { linkedinWindow, presetCut } from './linkedin-window'

const warn = () => JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)

// Noon UTC, as meta-window.test.ts: resolveDateRange is a day early east of UTC (the open toISO follow-up).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  vi.stubEnv('DATA_BACKEND_LINKEDIN', 'bq')
  vi.stubEnv('BQ_CLIENTS', 'renaissance')
  vi.mocked(freshThrough).mockReset().mockResolvedValue('2026-12-09')
  vi.mocked(getClientBySlug).mockReset().mockResolvedValue({ linkedinConfig: { linkedinAdAccountId: '503368877' } } as never)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.mocked(console.warn).mockRestore()
})

describe('linkedinWindow (C10)', () => {
  test('switched off: the range is untouched and neither BigQuery nor the database is asked', async () => {
    vi.stubEnv('DATA_BACKEND_LINKEDIN', '')
    expect(await linkedinWindow('renaissance', 'this_month')).toEqual({ dateRange: 'this_month', notice: null })
    expect(freshThrough).not.toHaveBeenCalled()
    expect(getClientBySlug).not.toHaveBeenCalled()
  })

  test('a client off the allowlist is untouched: the Overview asks for every client', async () => {
    expect(await linkedinWindow('kind-patches', 'this_month')).toEqual({ dateRange: 'this_month', notice: null })
    expect(getClientBySlug).not.toHaveBeenCalled()
  })

  test('a range the warehouse holds whole keeps its own string and shows no notice', async () => {
    expect(await linkedinWindow('renaissance', 'last_30_days')).toEqual({ dateRange: 'last_30_days', notice: null })
    expect(await linkedinWindow('renaissance', 'last_month')).toEqual({ dateRange: 'last_month', notice: null })
  })

  test.each([
    ['this_week', 'custom:2026-12-07,2026-12-09'],
    ['this_month', 'custom:2026-12-01,2026-12-09'],
    ['this_quarter', 'custom:2026-10-01,2026-12-09'],
    ['this_year', 'custom:2026-01-01,2026-12-09'],
  ])('%s ends today: served through yesterday, with the notice (finding 6)', async (r, clipped) => {
    expect(await linkedinWindow('renaissance', r)).toEqual({
      dateRange: clipped,
      notice: { kind: 'clipped', from: null, through: '2026-12-09', empty: false, late: false },
    })
    expect(console.warn).not.toHaveBeenCalled()
  })

  test('both marts the page reads are asked, for the account; the older newest day wins and is logged as stale', async () => {
    vi.mocked(freshThrough).mockImplementation(async (t: string) => (t === 'mart_linkedin_creative_performance' ? '2026-12-05' : '2026-12-09'))
    expect(await linkedinWindow('renaissance', 'this_month')).toEqual({
      dateRange: 'custom:2026-12-01,2026-12-05',
      notice: { kind: 'clipped', from: null, through: '2026-12-05', empty: false, late: true },
    })
    expect(freshThrough).toHaveBeenCalledWith('mart_linkedin_campaign_performance', '503368877')
    expect(freshThrough).toHaveBeenCalledWith('mart_linkedin_creative_performance', '503368877')
    expect(warn()).toMatchObject({ event: 'bq_fallback', source: 'linkedin', slug: 'renaissance', reason: 'stale', served: 'none' })
    expect(warn().detail).toContain('mart_linkedin_creative_performance')
  })

  test('a mart one day behind before 10:00 UTC clips quietly: the 08:00 nightly may not have landed', async () => {
    vi.setSystemTime(new Date('2026-12-10T09:30:00Z'))
    vi.mocked(freshThrough).mockResolvedValue('2026-12-08')
    expect((await linkedinWindow('renaissance', 'last_30_days')).notice).toMatchObject({ through: '2026-12-08', late: false })
    expect(console.warn).not.toHaveBeenCalled()
  })

  test("a range starting before the account's history floor (Aug 29, 2024) is clipped to start on it", async () => {
    expect(await linkedinWindow('renaissance', 'custom:2024-01-01,2024-12-31')).toEqual({
      dateRange: 'custom:2024-08-29,2024-12-31',
      notice: { kind: 'clipped', from: '2024-08-29', through: null, empty: false, late: false },
    })
  })

  test('Last Year is after the floor: shown whole, with no notice', async () => {
    expect(await linkedinWindow('renaissance', 'last_year')).toEqual({ dateRange: 'last_year', notice: null })
  })

  test('a range entirely before the floor has nothing to fetch', async () => {
    expect(await linkedinWindow('renaissance', 'custom:2024-01-01,2024-08-28')).toEqual({
      dateRange: null,
      notice: { kind: 'clipped', from: '2024-08-29', through: null, empty: true, late: false },
    })
  })

  test('a range entirely after the newest day has nothing to fetch (This Week on a Monday)', async () => {
    vi.setSystemTime(new Date('2026-12-07T12:00:00Z')) // a Monday
    vi.mocked(freshThrough).mockResolvedValue('2026-12-06')
    expect(await linkedinWindow('renaissance', 'this_week')).toEqual({
      dateRange: null,
      notice: { kind: 'clipped', from: null, through: '2026-12-06', empty: true, late: false },
    })
  })

  test('an account with no verified history is unavailable, never served as zeros', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue({ linkedinConfig: { linkedinAdAccountId: '504076678' } } as never)
    expect(await linkedinWindow('renaissance', 'last_30_days')).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
    expect(warn()).toMatchObject({ source: 'linkedin', reason: 'unsupported', served: 'none' })
    expect(freshThrough).not.toHaveBeenCalled()
  })

  test('a client that does not run LinkedIn is untouched and logs nothing', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue({ linkedinConfig: null } as never)
    expect(await linkedinWindow('renaissance', 'last_30_days')).toEqual({ dateRange: 'last_30_days', notice: null })
    expect(console.warn).not.toHaveBeenCalled()
  })

  test.each([['custom:2026-1-1,2026-12-09'], ['custom:2026-01-01']])('a malformed range from the URL (%s) is unavailable, never served unclipped', async (r) => {
    expect(await linkedinWindow('renaissance', r)).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
    expect(warn()).toMatchObject({ source: 'linkedin', reason: 'unsupported', served: 'none' })
  })

  test.each([
    ['the freshness lookup fails', () => vi.mocked(freshThrough).mockRejectedValue(new Error('503 backendError'))],
    ['a mart holds nothing for the account', () => vi.mocked(freshThrough).mockResolvedValue(null)],
    ['the client lookup fails', () => vi.mocked(getClientBySlug).mockRejectedValue(new Error('neon down'))],
  ])('%s: unavailable, never an unclipped range', async (_why, arrange) => {
    arrange()
    expect(await linkedinWindow('renaissance', 'last_30_days')).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
    expect(warn()).toMatchObject({ source: 'linkedin', served: 'none' })
  })
})

// C12: LinkedIn's twin of finding 10 (#513), fixed for Meta in #739. Until the 08:00 UTC dbt build lands, the daily
// marts end the day before yesterday, and so do the reach snapshot's rolling rows (the 17:30 and 23:30 UTC snapshot
// pulls of the day before, built at 18:45 and 00:45). Dates are the Dec 9 pull's, read from raw.linkedin_reach_by_range.
describe('a rolling preset keeps its length when its end is cut (C12)', () => {
  const realTz = process.env.TZ
  const at = (iso: string) => {
    process.env.TZ = 'UTC'
    // TZ takes effect only in a forked worker (Vitest's default pool): fail loudly rather than run in the host's zone.
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC')
    vi.setSystemTime(new Date(iso))
  }
  beforeEach(() => at('2026-12-10T02:00:00Z'))
  afterEach(() => {
    if (realTz === undefined) delete process.env.TZ
    else process.env.TZ = realTz
  })
  const DEC_9_PULL = [
    ['last_7_days', '2026-12-02'],
    ['last_14_days', '2026-11-25'],
    ['last_30_days', '2026-11-09'],
    ['last_60_days', '2026-10-10'],
    ['last_90_days', '2026-09-10'],
  ]
  test.each(DEC_9_PULL)('%s at 02:00 UTC is the N days ending on the newest day held: the stored row', async (r, start) => {
    vi.mocked(freshThrough).mockResolvedValue('2026-12-08')
    expect(await linkedinWindow('renaissance', r)).toEqual({
      dateRange: `custom:${start},2026-12-08`,
      notice: { kind: 'clipped', from: null, through: '2026-12-08', empty: false, late: false },
    })
  })

  test('a fixed-start preset moves only its end (This Month)', async () => {
    vi.mocked(freshThrough).mockResolvedValue('2026-12-08')
    expect((await linkedinWindow('renaissance', 'this_month')).dateRange).toBe('custom:2026-12-01,2026-12-08')
  })

  test('late marts: Last 30 Days is the 30 days ending on the newest day held, and says it is delayed', async () => {
    at('2026-12-10T12:00:00Z')
    vi.mocked(freshThrough).mockResolvedValue('2026-12-05')
    expect(await linkedinWindow('renaissance', 'last_30_days')).toEqual({
      dateRange: 'custom:2026-11-06,2026-12-05',
      notice: { kind: 'clipped', from: null, through: '2026-12-05', empty: false, late: true },
    })
  })

  test('the history floor still clamps a shifted start, and says so', async () => {
    vi.mocked(freshThrough).mockResolvedValue('2026-12-08')
    expect(await linkedinWindow('renaissance', 'last_900_days')).toEqual({
      dateRange: 'custom:2024-08-29,2026-12-08',
      notice: { kind: 'clipped', from: '2024-08-29', through: '2026-12-08', empty: false, late: false },
    })
  })

  test('a custom range is never shifted: only its end moves', async () => {
    vi.mocked(freshThrough).mockResolvedValue('2026-12-08')
    expect((await linkedinWindow('renaissance', 'custom:2026-11-20,2026-12-09')).dateRange).toBe('custom:2026-11-20,2026-12-08')
  })

  // Thomas on #741: keep eligible windows at N days, but never shift a selection that holds no day the marts have.
  test.each([
    ['last_1_days', '2026-12-08', 'custom:2026-12-09,2026-12-08'],
    ['last_7_days', '2026-12-02', 'custom:2026-12-03,2026-12-02'],
  ])('%s with the marts through %s is wholly after them: not shifted, nothing to fetch', async (r, through) => {
    vi.mocked(freshThrough).mockResolvedValue(through)
    const w = await linkedinWindow('renaissance', r)
    expect(w.dateRange).toBeNull()
    expect(w.notice).toMatchObject({ kind: 'clipped', empty: true, through })
    expect(presetCut(r, w.notice)).toBe(false)
  })

  // Thomas's case on #739, for LinkedIn: marts stopping Dec 1, Last 7 Days on Dec 18 (Dec 11 to 17). Shifting it
  // would show Nov 25 to Dec 1 as if it were the week asked for.
  test('Last 7 Days on Dec 18 with the marts stopping Dec 1 stays empty, never Nov 25 to Dec 1', async () => {
    at('2026-12-18T12:00:00Z')
    vi.mocked(freshThrough).mockResolvedValue('2026-12-01')
    expect(await linkedinWindow('renaissance', 'last_7_days')).toEqual({
      dateRange: null,
      notice: { kind: 'clipped', from: null, through: '2026-12-01', empty: true, late: true },
    })
  })

  test('a selection overlapping the newest day by one day still keeps its length', async () => {
    vi.mocked(freshThrough).mockResolvedValue('2026-12-03')
    expect((await linkedinWindow('renaissance', 'last_7_days')).dateRange).toBe('custom:2026-11-27,2026-12-03')
  })

  test('a rolling preset the marts hold whole is untouched', async () => {
    vi.mocked(freshThrough).mockResolvedValue('2026-12-09')
    expect(await linkedinWindow('renaissance', 'last_7_days')).toEqual({ dateRange: 'last_7_days', notice: null })
  })
})

describe('presetCut (C12)', () => {
  const cut = (o: Partial<{ from: string | null; through: string | null; empty: boolean; late: boolean }> = {}) =>
    ({ kind: 'clipped' as const, from: null, through: '2026-12-08', empty: false, late: false, ...o })
  test.each([
    ['a preset cut at its end', 'last_30_days', cut(), true],
    ['a calendar preset cut at its end', 'last_month', cut(), true],
    ['a custom range cut at its end', 'custom:2026-11-01,2026-12-09', cut(), false],
    ['a bare YYYY-MM-DD,YYYY-MM-DD range', '2026-11-01,2026-12-09', cut(), false],
    ['a preset cut by the floor', 'last_900_days', cut({ from: '2024-08-29', through: null }), false],
    ['a preset cut at both ends', 'last_900_days', cut({ from: '2024-08-29' }), false],
    ['an empty window', 'this_week', cut({ empty: true }), false],
    ['no notice', 'last_30_days', null, false],
    ['unavailable', 'last_30_days', { kind: 'unavailable' as const }, false],
  ])('%s: %s', (_why, range, notice, want) => {
    expect(presetCut(range, notice)).toBe(want)
  })
})
