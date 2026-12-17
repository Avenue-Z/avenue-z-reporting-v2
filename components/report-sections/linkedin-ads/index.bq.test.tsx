// C4 outer test: the LinkedIn page on BigQuery, through the KPI fetch, linkedinQuery and the mart reader. Only the
// network edges are doubles (BigQuery's query call, Supermetrics' smQuery); the creative and geo parts are stubbed.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
vi.mock('@/lib/bq/client', () => ({ martRef: (t: string) => t, bqRows: vi.fn() }))
vi.mock('@/lib/supermetrics/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/supermetrics/client')>()),
  smQuery: vi.fn(async () => ({ header: [], rows: [] })),
  parseSmRows: vi.fn(() => []),
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/linkedin/creative', () => ({ getCreativeTree: vi.fn(async () => []) }))
vi.mock('@/lib/linkedin/geo', () => ({ getLinkedInGeoRows: vi.fn(async () => []) }))
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({ SharedPartsHeader: () => null }))
const shown = vi.hoisted(() => ({ kpis: [] as Array<Array<{ key: string; value: unknown; tooltip?: string }>> }))
vi.mock('@/components/report-sections/paid-search/kpi-grid', () => ({
  KpiGrid: ({ kpis }: { kpis: Array<{ key: string; value: unknown; tooltip?: string }> }) => {
    shown.kpis.push(kpis)
    return <div data-testid="part" />
  },
}))
vi.mock('./creative-table', () => ({ LinkedInCreativeTable: () => <div data-testid="part" /> }))
vi.mock('./geo-section', () => ({ LinkedInGeoSection: () => <div data-testid="part" /> }))

import { bqRows } from '@/lib/bq/client'
import { smQuery } from '@/lib/supermetrics/client'
import { getClientBySlug } from '@/lib/db/queries'
import { getCreativeTree } from '@/lib/linkedin/creative'
import { getLinkedInGeoRows } from '@/lib/linkedin/geo'
import { LinkedInAdsReport } from './index'

/**
 * BigQuery double: the marts hold `through` (yesterday by default, or the freshness probe throws), the reach
 * snapshot pulled `pulled`, the reach lookup `reach`, one sums row (or `read` throws).
 */
function marts(o: { through?: string | Error; read?: Error; pulled?: string | Error; reach?: Record<string, unknown>[]; reachFor?: string } = {}) {
  vi.mocked(bqRows).mockImplementation(async (sql: string, p?: Record<string, string | string[]>) => {
    if (sql.includes('max(event_date)')) { if (o.through instanceof Error) throw o.through; return [{ d: o.through ?? '2026-11-23' }] }
    if (sql.includes('max(pulled_on)')) { if (o.pulled instanceof Error) throw o.pulled; return [{ d: o.pulled ?? '2026-11-24' }] }
    if (sql.includes('reach_by_range')) return o.reachFor && `${p?.start},${p?.end}` !== o.reachFor ? [] : o.reach ?? []
    if (o.read) throw o.read
    return [{ spend: 100, impressions: 6000 }]
  })
}
const reads = () => vi.mocked(bqRows).mock.calls.filter(([sql]) => !sql.includes('max(event_date)') && !sql.includes('max(pulled_on)'))
const UNAVAILABLE = "Data delayed — LinkedIn data can't be loaded right now. Try again shortly."
const page = async (dateRange: string) => render(await LinkedInAdsReport({ clientSlug: 'renaissance', dateRange }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-24T12:00:00Z'))
  vi.stubEnv('DATA_BACKEND_LINKEDIN', 'bq')
  vi.stubEnv('BQ_CLIENTS', 'renaissance')
  vi.stubEnv('SM_KEY', 'k')
  vi.mocked(getClientBySlug).mockResolvedValue({ linkedinConfig: { linkedinAdAccountId: '503368877' }, smApiKeyEnvVar: 'SM_KEY' } as never)
  vi.mocked(bqRows).mockReset()
  vi.mocked(smQuery).mockClear()
  vi.mocked(getCreativeTree).mockClear()
  vi.mocked(getLinkedInGeoRows).mockClear()
  shown.kpis.length = 0
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.mocked(console.warn).mockRestore()
})

describe('LinkedIn reach on BigQuery (C4): delayed or failed reach → notice, never live', () => {
  test('a stale reach snapshot: the parts render and the page says reach is delayed', async () => {
    marts({ pulled: '2026-11-21' })
    const { getByRole, getAllByTestId } = await page('last_30_days')
    expect(getByRole('note').textContent).toBe("Data delayed — LinkedIn reach and frequency are waiting on today's snapshot, so they show — for now.")
    expect(getAllByTestId('part')).toHaveLength(3)
    expect(smQuery).not.toHaveBeenCalled()
  })

  test('the reach mart not there yet (edge 13): the parts render and the page says reach cannot be loaded', async () => {
    marts({ pulled: new Error('Not found: Table avenue-z-data-warehouse-prod:marts.mart_linkedin_reach_by_range') })
    const { getByRole, getAllByTestId } = await page('last_30_days')
    expect(getByRole('note').textContent).toBe("Data delayed — LinkedIn reach and frequency can't be loaded right now. Try again shortly.")
    expect(getAllByTestId('part')).toHaveLength(3)
    expect(smQuery).not.toHaveBeenCalled()
  })

  test('a custom range is preset-only: no notice', async () => {
    marts()
    const { queryByRole, getAllByTestId } = await page('custom:2026-11-03,2026-11-10')
    expect(queryByRole('note')).toBeNull()
    expect(getAllByTestId('part')).toHaveLength(3)
    expect(smQuery).not.toHaveBeenCalled()
  })
})

describe('LinkedIn on BigQuery (C10, finding 6): the page shows what the marts hold, never live', () => {
  test('This Month ends today: every part is fetched through yesterday, with the notice, and reach is served', async () => {
    marts({ reach: [{ reach: 2100, frequency: 2.9, pulled_on: '2026-11-24' }] })
    const { getByRole, getAllByTestId } = await page('this_month')
    expect(getByRole('note').textContent).toBe('Showing data through Nov 23, 2026, the latest day available.')
    expect(getAllByTestId('part')).toHaveLength(3)
    expect(getCreativeTree).toHaveBeenCalledWith('renaissance', 'custom:2026-11-01,2026-11-23')
    expect(getLinkedInGeoRows).toHaveBeenCalledWith('renaissance', 'custom:2026-11-01,2026-11-23')
    expect(reads().every(([, p]) => p.end <= '2026-11-23')).toBe(true)
    // The connector's this_month snapshot ends yesterday too, so the clipped window finds it.
    expect(reads().some(([sql, p]) => sql.includes('reach_by_range') && p.start === '2026-11-01' && p.end === '2026-11-23')).toBe(true)
    expect(smQuery).not.toHaveBeenCalled()
  })

  test('stale marts clip further, keep the preset length, and say the data is delayed', async () => {
    marts({ through: '2026-11-20' })
    const { getAllByRole } = await page('last_30_days')
    expect(getAllByRole('note')[0].textContent).toBe('Data delayed — showing through Nov 20, 2026.')
    // C12: Last 30 Days keeps its 30 days, ending on the newest day held.
    expect(getCreativeTree).toHaveBeenCalledWith('renaissance', 'custom:2026-10-22,2026-11-20')
    expect(smQuery).not.toHaveBeenCalled()
  })

  test('a range starting before the history floor: shown from Aug 29, 2024, and the page says so', async () => {
    marts()
    const { getAllByRole } = await page('custom:2024-01-01,2024-12-31')
    expect(getAllByRole('note')[0].textContent).toBe('LinkedIn history starts Aug 29, 2024, so this range is shown from then.')
    expect(getCreativeTree).toHaveBeenCalledWith('renaissance', 'custom:2024-08-29,2024-12-31')
    expect(smQuery).not.toHaveBeenCalled()
  })

  test('BigQuery down: the notice, no parts, never live', async () => {
    marts({ through: new Error('503 backendError') })
    const { getByRole, queryAllByTestId } = await page('last_30_days')
    expect(getByRole('note').textContent).toBe(UNAVAILABLE)
    expect(queryAllByTestId('part')).toHaveLength(0)
    expect(getCreativeTree).not.toHaveBeenCalled()
    expect(smQuery).not.toHaveBeenCalled()
  })

  test('the sums read fails after the window: an error card plus the notice, never live', async () => {
    marts({ read: new Error('Job timed out') })
    const { getAllByRole, getAllByText } = await page('this_month')
    expect(getAllByRole('note').map((n) => n.textContent)).toEqual(['Showing data through Nov 23, 2026, the latest day available.', UNAVAILABLE])
    expect(getAllByText("Couldn't load this section.")).toHaveLength(1)
    expect(smQuery).not.toHaveBeenCalled()
  })

  test('nothing of the range in the warehouse yet (This Week on a Monday): the notice and no parts', async () => {
    vi.setSystemTime(new Date('2026-11-23T12:00:00Z')) // a Monday
    marts({ through: '2026-11-22' })
    const { getByRole, queryAllByTestId } = await page('this_week')
    expect(getByRole('note').textContent).toBe('Showing data through Nov 22, 2026, the latest day available, so this range has no data yet.')
    expect(queryAllByTestId('part')).toHaveLength(0)
    expect(smQuery).not.toHaveBeenCalled()
  })

  test('switched off, the page is unchanged: live Supermetrics over the page range, no notice, no BigQuery', async () => {
    vi.stubEnv('DATA_BACKEND_LINKEDIN', '')
    const { queryByRole, getAllByTestId } = await page('this_month')
    expect(queryByRole('note')).toBeNull()
    expect(getAllByTestId('part')).toHaveLength(3)
    expect(getCreativeTree).toHaveBeenCalledWith('renaissance', 'this_month')
    expect(smQuery).toHaveBeenCalled()
    expect(bqRows).not.toHaveBeenCalled()
  })
})

// C12: until the 08:00 UTC build, the marts and the reach snapshot's rolling rows both end the day before yesterday.
describe('LinkedIn rolling presets on BigQuery before the 08:00 UTC build (C12)', () => {
  const realTz = process.env.TZ
  const at = (iso: string) => {
    process.env.TZ = 'UTC'
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC')
    vi.setSystemTime(new Date(iso))
  }
  afterEach(() => {
    if (realTz === undefined) delete process.env.TZ
    else process.env.TZ = realTz
  })

  // Thomas's repro on #741: both marts through Dec 8 at 02:00 UTC, a stored Nov 9 to Dec 8 row with reach 2,100.
  test('Last 30 Days at 02:00 UTC: every part asks for the stored 30 days, and the Reach tile shows the stored row', async () => {
    at('2026-12-10T02:00:00Z')
    marts({ through: '2026-12-08', pulled: '2026-12-09', reachFor: '2026-11-09,2026-12-08', reach: [{ reach: 2100, frequency: 2.9, pulled_on: '2026-12-09' }] })
    const { getAllByRole, getAllByTestId } = await page('last_30_days')
    const notes = getAllByRole('note').map((n) => n.textContent)
    expect(notes).toEqual(['Showing data through Dec 8, 2026, the latest day available.'])
    expect(getAllByTestId('part')).toHaveLength(3)
    expect(getCreativeTree).toHaveBeenCalledWith('renaissance', 'custom:2026-11-09,2026-12-08')
    expect(reads().some(([sql, p]) => sql.includes('reach_by_range') && p.start === '2026-11-09' && p.end === '2026-12-08')).toBe(true)
    const reach = shown.kpis[0].find((k) => k.key === 'reach')
    expect(reach?.value).toBe(2100)
    expect(reach?.tooltip).toBeUndefined()
    expect(smQuery).not.toHaveBeenCalled()
  })

  test("Last Month at 02:00 UTC on the 1st, no stored row yet: the page says reach is waiting, not preset-only", async () => {
    at('2026-12-01T02:00:00Z')
    marts({ through: '2026-11-29', pulled: '2026-11-30' })
    const { getAllByRole } = await page('last_month')
    const notes = getAllByRole('note').map((n) => n.textContent)
    expect(notes[0]).toBe('Showing data through Nov 29, 2026, the latest day available.')
    expect(notes.slice(1)).toEqual(["Data delayed — LinkedIn reach and frequency are waiting on today's snapshot, so they show — for now."])
    expect(shown.kpis[0].find((k) => k.key === 'reach')).toMatchObject({ value: '—', tooltip: "Reach and frequency are waiting on today's snapshot." })
    expect(getCreativeTree).toHaveBeenCalledWith('renaissance', 'custom:2026-11-01,2026-11-29')
  })

  test('a custom range cut the same way keeps preset-only: one note, no reach note', async () => {
    at('2026-12-10T02:00:00Z')
    marts({ through: '2026-12-08', pulled: '2026-12-09' })
    const { getAllByRole } = await page('custom:2026-11-20,2026-12-09')
    expect(getAllByRole('note')).toHaveLength(1)
  })

  test('a selection wholly after the newest day held is not shifted: nothing to fetch, and the notice says so', async () => {
    at('2026-12-10T02:00:00Z')
    marts({ through: '2026-12-08', pulled: '2026-12-09' })
    const { getByRole, queryAllByTestId } = await page('last_1_days')
    expect(getByRole('note').textContent).toMatch(/Dec 8, 2026/)
    expect(queryAllByTestId('part')).toHaveLength(0)
    expect(getCreativeTree).not.toHaveBeenCalled()
  })
})
