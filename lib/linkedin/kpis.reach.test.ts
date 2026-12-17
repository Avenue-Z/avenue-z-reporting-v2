// C4: LinkedIn reach on BigQuery, the tile per state, then through the KPI fetch, linkedinQuery and the mart
// reader. Only the network edges are doubles: BigQuery's query call (a fake of the marts) and Supermetrics' smQuery.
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
import { reachNotice } from '@/lib/bq/reach'
import { linkedinWindow, presetCut } from '@/lib/bq/linkedin-window'
import { getLinkedInKpis, transformLinkedInKpis } from './kpis'

const PRESET_ONLY = 'Reach and frequency are shown for the preset date ranges only.'
const NINETY_DAYS = 'LinkedIn only reports Reach for date ranges up to ~90 days.'
const SUMS = { spend: '100', impressions: '6000', clicks: '40' }
type Kpis = ReturnType<typeof transformLinkedInKpis>
const tile = (k: Kpis, key: string) => k.find((c) => c.key === key)!

describe('transformLinkedInKpis reach per state (C4)', () => {
  test('preset-only: — with the preset tooltip on Reach and Frequency, and no page notice', () => {
    const k = transformLinkedInKpis({ ...SUMS, _reach: 'preset-only' }, null)
    for (const key of ['reach', 'frequency']) expect(tile(k, key)).toMatchObject({ value: '—', tooltip: PRESET_ONLY, delta: undefined })
    expect(tile(k, 'reach').reachState).toBeUndefined()
  })
  test.each([
    ['delayed', "Reach and frequency are waiting on today's snapshot."],
    ['unavailable', "Reach and frequency can't be loaded right now."],
  ] as const)('%s: — with its own tooltip, and the Reach tile carries the state', (state, tooltip) => {
    const k = transformLinkedInKpis({ ...SUMS, _reach: state }, null)
    expect(tile(k, 'reach')).toMatchObject({ value: '—', tooltip, reachState: state })
    expect(tile(k, 'frequency')).toMatchObject({ value: '—', tooltip })
    expect(tile(k, 'spend').value).toBe(100)
  })
  test("a NULL reach (served '') keeps live's ~90-days note", () => {
    const k = transformLinkedInKpis({ ...SUMS, approximateUniqueImpressions: '' }, null)
    expect(tile(k, 'reach')).toMatchObject({ value: '—', tooltip: NINETY_DAYS })
    expect(tile(k, 'reach').reachState).toBeUndefined()
  })
})

/** The account rows of the 2026-11-24 pull; this_year holds NULL reach, as LinkedIn returns for year-long ranges. */
const SNAPSHOT = [
  { start: '2026-11-01', end: '2026-11-23', reach: 3000, frequency: 2 }, // this_month
  { start: '2026-10-01', end: '2026-10-31', reach: 2000, frequency: 2.5 }, // last_month
  { start: '2026-01-01', end: '2026-11-23', reach: null, frequency: null }, // this_year (last_year starts before the C10 floor)
]
function marts(o: { reach?: Error } = {}) {
  vi.mocked(bqRows).mockImplementation(async (sql: string, p: Record<string, string | string[]>) => {
    if (sql.includes('max(event_date)')) return [{ d: '2026-11-23' }]
    if (sql.includes('max(pulled_on)')) return [{ d: '2026-11-24' }]
    if (sql.includes('reach_by_range')) {
      if (o.reach) throw o.reach
      return SNAPSHOT.filter((r) => r.start === p.start && r.end === p.end).map((r) => ({ ...r, pulled_on: '2026-11-24' }))
    }
    return [{ spend: 100, impressions: 6000, clicks: 40, landingPageClicks: 10 }]
  })
}

describe('LinkedIn reach by range through getLinkedInKpis (C4)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-24T12:00:00Z'))
    vi.stubEnv('DATA_BACKEND_LINKEDIN', 'bq')
    vi.stubEnv('BQ_CLIENTS', 'renaissance')
    vi.stubEnv('SM_KEY', 'k')
    vi.mocked(getClientBySlug).mockResolvedValue({ linkedinConfig: { linkedinAdAccountId: '503368877' }, smApiKeyEnvVar: 'SM_KEY' } as never)
    vi.mocked(bqRows).mockReset()
    vi.mocked(smQuery).mockClear()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.mocked(console.warn).mockRestore()
  })

  test('a preset window is served from the snapshot; Frequency is impressions over it; never live', async () => {
    marts()
    const k = await getLinkedInKpis('renaissance', 'custom:2026-11-01,2026-11-23', null)
    expect(tile(k, 'reach')).toMatchObject({ value: 3000 })
    expect(tile(k, 'frequency')).toMatchObject({ value: 2, suffix: 'x' })
    expect(reachNotice(k)).toBeNull()
    expect(smQuery).not.toHaveBeenCalled()
  })

  test("a year-long preset whose reach is NULL reads — with the ~90-days note, as live", async () => {
    marts()
    const k = await getLinkedInKpis('renaissance', 'custom:2026-01-01,2026-11-23', null)
    expect(tile(k, 'reach')).toMatchObject({ value: '—', tooltip: NINETY_DAYS })
    expect(reachNotice(k)).toBeNull()
  })

  test('a custom range: — with the preset-only tooltip, no arrow, and the sums served', async () => {
    marts()
    const k = await getLinkedInKpis('renaissance', 'custom:2026-11-03,2026-11-17', 'custom:2026-10-01,2026-10-31')
    for (const key of ['reach', 'frequency']) expect(tile(k, key)).toMatchObject({ value: '—', tooltip: PRESET_ONLY, delta: undefined })
    expect(tile(k, 'spend').value).toBe(100)
    expect(smQuery).not.toHaveBeenCalled()
  })

  test('a compare window that is itself a stored preset gives the arrow; one that is not gives the value alone', async () => {
    marts()
    const vsPreset = await getLinkedInKpis('renaissance', 'custom:2026-11-01,2026-11-23', 'custom:2026-10-01,2026-10-31')
    expect(tile(vsPreset, 'reach').delta).toBeCloseTo(50)
    expect(tile(vsPreset, 'frequency').delta).toBeCloseTo(((6000 / 3000 - 6000 / 2000) / (6000 / 2000)) * 100)
    const vsCustom = await getLinkedInKpis('renaissance', 'custom:2026-11-01,2026-11-23', 'custom:2026-10-02,2026-10-24')
    expect(tile(vsCustom, 'reach')).toMatchObject({ value: 3000, delta: undefined })
    expect(tile(vsCustom, 'frequency').delta).toBeUndefined()
  })

  test('a reach failure: the sums are still served from BigQuery, — and the notice, and Supermetrics is never called', async () => {
    marts({ reach: new Error('Not found: Table mart_linkedin_reach_by_range') })
    const k = await getLinkedInKpis('renaissance', 'custom:2026-11-01,2026-11-23', 'custom:2026-10-01,2026-10-31')
    expect(tile(k, 'spend').value).toBe(100)
    expect(tile(k, 'reach')).toMatchObject({ value: '—', reachState: 'unavailable' })
    expect(reachNotice(k)).toEqual({ kind: 'reach', reason: 'unavailable' })
    expect(smQuery).not.toHaveBeenCalled()
  })
})

// C12: LinkedIn's twin of finding 10 (#513; Meta's fix is #739). At 02:00 UTC on Thu Dec 10 with TZ=UTC: the daily
// marts end Dec 8 (the 08:00 build has not run), and the reach mart holds the Dec 9 snapshot pulls, whose rolling
// rows end Dec 8. Dates are the Dec 9 pull's (raw.linkedin_reach_by_range); reach values are invented.
describe('a LinkedIn rolling preset before the 08:00 UTC build (C12)', () => {
  const realTz = process.env.TZ
  const DEC_9_PULL = [
    { key: 'last_7_days', start: '2026-12-02', end: '2026-12-08', reach: 7000, frequency: 1.4 },
    { key: 'last_14_days', start: '2026-11-25', end: '2026-12-08', reach: 12000, frequency: 1.6 },
    { key: 'last_30_days', start: '2026-11-09', end: '2026-12-08', reach: 30000, frequency: 2 },
    { key: 'last_60_days', start: '2026-10-10', end: '2026-12-08', reach: 50000, frequency: 2.4 },
    { key: 'last_90_days', start: '2026-09-10', end: '2026-12-08', reach: 60000, frequency: 3 },
    { key: 'this_month', start: '2026-12-01', end: '2026-12-08', reach: 6000, frequency: 2 },
  ]
  let asked: { sums: string[]; reach: string[] }
  function dec9Marts(o: { through?: string; pulled?: string; rows?: typeof DEC_9_PULL } = {}) {
    asked = { sums: [], reach: [] }
    vi.mocked(bqRows).mockImplementation(async (sql: string, p: Record<string, string | string[]>) => {
      if (sql.includes('max(event_date)')) return [{ d: o.through ?? '2026-12-08' }]
      if (sql.includes('max(pulled_on)')) return [{ d: o.pulled ?? '2026-12-09' }]
      if (sql.includes('reach_by_range')) {
        asked.reach.push(`${p.start},${p.end}`)
        return (o.rows ?? DEC_9_PULL).filter((r) => r.start === p.start && r.end === p.end).map((r) => ({ ...r, pulled_on: o.pulled ?? '2026-12-09' }))
      }
      asked.sums.push(`${p.start},${p.end}`)
      return [{ spend: 100, impressions: 12000, clicks: 40, landingPageClicks: 10 }]
    })
  }
  const at = (iso: string) => {
    process.env.TZ = 'UTC'
    // TZ takes effect only in a forked worker (Vitest's default pool): fail loudly rather than run in the host's zone.
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC')
    vi.setSystemTime(new Date(iso))
  }
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.stubEnv('DATA_BACKEND_LINKEDIN', 'bq')
    vi.stubEnv('BQ_CLIENTS', 'renaissance')
    vi.stubEnv('SM_KEY', 'k')
    vi.mocked(getClientBySlug).mockResolvedValue({ linkedinConfig: { linkedinAdAccountId: '503368877' }, smApiKeyEnvVar: 'SM_KEY' } as never)
    vi.mocked(bqRows).mockReset()
    vi.mocked(smQuery).mockClear()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    if (realTz === undefined) delete process.env.TZ
    else process.env.TZ = realTz
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.mocked(console.warn).mockRestore()
  })

  test.each(DEC_9_PULL.filter((r) => r.key.endsWith('_days')))(
    '$key keeps its length, so its reach is the stored row and covers the same days as the sums',
    async ({ key, start, end, reach, frequency }) => {
      at('2026-12-10T02:00:00Z')
      dec9Marts()
      const li = await linkedinWindow('renaissance', key)
      expect(li.dateRange).toBe(`custom:${start},${end}`)
      const k = await getLinkedInKpis('renaissance', li.dateRange!, null, presetCut(key, li.notice))
      expect(tile(k, 'reach')).toMatchObject({ value: reach })
      expect(tile(k, 'frequency')).toMatchObject({ value: +(12000 / reach).toFixed(1), suffix: 'x' })
      expect(reachNotice(k)).toBeNull()
      expect(new Set(asked.sums)).toEqual(new Set([`${start},${end}`]))
      expect(asked.reach).toEqual([`${start},${end}`])
      expect(smQuery).not.toHaveBeenCalled()
      void frequency
    },
  )

  test('This Month was already served and is unchanged: its start is fixed, only its end moves', async () => {
    at('2026-12-10T02:00:00Z')
    dec9Marts()
    const li = await linkedinWindow('renaissance', 'this_month')
    expect(li.dateRange).toBe('custom:2026-12-01,2026-12-08')
    const k = await getLinkedInKpis('renaissance', li.dateRange!, null, presetCut('this_month', li.notice))
    expect(tile(k, 'reach')).toMatchObject({ value: 6000 })
  })

  test("a preset cut short with no stored row (Last Month on the 1st) says it is waiting on today's snapshot", async () => {
    // 02:00 UTC Dec 1: Last Month is Nov 1 to 30, the marts hold through Nov 29, and the Nov 30 pulls' last_month
    // is October. Nothing stored covers Nov 1 to 29 until the 08:00 build, so it is a wait, not a custom range.
    at('2026-12-01T02:00:00Z')
    dec9Marts({ through: '2026-11-29', pulled: '2026-11-30', rows: [] })
    const li = await linkedinWindow('renaissance', 'last_month')
    expect(li.dateRange).toBe('custom:2026-11-01,2026-11-29')
    const k = await getLinkedInKpis('renaissance', li.dateRange!, null, presetCut('last_month', li.notice))
    for (const key of ['reach', 'frequency']) expect(tile(k, key)).toMatchObject({ value: '—', tooltip: "Reach and frequency are waiting on today's snapshot." })
    expect(reachNotice(k)).toEqual({ kind: 'reach', reason: 'delayed' })
    expect(tile(k, 'spend').value).toBe(100)
  })

  test('a custom range clipped the same way keeps the preset-only tooltip and no notice: no snapshot will ever hold it', async () => {
    at('2026-12-10T02:00:00Z')
    dec9Marts()
    const range = 'custom:2026-11-20,2026-12-09'
    const li = await linkedinWindow('renaissance', range)
    expect(li.dateRange).toBe('custom:2026-11-20,2026-12-08')
    const k = await getLinkedInKpis('renaissance', li.dateRange!, null, presetCut(range, li.notice))
    expect(tile(k, 'reach')).toMatchObject({ value: '—', tooltip: PRESET_ONLY })
    expect(reachNotice(k)).toBeNull()
  })
})
