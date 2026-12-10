import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
vi.mock('./client', () => ({ martRef: (t: string) => t, bqRows: vi.fn() }))

import { bqRows } from './client'
import { BqUnavailable } from './errors'
import { readLinkedInMarts } from './linkedin'

// LinkedIn geography from the region-by-range mart: the reach rule (C4), one snapshot per preset, exact dates only.
const GEO = ['memberRegion', 'spend', 'impressions', 'clicks', 'oneClickLeads']
const PULLED = 'max(pulled_on)'
const lookups = () => vi.mocked(bqRows).mock.calls.map((c) => c[0] as string).filter((s) => !s.includes(PULLED))
const warn = () => JSON.parse(vi.mocked(console.warn).mock.calls[0][0] as string)
const region = (name: string, spend: number, pulled = '2026-11-24') =>
  ({ memberRegion: name, spend, impressions: 10, clicks: 2, oneClickLeads: 1, placeholder: false, pulled_on: pulled })

/** `pulled` answers the region mart's newest pull; `rows` answers the region lookup, as its ORDER BY would. */
function mart(o: { pulled?: unknown; rows?: Record<string, unknown>[] | Error }) {
  vi.mocked(bqRows).mockImplementation(async (sql: string) => {
    if (sql.includes(PULLED)) return [{ d: 'pulled' in o ? o.pulled : '2026-11-24' }]
    if (o.rows instanceof Error) throw o.rows
    return o.rows ?? []
  })
}
const read = (start = '2026-10-25', end = '2026-11-23') => readLinkedInMarts('503368877', GEO, start, end, 500)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-24T12:00:00Z'))
  vi.mocked(bqRows).mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.mocked(console.warn).mockRestore()
})

describe('LinkedIn geography on BigQuery', () => {
  test('a preset window: its regions keyed as Supermetrics keys them, in the lookup order, NULL metrics as empty', async () => {
    mart({ rows: [region('Texas', 800.1235), { ...region('Ohio', 3), impressions: null }] })
    expect(await read()).toEqual([
      { memberRegion: 'Texas', spend: '800.1235', impressions: '10', clicks: '2', oneClickLeads: '1' },
      { memberRegion: 'Ohio', spend: '3', impressions: '', clicks: '2', oneClickLeads: '1' },
    ])
    expect(vi.mocked(bqRows).mock.calls.at(-1)![1]).toEqual({ account: '503368877', start: '2026-10-25', end: '2026-11-23' })
    expect(console.warn).not.toHaveBeenCalled()
  })
  test('the lookup: exact dates, one range_key (the freshest, then the first by name), spend at 4 dp, ties by region, never summed', async () => {
    mart({ rows: [] })
    await read('2026-01-01', '2026-11-23')
    const sql = lookups()[0]
    expect(sql).toContain('from mart_linkedin_region_by_range\n')
    expect(sql).toContain('cast(ACCOUNT_ID as string) = @account and start_date = date(@start) and end_date = date(@end)')
    expect(sql).toContain('round(cost, 4) as spend')
    expect(sql).toContain('qualify range_key = first_value(range_key) over (order by pulled_on desc, range_key)')
    expect(sql).toMatch(/order by spend desc, memberRegion$/)
    expect(sql).not.toMatch(/sum\(/)
    expect(vi.mocked(bqRows).mock.calls.map((c) => c[0])).toContain('select cast(max(pulled_on) as string) as d from mart_linkedin_region_by_range')
  })
  test('a preset LinkedIn returned no region for: only its placeholder row, so no regions, not a custom range', async () => {
    mart({ rows: [{ memberRegion: null, spend: null, impressions: null, clicks: null, oneClickLeads: null, placeholder: true, pulled_on: '2026-11-24' }] })
    expect(await read()).toEqual([])
    expect(console.warn).not.toHaveBeenCalled()
  })
  test('no row for the window (a custom range) is preset-only, logged nowhere', async () => {
    mart({ rows: [] })
    expect(await read('2026-11-03', '2026-11-17')).toEqual([{ _reach: 'preset-only' }])
    expect(console.warn).not.toHaveBeenCalled()
  })
  test('a stale mart is delayed, logged, and the regions are never looked up', async () => {
    mart({ pulled: '2026-11-22', rows: [region('Texas', 1)] })
    expect(await read()).toEqual([{ _reach: 'delayed' }])
    expect(lookups()).toHaveLength(0)
    expect(warn()).toMatchObject({ event: 'bq_fallback', source: 'linkedin', slug: '503368877', reason: 'stale', served: 'none' })
  })
  test('an empty mart (no pull date) is delayed', async () => {
    mart({ pulled: null })
    expect(await read()).toEqual([{ _reach: 'delayed' }])
  })
  test("matched rows from an older pull (that preset's latest pull failed) are delayed, the placeholder too", async () => {
    mart({ rows: [region('Texas', 1, '2026-11-20')] })
    expect(await read()).toEqual([{ _reach: 'delayed' }])
    mart({ rows: [{ memberRegion: null, placeholder: true, pulled_on: '2026-11-20' }] })
    expect(await read()).toEqual([{ _reach: 'delayed' }])
  })
  test('a BigQuery error is unavailable and logged, never thrown (so never served live)', async () => {
    mart({ rows: new Error('Not found: Table marts.mart_linkedin_region_by_range') })
    expect(await read()).toEqual([{ _reach: 'unavailable' }])
    expect(warn()).toMatchObject({ source: 'linkedin', reason: 'error', served: 'none' })
  })
  test('a field the region mart does not hold is unsupported, before any BigQuery call', async () => {
    await expect(readLinkedInMarts('503368877', ['memberRegion', 'ctr'], '2026-10-25', '2026-11-23')).rejects.toBeInstanceOf(BqUnavailable)
    expect(bqRows).not.toHaveBeenCalled()
  })
})
