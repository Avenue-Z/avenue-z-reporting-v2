import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('./freshness', () => ({ freshThrough: vi.fn() }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))

import { freshThrough } from './freshness'
import { getClientBySlug } from '@/lib/db/queries'
import { metaWindow, presetCut } from './meta-window'
import { META_OVERVIEW_TABLES } from './meta'
import { overviewWindow } from '@/lib/paid-media/overview-window'

const warn = () => JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)

// Noon UTC. resolveDateRange's toISO turns local midnight into a UTC date, which is a day early east of
// UTC (the open toISO follow-up in CLAUDE.md), so these hold on UTC (CI, Vercel) and US zones only.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-17T12:00:00Z'))
  vi.stubEnv('DATA_BACKEND_META', 'bq')
  vi.stubEnv('BQ_CLIENTS', 'renaissance')
  vi.mocked(freshThrough).mockReset().mockResolvedValue('2026-11-16')
  vi.mocked(getClientBySlug).mockReset().mockResolvedValue({ metaConfig: { metaAdAccountId: 'act_1480350426850960' } } as never)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.mocked(console.warn).mockRestore()
})

describe('metaWindow', () => {
  test('switched off: the range is untouched and neither BigQuery nor the database is asked', async () => {
    vi.stubEnv('DATA_BACKEND_META', '')
    expect(await metaWindow('renaissance', 'this_month')).toEqual({ dateRange: 'this_month', notice: null })
    expect(freshThrough).not.toHaveBeenCalled()
    expect(getClientBySlug).not.toHaveBeenCalled()
  })

  test('a client off the allowlist is untouched', async () => {
    expect(await metaWindow('kind-patches', 'this_month')).toEqual({ dateRange: 'this_month', notice: null })
    expect(getClientBySlug).not.toHaveBeenCalled()
  })

  test('a range the warehouse holds whole keeps its own string and shows no notice', async () => {
    expect(await metaWindow('renaissance', 'last_30_days')).toEqual({ dateRange: 'last_30_days', notice: null })
    expect(await metaWindow('renaissance', 'last_year')).toEqual({ dateRange: 'last_year', notice: null })
  })

  test('a range ending today is served through yesterday, with the delayed notice', async () => {
    expect(await metaWindow('renaissance', 'this_month')).toEqual({
      dateRange: 'custom:2026-11-01,2026-11-16',
      notice: { kind: 'clipped', from: null, through: '2026-11-16', empty: false, late: false },
    })
  })

  test('stale marts (the nightly has not landed) clip further, with the same notice, and say so in the log', async () => {
    vi.mocked(freshThrough).mockResolvedValue('2026-11-13')
    // A rolling preset keeps its 30 days, ending on the newest day held (finding 10): Oct 15, not Oct 18.
    expect(await metaWindow('renaissance', 'last_30_days')).toEqual({
      dateRange: 'custom:2026-10-15,2026-11-13',
      notice: { kind: 'clipped', from: null, through: '2026-11-13', empty: false, late: true },
    })
    expect(freshThrough).toHaveBeenCalledWith('mart_fbads_creative_performance', '1480350426850960')
    expect(freshThrough).toHaveBeenCalledWith('mart_fbads_geo_performance', '1480350426850960')
    expect(warn()).toMatchObject({ event: 'bq_fallback', source: 'meta', slug: 'renaissance', reason: 'stale', served: 'none' })
  })

  test('a mart one day behind before 10:00 UTC clips quietly: the 08:00 nightly may not have landed', async () => {
    vi.setSystemTime(new Date('2026-11-17T09:30:00Z'))
    vi.mocked(freshThrough).mockResolvedValue('2026-11-15')
    expect((await metaWindow('renaissance', 'last_30_days')).notice).toMatchObject({ through: '2026-11-15' })
    expect(console.warn).not.toHaveBeenCalled()
  })

  test('a mart one day behind from 10:00 UTC is a missed nightly, logged the same morning', async () => {
    vi.mocked(freshThrough).mockResolvedValue('2026-11-15')
    await metaWindow('renaissance', 'last_30_days')
    expect(warn()).toMatchObject({ source: 'meta', reason: 'stale', served: 'none' })
  })

  test.each([['custom:2026-1-1,2026-11-16'], ['custom:2026-01-01']])('a malformed range from the URL (%s) is unavailable, never served unclipped', async (r) => {
    expect(await metaWindow('renaissance', r)).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
    expect(warn()).toMatchObject({ source: 'meta', reason: 'unsupported', served: 'none' })
  })

  test("a range starting before the account's history floor is clipped to start on it", async () => {
    expect(await metaWindow('renaissance', '2023-12-01,2024-01-31')).toEqual({
      dateRange: 'custom:2024-01-01,2024-01-31',
      notice: { kind: 'clipped', from: '2024-01-01', through: null, empty: false, late: false },
    })
  })

  test('a range entirely before the floor has nothing to fetch', async () => {
    expect(await metaWindow('renaissance', '2023-01-01,2023-12-31')).toEqual({
      dateRange: null,
      notice: { kind: 'clipped', from: '2024-01-01', through: null, empty: true, late: false },
    })
  })

  test('a range entirely after the newest day has nothing to fetch (This Week on a Monday)', async () => {
    vi.setSystemTime(new Date('2026-11-16T12:00:00Z')) // a Monday
    vi.mocked(freshThrough).mockResolvedValue('2026-11-15')
    expect(await metaWindow('renaissance', 'this_week')).toEqual({
      dateRange: null,
      notice: { kind: 'clipped', from: null, through: '2026-11-15', empty: true, late: false },
    })
  })

  test('a client that does not run Meta is untouched and logs nothing: the Overview asks for every client', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue({ metaConfig: null } as never)
    expect(await metaWindow('renaissance', 'last_30_days')).toEqual({ dateRange: 'last_30_days', notice: null })
    expect(console.warn).not.toHaveBeenCalled()
    expect(freshThrough).not.toHaveBeenCalled()
  })

  test('the geo mart behind the creative mart clips the whole page to the older day', async () => {
    vi.mocked(freshThrough).mockImplementation(async (t: string) => (t === 'mart_fbads_geo_performance' ? '2026-11-10' : '2026-11-16'))
    expect(await metaWindow('renaissance', 'this_month')).toEqual({
      dateRange: 'custom:2026-11-01,2026-11-10',
      notice: { kind: 'clipped', from: null, through: '2026-11-10', empty: false, late: true },
    })
    expect(warn()).toMatchObject({ source: 'meta', reason: 'stale', detail: expect.stringContaining('mart_fbads_geo_performance') })
  })

  test.each([
    ['an account with no verified history', { metaConfig: { metaAdAccountId: 'act_999' } }],
  ])('%s is unavailable, logged as unsupported, and BigQuery is never asked', async (_, client) => {
    vi.mocked(getClientBySlug).mockResolvedValue(client as never)
    expect(await metaWindow('renaissance', 'last_30_days')).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
    expect(warn()).toMatchObject({ source: 'meta', slug: 'renaissance', reason: 'unsupported', served: 'none' })
    expect(freshThrough).not.toHaveBeenCalled()
  })

  test('a database failure reading the client is unavailable and logged', async () => {
    vi.mocked(getClientBySlug).mockRejectedValue(new Error('neon down'))
    expect(await metaWindow('renaissance', 'last_30_days')).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
    expect(warn()).toMatchObject({ source: 'meta', reason: 'error', served: 'none' })
  })

  test('a BigQuery failure is unavailable, logged, and never a live range', async () => {
    vi.mocked(freshThrough).mockRejectedValue(new Error('403 Access Denied'))
    expect(await metaWindow('renaissance', 'last_30_days')).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
    expect(warn()).toMatchObject({ event: 'bq_fallback', source: 'meta', slug: 'renaissance', reason: 'error', served: 'none' })
  })

  // freshThrough answers null for an empty mart, an account with no rows, or a malformed day (freshness.test.ts).
  test.each([[null]])('a mart with no readable newest day for the account (%s) is unavailable', async (d) => {
    vi.mocked(freshThrough).mockResolvedValue(d as never)
    expect(await metaWindow('renaissance', 'last_30_days')).toEqual({ dateRange: null, notice: { kind: 'unavailable' } })
  })

  test("the Overview reads the creative mart only, so the geo mart behind does not cut Meta's spend there (#466 finding 1)", async () => {
    vi.mocked(freshThrough).mockImplementation(async (t: string) => (t === 'mart_fbads_geo_performance' ? '2026-11-10' : '2026-11-16'))
    expect(await metaWindow('renaissance', 'last_7_days', META_OVERVIEW_TABLES)).toEqual({ dateRange: 'last_7_days', notice: null })
    expect(freshThrough).not.toHaveBeenCalledWith('mart_fbads_geo_performance', expect.anything())
  })

  test('a range ending today, with the marts on schedule, is clipped to yesterday but not late (#461 finding 3)', async () => {
    expect((await metaWindow('renaissance', 'this_month')).notice).toEqual({ kind: 'clipped', from: null, through: '2026-11-16', empty: false, late: false })
  })
  // Finding 10: a rolling preset cut at its end keeps its length, so it is exactly a stored reach row.
  test('a rolling preset cut at its end moves its start back with it and keeps its N days', async () => {
    vi.mocked(freshThrough).mockResolvedValue('2026-11-15')
    expect(await metaWindow('renaissance', 'last_7_days')).toEqual({
      dateRange: 'custom:2026-11-09,2026-11-15',
      notice: { kind: 'clipped', from: null, through: '2026-11-15', empty: false, late: true },
    })
  })

  test('a rolling preset the marts hold whole is untouched: only a moved end moves the start', async () => {
    expect(await metaWindow('renaissance', 'last_90_days')).toEqual({ dateRange: 'last_90_days', notice: null })
  })

  test('a rolling preset moved back past the history floor still starts on the floor, and says so', async () => {
    vi.setSystemTime(new Date('2024-02-10T12:00:00Z'))
    vi.mocked(freshThrough).mockResolvedValue('2024-02-05')
    expect(await metaWindow('renaissance', 'last_60_days')).toEqual({
      dateRange: 'custom:2024-01-01,2024-02-05',
      notice: { kind: 'clipped', from: '2024-01-01', through: '2024-02-05', empty: false, late: true },
    })
  })

  // Thomas, #739: a rolling selection the marts do not reach at all stays empty. Shifting it back would show
  // spend and impressions wholly outside the dates the reader chose.
  test('a rolling preset the marts end before is empty, never moved back onto days outside it', async () => {
    vi.setSystemTime(new Date('2026-12-18T12:00:00Z')) // Last 7 Days is Dec 11 to 17
    vi.mocked(freshThrough).mockResolvedValue('2026-12-01')
    expect(await metaWindow('renaissance', 'last_7_days')).toEqual({
      dateRange: null,
      notice: { kind: 'clipped', from: null, through: '2026-12-01', empty: true, late: true },
    })
  })

  test('on the Overview that empty Meta window is left out, so Paid Search and LinkedIn keep the whole selection', async () => {
    // Moved back to Nov 25..Dec 1 instead, it shared no day with Dec 11..17 and blanked every channel.
    vi.setSystemTime(new Date('2026-12-18T12:00:00Z'))
    vi.mocked(freshThrough).mockResolvedValue('2026-12-01')
    const meta = await metaWindow('renaissance', 'last_7_days', META_OVERVIEW_TABLES)
    expect(overviewWindow('last_7_days', ['last_7_days', meta.dateRange, 'last_7_days'])).toEqual({ dateRange: 'last_7_days', shared: null })
  })

  test('a rolling preset the marts reach only on its first day still keeps its N days', async () => {
    vi.setSystemTime(new Date('2026-12-18T12:00:00Z'))
    vi.mocked(freshThrough).mockResolvedValue('2026-12-11')
    expect((await metaWindow('renaissance', 'last_7_days')).dateRange).toBe('custom:2026-12-05,2026-12-11')
  })

  test('a calendar preset is not rolling: its start stays put when its end moves', async () => {
    vi.mocked(freshThrough).mockResolvedValue('2026-10-29')
    expect((await metaWindow('renaissance', 'last_month')).dateRange).toBe('custom:2026-10-01,2026-10-29')
  })
})

describe('presetCut', () => {
  const cut = { kind: 'clipped', from: null, through: '2026-12-06', empty: false, late: false } as const
  test.each([
    ['a preset cut at its end', 'last_30_days', cut, true],
    ['a calendar preset cut at its end', 'last_month', cut, true],
    ['a custom range cut at its end', 'custom:2026-11-20,2026-12-07', cut, false],
    ['a bare comma range cut at its end', '2026-11-20,2026-12-07', cut, false],
    ['a preset the marts hold whole', 'last_30_days', null, false],
    ['a preset cut at the history floor: no snapshot will ever hold it', 'last_year', { ...cut, from: '2024-01-01' }, false],
    ['a preset with nothing left to show', 'this_week', { ...cut, empty: true }, false],
    ['a preset the warehouse could not read', 'last_30_days', { kind: 'unavailable' }, false],
  ] as const)('%s: %s', (_, range, notice, want) => {
    expect(presetCut(range, notice)).toBe(want)
  })
})
