// C4: Meta reach on BigQuery through the page window, the KPI fetch, metaQuery and the mart reader.
// Only the network edges are doubles: BigQuery's query call (a fake of the marts) and Supermetrics' smQuery.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
vi.mock('@/lib/bq/client', () => ({ martRef: (t: string) => t, bqRows: vi.fn() }))
vi.mock('@/lib/supermetrics/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/supermetrics/client')>()),
  smQuery: vi.fn(async () => ({ header: [], rows: [] })),
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))

import { bqRows } from '@/lib/bq/client'
import { smQuery } from '@/lib/supermetrics/client'
import { getClientBySlug } from '@/lib/db/queries'
import { metaWindow, presetCut } from '@/lib/bq/meta-window'
import { reachNotice } from '@/lib/bq/reach'
import { DASH } from '@/lib/paid-media/format'
import { getMetaKpis } from './kpis'

const PRESET_ONLY = 'Reach and frequency are shown for the preset date ranges only.'
/** The account rows of the 2026-11-24 pull: rolling presets end the day before the pull. */
const SNAPSHOT = [
  { start: '2026-11-01', end: '2026-11-23', reach: 8000, frequency: 1.5 }, // this_month
  { start: '2026-10-01', end: '2026-10-31', reach: 6000, frequency: 1.2 }, // last_month
]

/** A fake of the marts: `through` is the creative and geo marts' newest day; `reach` fails the reach lookup. */
function marts(o: { through?: string; reach?: Error } = {}) {
  vi.mocked(bqRows).mockImplementation(async (sql: string, p: Record<string, string | string[]>) => {
    if (sql.includes('max(event_date)')) return [{ d: o.through ?? '2026-11-23' }]
    if (sql.includes('max(pulled_on)')) return [{ d: '2026-11-24' }]
    if (sql.includes('reach_by_range')) {
      if (o.reach) throw o.reach
      return SNAPSHOT.filter((r) => r.start === p.start && r.end === p.end).map((r) => ({ ...r, pulled_on: '2026-11-24' }))
    }
    return [{ cost: 100, impressions: 12000, inline_link_clicks: 30 }]
  })
}
const tile = (k: Awaited<ReturnType<typeof getMetaKpis>>, key: string) => k.find((c) => c.key === key)!

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-24T12:00:00Z'))
  vi.stubEnv('DATA_BACKEND_META', 'bq')
  vi.stubEnv('BQ_CLIENTS', 'renaissance')
  vi.stubEnv('SM_KEY', 'k')
  vi.mocked(getClientBySlug).mockResolvedValue({ metaConfig: { metaAdAccountId: 'act_1480350426850960' }, smApiKeyEnvVar: 'SM_KEY' } as never)
  vi.mocked(bqRows).mockReset()
  vi.mocked(smQuery).mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.mocked(console.warn).mockRestore()
})

describe('Meta reach by range (C4)', () => {
  test("near miss: This Month clipped to the creative mart's newest day is the snapshot's this_month, so it is served", async () => {
    marts()
    const { dateRange } = await metaWindow('renaissance', 'this_month')
    expect(dateRange).toBe('custom:2026-11-01,2026-11-23')
    const k = await getMetaKpis('renaissance', dateRange!, null)
    expect(tile(k, 'reach')).toMatchObject({ value: 8000 })
    expect(tile(k, 'frequency')).toMatchObject({ value: 1.5, suffix: 'x' })
    expect(reachNotice(k)).toBeNull()
  })

  test('near miss: a window one day short of the snapshot (the creative mart a day behind) is preset-only', async () => {
    marts({ through: '2026-11-22' })
    const { dateRange } = await metaWindow('renaissance', 'this_month')
    expect(dateRange).toBe('custom:2026-11-01,2026-11-22')
    const k = await getMetaKpis('renaissance', dateRange!, null)
    expect(tile(k, 'reach')).toMatchObject({ value: DASH, tooltip: PRESET_ONLY })
    expect(reachNotice(k)).toBeNull()
  })

  test('a custom range: — with the preset-only tooltip, no arrow, and the sums served', async () => {
    marts()
    const k = await getMetaKpis('renaissance', 'custom:2026-11-03,2026-11-17', 'custom:2026-10-01,2026-10-31')
    for (const key of ['reach', 'frequency']) {
      expect(tile(k, key)).toMatchObject({ value: DASH, tooltip: PRESET_ONLY })
      expect(tile(k, key).delta).toBeUndefined()
    }
    expect(tile(k, 'spend').value).toBe(100)
    expect(reachNotice(k)).toBeNull()
  })

  test('a compare window that is itself a stored preset (This Month vs a custom last month) gives the arrow', async () => {
    marts()
    const k = await getMetaKpis('renaissance', 'custom:2026-11-01,2026-11-23', 'custom:2026-10-01,2026-10-31')
    expect(tile(k, 'reach').delta).toBeCloseTo(((8000 - 6000) / 6000) * 100)
    expect(tile(k, 'frequency').delta).toBeCloseTo(((1.5 - 1.2) / 1.2) * 100)
  })

  test('a compare window that is not a preset: the value is shown, with no arrow', async () => {
    marts()
    const k = await getMetaKpis('renaissance', 'custom:2026-11-01,2026-11-23', 'previous_period')
    expect(tile(k, 'reach')).toMatchObject({ value: 8000 })
    expect(tile(k, 'reach').delta).toBeUndefined()
    expect(tile(k, 'frequency').delta).toBeUndefined()
  })

  test('a reach failure: the sums are still served, — and the notice, and Supermetrics is never called', async () => {
    marts({ reach: new Error('Job timed out') })
    const k = await getMetaKpis('renaissance', 'custom:2026-11-01,2026-11-23', 'previous_period')
    expect(tile(k, 'spend').value).toBe(100)
    expect(tile(k, 'reach')).toMatchObject({ value: DASH, reachState: 'unavailable' })
    expect(reachNotice(k)).toEqual({ kind: 'reach', reason: 'unavailable' })
    expect(smQuery).not.toHaveBeenCalled()
  })
})

// Finding 10 of docs/qa/2026-11-24-reach-by-range-code-review.md (Thomas, #513 and #514): his run, as he ran it.
// 02:00 UTC on Tue Dec 8 with TZ=UTC. The Meta snapshot lands with the 08:00 UTC dbt build, so the mart still
// holds the Dec 7 pull, whose rolling rows end Dec 6, and the creative and geo marts hold through Dec 6.
describe('a rolling preset before the nightly lands (finding 10)', () => {
  const realTz = process.env.TZ
  /** The account rows of the 2026-12-07 pull: its real dates (raw.meta_reach_by_range, read 2026-12-10), made-up figures. */
  const DEC_7_PULL = [
    { key: 'last_7_days', start: '2026-11-30', end: '2026-12-06', reach: 70000, frequency: 1.4 },
    { key: 'last_14_days', start: '2026-11-23', end: '2026-12-06', reach: 120000, frequency: 1.6 },
    { key: 'last_30_days', start: '2026-11-07', end: '2026-12-06', reach: 320000, frequency: 1.5 },
    { key: 'last_60_days', start: '2026-10-08', end: '2026-12-06', reach: 760000, frequency: 1.7 },
    { key: 'last_90_days', start: '2026-09-08', end: '2026-12-06', reach: 960000, frequency: 1.8 },
    { key: 'this_month', start: '2026-12-01', end: '2026-12-06', reach: 80000, frequency: 1.5 },
    { key: 'last_month', start: '2026-11-01', end: '2026-11-30', reach: 350000, frequency: 1.6 },
  ]
  /** Every BigQuery call's dates, so the test can say the sums and reach covered the same days. */
  let asked: { sums: string[]; reach: string[] }
  function dec7Marts(o: { through?: string; pulled?: string; rows?: typeof DEC_7_PULL } = {}) {
    asked = { sums: [], reach: [] }
    vi.mocked(bqRows).mockImplementation(async (sql: string, p: Record<string, string | string[]>) => {
      if (sql.includes('max(event_date)')) return [{ d: o.through ?? '2026-12-06' }]
      if (sql.includes('max(pulled_on)')) return [{ d: o.pulled ?? '2026-12-07' }]
      if (sql.includes('reach_by_range')) {
        asked.reach.push(`${p.start},${p.end}`)
        return (o.rows ?? DEC_7_PULL).filter((r) => r.start === p.start && r.end === p.end).map((r) => ({ ...r, pulled_on: o.pulled ?? '2026-12-07' }))
      }
      asked.sums.push(`${p.start},${p.end}`)
      return [{ cost: 100, impressions: 12000, inline_link_clicks: 30 }]
    })
  }
  const at = (iso: string) => {
    process.env.TZ = 'UTC'
    // TZ takes effect only in a forked worker (Vitest's default pool): fail loudly rather than run in the host's zone.
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC')
    vi.setSystemTime(new Date(iso))
  }
  afterEach(() => { if (realTz === undefined) delete process.env.TZ; else process.env.TZ = realTz })

  test.each(DEC_7_PULL.filter((r) => r.key.startsWith('last_') && r.key.endsWith('_days')))(
    '$key keeps its length, so its reach is the stored row and covers the same days as the sums',
    async ({ key, start, end, reach, frequency }) => {
      at('2026-12-08T02:00:00Z')
      dec7Marts()
      const meta = await metaWindow('renaissance', key)
      expect(meta.dateRange).toBe(`custom:${start},${end}`)
      expect(meta.notice).toEqual({ kind: 'clipped', from: null, through: end, empty: false, late: false })
      const k = await getMetaKpis('renaissance', meta.dateRange!, null, presetCut(key, meta.notice))
      expect(tile(k, 'reach')).toMatchObject({ value: reach })
      expect(tile(k, 'frequency')).toMatchObject({ value: frequency, suffix: 'x' })
      expect(reachNotice(k)).toBeNull()
      expect(asked.sums).toEqual([`${start},${end}`])
      expect(asked.reach).toEqual([`${start},${end}`])
    },
  )

  test('This Month was already served and is unchanged: its start is fixed, only its end moves', async () => {
    at('2026-12-08T02:00:00Z')
    dec7Marts()
    const meta = await metaWindow('renaissance', 'this_month')
    expect(meta.dateRange).toBe('custom:2026-12-01,2026-12-06')
    const k = await getMetaKpis('renaissance', meta.dateRange!, null, presetCut('this_month', meta.notice))
    expect(tile(k, 'reach')).toMatchObject({ value: 80000 })
  })

  test("a preset the clip cut short with no stored row (Last Month on the 1st) says it is waiting on today's snapshot", async () => {
    // 02:00 UTC Dec 1: Last Month is Nov 1 to 30, the marts hold through Nov 29, and the Nov 30 pull's
    // last_month is October. Nothing stored can cover Nov 1 to 29, so the page tells the reader it is a wait.
    at('2026-12-01T02:00:00Z')
    dec7Marts({ through: '2026-11-29', pulled: '2026-11-30', rows: [] })
    const meta = await metaWindow('renaissance', 'last_month')
    expect(meta.dateRange).toBe('custom:2026-11-01,2026-11-29')
    const k = await getMetaKpis('renaissance', meta.dateRange!, null, presetCut('last_month', meta.notice))
    for (const key of ['reach', 'frequency']) expect(tile(k, key)).toMatchObject({ value: DASH, tooltip: "Reach and frequency are waiting on today's snapshot." })
    expect(reachNotice(k)).toEqual({ kind: 'reach', reason: 'delayed' })
    expect(tile(k, 'spend').value).toBe(100)
  })

  test('a custom range clipped the same way keeps the preset-only tooltip and no notice: no snapshot will ever hold it', async () => {
    at('2026-12-08T02:00:00Z')
    dec7Marts()
    const range = 'custom:2026-11-20,2026-12-07'
    const meta = await metaWindow('renaissance', range)
    expect(meta.dateRange).toBe('custom:2026-11-20,2026-12-06')
    const k = await getMetaKpis('renaissance', meta.dateRange!, null, presetCut(range, meta.notice))
    expect(tile(k, 'reach')).toMatchObject({ value: DASH, tooltip: PRESET_ONLY })
    expect(reachNotice(k)).toBeNull()
  })
})
