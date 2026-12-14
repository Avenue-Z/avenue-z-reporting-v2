import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

// Thomas's run on #461, as a test: the real Overview, rollup and shared window; faked are the two warehouse
// windows, the client row, the three channels' KPI fetchers (at $100 a day of the range they are given) and
// the trend.
vi.mock('@/lib/bq/googleads-window', () => ({ googleAdsWindow: vi.fn() }))
vi.mock('@/lib/bq/meta-window', () => ({ metaWindow: vi.fn() }))
vi.mock('@/lib/bq/linkedin-window', () => ({ linkedinWindow: vi.fn() }))
vi.mock('@/lib/bq/backend', () => ({ bqEnabled: vi.fn(() => true) }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ paidSearchConfig: {}, metaConfig: {}, linkedinConfig: {} })),
}))
vi.mock('@/lib/paid-search/kpis', () => ({ getPaidSearchKpis: vi.fn() }))
vi.mock('@/lib/meta/kpis', () => ({ getMetaKpis: vi.fn() }))
vi.mock('@/lib/linkedin/kpis', () => ({ getLinkedInKpis: vi.fn() }))
vi.mock('@/lib/paid-media/trend', () => ({ getPaidMediaTrend: vi.fn(async () => ({ channels: [], points: [] })) }))
vi.mock('./trend', () => ({ PaidMediaTrendChart: () => <div data-testid="trend" /> }))

import { PaidMediaOverviewReport } from './index'
import { googleAdsWindow } from '@/lib/bq/googleads-window'
import { metaWindow } from '@/lib/bq/meta-window'
import { linkedinWindow } from '@/lib/bq/linkedin-window'
import { getPaidSearchKpis } from '@/lib/paid-search/kpis'
import { getMetaKpis } from '@/lib/meta/kpis'
import { getLinkedInKpis } from '@/lib/linkedin/kpis'
import { getPaidMediaTrend } from '@/lib/paid-media/trend'
import { resolveDateRange } from '@/lib/date-range'

const days = (range: string) => {
  const { startDate, endDate } = resolveDateRange(range)
  return Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000) + 1
}
const kpis = (spendKey: string, clicksKey: string, leads: boolean) => async (_slug: string, range: string) => [
  { key: spendKey, value: 100 * days(range), compareValue: 100 * days(range) },
  { key: clicksKey, value: 10 * days(range), compareValue: 10 * days(range) },
  ...(leads ? [{ key: 'leads', value: 0 }] : []),
]

const PS_OVERVIEW = ['mart_googleads_campaign_performance', 'mart_googleads_conversion_action']

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getPaidSearchKpis).mockImplementation(kpis('cost', 'clicks', true) as never)
  vi.mocked(getMetaKpis).mockImplementation(kpis('spend', 'linkClicks', false) as never)
  vi.mocked(getLinkedInKpis).mockImplementation(kpis('spend', 'clicks', true) as never)
  vi.mocked(linkedinWindow).mockImplementation(async (_s: string, r: string) => ({ dateRange: r, notice: null }))
})

describe('PaidMediaOverviewReport blends one window (#461 finding 1, #466 finding 2)', () => {
  test("Last 7 days with Meta 4 days behind: every channel, the blend and the trend are the 3 days Meta holds", async () => {
    const page = 'custom:2026-11-10,2026-11-16'
    vi.mocked(googleAdsWindow).mockResolvedValue({ dateRange: page, notice: null })
    vi.mocked(metaWindow).mockResolvedValue({
      dateRange: 'custom:2026-11-10,2026-11-12',
      notice: { kind: 'clipped', from: null, through: '2026-11-12', empty: false, late: true },
    })
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: page }))

    const shared = 'custom:2026-11-10,2026-11-12'
    expect(getPaidSearchKpis).toHaveBeenCalledWith('renaissance', shared, 'previous_period')
    expect(getMetaKpis).toHaveBeenCalledWith('renaissance', shared, 'previous_period')
    expect(getLinkedInKpis).toHaveBeenCalledWith('renaissance', shared, 'previous_period')
    expect(getPaidMediaTrend).toHaveBeenCalledWith('renaissance', shared, shared, shared, shared)
    // 3 channels x 3 days x $100, where Thomas's run on dev showed $1,700 (7 + 3 + 7 days).
    expect(screen.getByText('$900.00')).toBeInTheDocument()
    expect(screen.getAllByText('$300.00')).toHaveLength(3)
    expect(screen.getByText(/Every channel is shown for Nov 10, 2026 to Nov 12, 2026/)).toBeInTheDocument()
    expect(screen.getByText(/Meta data delayed — showing through Nov 12, 2026/)).toBeInTheDocument()
  })

  test("Year to Date with Paid Search from its Apr 1 floor: every channel starts Apr 1", async () => {
    const page = 'custom:2026-01-01,2026-11-16'
    vi.mocked(googleAdsWindow).mockResolvedValue({
      dateRange: 'custom:2026-04-01,2026-11-16',
      notice: { kind: 'clipped', from: '2026-04-01', through: null, empty: false, late: false },
    })
    vi.mocked(metaWindow).mockResolvedValue({ dateRange: page, notice: null })
    render(await PaidMediaOverviewReport({ clientSlug: 'other', dateRange: page }))

    expect(getMetaKpis).toHaveBeenCalledWith('other', 'custom:2026-04-01,2026-11-16', 'previous_period')
    // 230 days (Apr 1..Nov 16) x 3 channels x $100, where dev showed $88,100 (Paid Search 233 days, the others 324).
    expect(screen.getByText('$69,000.00')).toBeInTheDocument()
    expect(screen.getByText(/Every channel is shown for Apr 1, 2026 to Nov 16, 2026/)).toBeInTheDocument()
  })

  test('the windows are asked only for the marts the Overview reads (#466 finding 1)', async () => {
    vi.mocked(googleAdsWindow).mockResolvedValue({ dateRange: 'last_7_days', notice: null })
    vi.mocked(metaWindow).mockResolvedValue({ dateRange: 'last_7_days', notice: null })
    await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: 'last_7_days' })
    expect(googleAdsWindow).toHaveBeenCalledWith('renaissance', 'last_7_days', PS_OVERVIEW)
    expect(metaWindow).toHaveBeenCalledWith('renaissance', 'last_7_days', ['mart_fbads_creative_performance'])
    expect(linkedinWindow).toHaveBeenCalledWith('renaissance', 'last_7_days')
  })

  test('every source off BigQuery: the page range reaches every channel untouched, and there is no shared-window note', async () => {
    vi.mocked(googleAdsWindow).mockResolvedValue({ dateRange: 'last_30_days', notice: null })
    vi.mocked(metaWindow).mockResolvedValue({ dateRange: 'last_30_days', notice: null })
    render(await PaidMediaOverviewReport({ clientSlug: 'acme', dateRange: 'last_30_days' }))
    expect(getLinkedInKpis).toHaveBeenCalledWith('acme', 'last_30_days', 'previous_period')
    expect(getPaidMediaTrend).toHaveBeenCalledWith('acme', 'last_30_days', 'last_30_days', 'last_30_days', 'last_30_days')
    expect(screen.queryByText(/Every channel is shown for/)).not.toBeInTheDocument()
  })

  test('a channel with nothing to fetch (This Week on a Monday) is left out: the others keep the page range, the blend blanks', async () => {
    const page = 'custom:2026-11-16,2026-11-16'
    const empty = { dateRange: null, notice: { kind: 'clipped' as const, from: null, through: '2026-11-15', empty: true, late: false } }
    vi.mocked(googleAdsWindow).mockResolvedValue(empty)
    vi.mocked(metaWindow).mockResolvedValue(empty)
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: page }))
    expect(getPaidSearchKpis).not.toHaveBeenCalled()
    expect(getLinkedInKpis).toHaveBeenCalledWith('renaissance', page, 'previous_period')
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2)
  })

  test("Thomas's probe (#643 review): Paid Search through Nov 16, Meta through Nov 13, so no note names Nov 16", async () => {
    // 2026-11-17 12:00 UTC, This Month. Every channel is fetched over Nov 1..13, so a Paid Search sentence
    // "showing data through Nov 16" is not true of this page.
    const page = 'custom:2026-11-01,2026-11-16'
    vi.mocked(googleAdsWindow).mockResolvedValue({
      dateRange: page,
      notice: { kind: 'clipped', from: null, through: '2026-11-16', empty: false, late: false },
    })
    vi.mocked(metaWindow).mockResolvedValue({
      dateRange: 'custom:2026-11-01,2026-11-13',
      notice: { kind: 'clipped', from: null, through: '2026-11-13', empty: false, late: true },
    })
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: page }))
    expect(screen.queryByText(/Nov 16, 2026/)).not.toBeInTheDocument()
    expect(screen.getByText(/Every channel is shown for Nov 1, 2026 to Nov 13, 2026/)).toBeInTheDocument()
    expect(screen.getByText(/Meta data delayed — showing through Nov 13, 2026/)).toBeInTheDocument()
  })

  test('a cut channel keeps its history sentence but drops the newest day the shared window does not reach', async () => {
    const page = 'custom:2026-01-01,2026-11-16'
    vi.mocked(googleAdsWindow).mockResolvedValue({
      dateRange: 'custom:2026-02-27,2026-11-16',
      notice: { kind: 'clipped', from: '2026-02-27', through: '2026-11-16', empty: false, late: false },
    })
    vi.mocked(metaWindow).mockResolvedValue({
      dateRange: 'custom:2026-01-01,2026-11-13',
      notice: { kind: 'clipped', from: null, through: '2026-11-13', empty: false, late: true },
    })
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: page }))
    expect(screen.queryByText(/Nov 16, 2026/)).not.toBeInTheDocument()
    expect(screen.getByText(/^Paid Search history starts Feb 27, 2026, so this range is shown from then\.$/)).toBeInTheDocument()
  })

  test("a channel's newest day inside the shared window keeps its note", async () => {
    const page = 'custom:2026-11-01,2026-11-16'
    vi.mocked(googleAdsWindow).mockResolvedValue({
      dateRange: 'custom:2026-11-01,2026-11-15',
      notice: { kind: 'clipped', from: null, through: '2026-11-15', empty: false, late: false },
    })
    vi.mocked(metaWindow).mockResolvedValue({ dateRange: page, notice: null })
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: page }))
    expect(screen.getByText(/Paid Search: showing data through Nov 15, 2026, the latest day available/)).toBeInTheDocument()
  })

  test.each(['custom:2026-11-01', 'custom:'])('every source off BigQuery, a malformed range %s still renders, as on dev (#643 review)', async (r) => {
    vi.mocked(googleAdsWindow).mockResolvedValue({ dateRange: r, notice: null })
    vi.mocked(metaWindow).mockResolvedValue({ dateRange: r, notice: null })
    vi.mocked(getPaidSearchKpis).mockResolvedValue([])
    vi.mocked(getMetaKpis).mockResolvedValue([])
    vi.mocked(getLinkedInKpis).mockResolvedValue([])
    render(await PaidMediaOverviewReport({ clientSlug: 'acme', dateRange: r }))
    expect(getLinkedInKpis).toHaveBeenCalledWith('acme', r, 'previous_period')
  })

  test('channels with no day in common show nothing, and say why', async () => {
    const page = 'custom:2026-01-01,2026-03-31'
    vi.mocked(googleAdsWindow).mockResolvedValue({
      dateRange: 'custom:2026-02-27,2026-03-31',
      notice: { kind: 'clipped', from: '2026-02-27', through: null, empty: false, late: false },
    })
    vi.mocked(metaWindow).mockResolvedValue({
      dateRange: 'custom:2026-01-01,2026-02-20',
      notice: { kind: 'clipped', from: null, through: '2026-02-20', empty: false, late: true },
    })
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: page }))
    expect(getPaidSearchKpis).not.toHaveBeenCalled()
    expect(getMetaKpis).not.toHaveBeenCalled()
    expect(getLinkedInKpis).not.toHaveBeenCalled()
    expect(screen.getByText(/no days in common/)).toBeInTheDocument()
  })
})

describe('PaidMediaOverviewReport with LinkedIn on BigQuery (C10, finding 6)', () => {
  test('This Month with LinkedIn through yesterday: every channel is cut to it, and LinkedIn says so', async () => {
    const page = 'custom:2026-12-01,2026-12-10'
    vi.mocked(googleAdsWindow).mockResolvedValue({ dateRange: page, notice: null })
    vi.mocked(metaWindow).mockResolvedValue({ dateRange: page, notice: null })
    vi.mocked(linkedinWindow).mockResolvedValue({
      dateRange: 'custom:2026-12-01,2026-12-09',
      notice: { kind: 'clipped', from: null, through: '2026-12-09', empty: false, late: false },
    })
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: page }))
    const shared = 'custom:2026-12-01,2026-12-09'
    expect(getLinkedInKpis).toHaveBeenCalledWith('renaissance', shared, 'previous_period')
    expect(getPaidSearchKpis).toHaveBeenCalledWith('renaissance', shared, 'previous_period')
    expect(getPaidMediaTrend).toHaveBeenCalledWith('renaissance', shared, shared, shared, shared)
    expect(screen.getByText(/^LinkedIn: showing data through Dec 9, 2026, the latest day available\.$/)).toBeInTheDocument()
  })

  test("LinkedIn's window unavailable: LinkedIn is not fetched, the blend blanks, and the page says LinkedIn can't be loaded", async () => {
    vi.mocked(googleAdsWindow).mockResolvedValue({ dateRange: 'last_7_days', notice: null })
    vi.mocked(metaWindow).mockResolvedValue({ dateRange: 'last_7_days', notice: null })
    vi.mocked(linkedinWindow).mockResolvedValue({ dateRange: null, notice: { kind: 'unavailable' } })
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: 'last_7_days' }))
    expect(getLinkedInKpis).not.toHaveBeenCalled()
    expect(getPaidMediaTrend).toHaveBeenCalledWith('renaissance', 'last_7_days', 'last_7_days', 'last_7_days', null)
    expect(screen.getByText("Data delayed — LinkedIn data can't be loaded right now. Try again shortly.")).toBeInTheDocument()
  })

  test("LinkedIn's read fails on BigQuery: the page says LinkedIn can't be loaded", async () => {
    vi.mocked(googleAdsWindow).mockResolvedValue({ dateRange: 'last_7_days', notice: null })
    vi.mocked(metaWindow).mockResolvedValue({ dateRange: 'last_7_days', notice: null })
    vi.mocked(getLinkedInKpis).mockRejectedValue(new Error('Job timed out'))
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: 'last_7_days' }))
    expect(screen.getByText("Data delayed — LinkedIn data can't be loaded right now. Try again shortly.")).toBeInTheDocument()
  })
})

describe('PaidMediaOverviewReport with a LinkedIn preset that keeps its length (C12)', () => {
  // The page resolves Last 30 Days from today, so the dates below hold only on this day.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T02:00:00Z') })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  test("LinkedIn's earlier start never widens the shared window: every channel starts where the others do", async () => {
    // Last 30 Days at 02:00 UTC on Dec 10: Paid Search and Meta cut at the end only (Nov 10 to Dec 8), LinkedIn keeps
    // its 30 days (Nov 9 to Dec 8). The blend is the days every channel holds.
    vi.mocked(googleAdsWindow).mockResolvedValue({
      dateRange: 'custom:2026-11-10,2026-12-08',
      notice: { kind: 'clipped', from: null, through: '2026-12-08', empty: false, late: false },
    })
    vi.mocked(metaWindow).mockResolvedValue({
      dateRange: 'custom:2026-11-10,2026-12-08',
      notice: { kind: 'clipped', from: null, through: '2026-12-08', empty: false, late: false },
    })
    vi.mocked(linkedinWindow).mockResolvedValue({
      dateRange: 'custom:2026-11-09,2026-12-08',
      notice: { kind: 'clipped', from: null, through: '2026-12-08', empty: false, late: false },
    })
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: 'last_30_days' }))
    const shared = 'custom:2026-11-10,2026-12-08'
    expect(getLinkedInKpis).toHaveBeenCalledWith('renaissance', shared, 'previous_period')
    expect(getMetaKpis).toHaveBeenCalledWith('renaissance', shared, 'previous_period')
    expect(getPaidSearchKpis).toHaveBeenCalledWith('renaissance', shared, 'previous_period')
    expect(getPaidMediaTrend).toHaveBeenCalledWith('renaissance', shared, shared, shared, shared)
  })
})
