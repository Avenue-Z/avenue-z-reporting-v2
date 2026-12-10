import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

// Mock the rollup lib so its real module (which imports the per-channel fetchers
// → lib/db → next-auth) never loads under jsdom.
vi.mock('@/lib/paid-media/overview', () => ({ getPaidMediaOverview: vi.fn() }))
// Mock the trend lib for the same reason (it imports the channel bases → next-auth).
vi.mock('@/lib/paid-media/trend', () => ({ getPaidMediaTrend: vi.fn() }))
// Mock the trend CHART component so Recharts doesn't load.
vi.mock('./trend', () => ({ PaidMediaTrendChart: () => <div data-testid="trend" /> }))
// C3: the Paid Search window. Off by default here (the range passes through); the C3 tests below set it.
vi.mock('@/lib/bq/googleads-window', () => ({ googleAdsWindow: vi.fn(async (_s: string, r: string) => ({ dateRange: r, notice: null })) }))
// C2: the Meta window, likewise off by default here.
vi.mock('@/lib/bq/meta-window', () => ({ metaWindow: vi.fn(async (_s: string, r: string) => ({ dateRange: r, notice: null })) }))
// C10: the LinkedIn window, likewise off by default here.
vi.mock('@/lib/bq/linkedin-window', () => ({ linkedinWindow: vi.fn(async (_s: string, r: string) => ({ dateRange: r, notice: null })) }))
vi.mock('@/lib/bq/backend', () => ({ bqEnabled: vi.fn(() => false) }))

import { PaidMediaOverviewReport } from './index'
import { getPaidMediaOverview } from '@/lib/paid-media/overview'
import { getPaidMediaTrend } from '@/lib/paid-media/trend'
import type { Mock } from 'vitest'
import { googleAdsWindow } from '@/lib/bq/googleads-window'
import { metaWindow } from '@/lib/bq/meta-window'
import { bqEnabled } from '@/lib/bq/backend'

const mock = getPaidMediaOverview as Mock
;(getPaidMediaTrend as Mock).mockResolvedValue({ channels: [], points: [] })

describe('PaidMediaOverviewReport', () => {
  test('top line is Spend + Clicks only (no blended Leads/CPL); per-channel Leads shown, Meta blank', async () => {
    mock.mockResolvedValue({
      channels: [
        { key: 'paid-search', label: 'Paid Search', configured: true, spend: 1000, clicks: 200, leads: 12, ok: true, spendDelta: 25, clicksDelta: 10, leadsDelta: 5 },
        { key: 'meta', label: 'Meta Advertising', configured: true, spend: 500, clicks: 80, leads: null, ok: true, spendDelta: -8, clicksDelta: 4 },
        { key: 'linkedin', label: 'LinkedIn Advertising', configured: true, spend: null, clicks: null, leads: null, ok: false },
      ],
      blendedSpend: null, // a configured channel (LinkedIn) failed → blend blanks
      blendedClicks: null,
      blendedSpendDelta: undefined,
      blendedClicksDelta: undefined,
    })

    const ui = await PaidMediaOverviewReport({ clientSlug: 'acme', dateRange: 'last_30_days' })
    render(ui)

    // Per-channel breakdown shows the channels that reported, in cents.
    expect(screen.getByText('$1,000.00')).toBeInTheDocument()
    expect(screen.getByText('$500.00')).toBeInTheDocument()

    // Per-channel Leads column: Paid Search reports its leads; Meta shows '—'
    // (lead data gap), not 0.
    expect(screen.getByText('12')).toBeInTheDocument()

    // The caption states the blend covers every channel the client runs.
    expect(screen.getByText(/cover every paid channel this client runs/i)).toBeInTheDocument()

    // Blended Leads / Cost per Lead were scrapped — no such tile on the top line.
    expect(screen.queryByText('Cost per Lead')).not.toBeInTheDocument()

    // Blended Spend + Clicks tiles blank (a configured channel failed), Meta's leads cell
    // blank, and the whole LinkedIn row blank → several '—' placeholders.
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(5)

    // "Leads" still appears — but only as a per-channel breakdown card title now.
    expect(screen.getAllByText('Leads').length).toBeGreaterThanOrEqual(1)

    // By-channel is per-channel card sections, not a table.
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    // Each channel renders as a heading section.
    expect(screen.getByRole('heading', { name: 'Paid Search' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Meta Advertising' })).toBeInTheDocument()
    // The trend chart is mounted between the tiles and the by-channel sections.
    expect(screen.getByTestId('trend')).toBeInTheDocument()

    // Per-channel delta renders (Paid Search Spend +25%).
    expect(screen.getByText(/25\.0% vs prior period/i)).toBeInTheDocument()
    // A blended tile with an undefined delta shows the greyed placeholder.
    expect(screen.getAllByText(/^— vs prior period$/i).length).toBeGreaterThanOrEqual(1)
  })
})

// PDF export (spec 2026-10-08 §7): the top KPI row and each channel's row stay whole; "By Channel" stays with the first.
test('the KPI grid and each channel row are page-break blocks; "By Channel" stays with the first row', async () => {
  mock.mockResolvedValue({
    channels: [
      { key: 'paid-search', label: 'Paid Search', configured: true, spend: 1000, clicks: 200, leads: 12, ok: true, spendDelta: 25, clicksDelta: 10, leadsDelta: 5 },
      { key: 'meta', label: 'Meta Advertising', configured: true, spend: 500, clicks: 80, leads: null, ok: true, spendDelta: -8, clicksDelta: 4 },
    ],
    blendedSpend: 1500, blendedClicks: 280, blendedSpendDelta: 12, blendedClicksDelta: 8,
  })
  const { container } = render(await PaidMediaOverviewReport({ clientSlug: 'c' }))
  expect(container.querySelector('.grid.grid-cols-2[data-export-block]')).not.toBeNull()
  expect(container.querySelectorAll('section[data-export-block]').length).toBeGreaterThanOrEqual(2)
  expect(screen.getByText('By Channel').hasAttribute('data-export-keep-with-next')).toBe(true)
})

describe('Paid Search data delayed on the Overview (C3)', () => {
  const channels = (psOk: boolean) => ({
    channels: [
      psOk
        ? { key: 'paid-search', label: 'Paid Search', configured: true, spend: 1000, clicks: 200, leads: 12, ok: true }
        : { key: 'paid-search', label: 'Paid Search', configured: true, spend: null, clicks: null, leads: null, ok: false },
      { key: 'meta', label: 'Meta Advertising', configured: true, spend: 500, clicks: 80, leads: null, ok: true },
    ],
    blendedSpend: null, blendedClicks: null,
  })

  test('the clipped window reaches every channel and both fetchers, and the notices name Paid Search and the shared days', async () => {
    const clipped = 'custom:2026-11-01,2026-11-16'
    ;(googleAdsWindow as Mock).mockResolvedValueOnce({ dateRange: clipped, notice: { kind: 'clipped', from: null, through: '2026-11-16', empty: false, late: true } })
    mock.mockResolvedValue(channels(true))
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: 'custom:2026-11-01,2026-11-17' }))
    expect(screen.getAllByRole('note').map((n) => n.textContent)).toEqual([
      'Paid Search data delayed — showing through Nov 16, 2026.',
      'Every channel is shown for Nov 1, 2026 to Nov 16, 2026, the days all of them have data for, so the totals add up.',
    ])
    expect(mock).toHaveBeenLastCalledWith('renaissance', clipped, null, clipped, clipped, clipped)
    expect(getPaidMediaTrend).toHaveBeenLastCalledWith('renaissance', clipped, clipped, clipped, clipped)
  })

  test('Paid Search failing on BigQuery says the data is delayed', async () => {
    ;(bqEnabled as Mock).mockReturnValueOnce(true)
    mock.mockResolvedValue(channels(false))
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: 'last_30_days' }))
    expect(screen.getByRole('note').textContent).toBe("Data delayed — Paid Search data can't be loaded right now. Try again shortly.")
  })

  test('no notice for a client that does not run Paid Search', async () => {
    ;(googleAdsWindow as Mock).mockResolvedValueOnce({ dateRange: null, notice: { kind: 'unavailable' } })
    mock.mockResolvedValue({ channels: [{ key: 'paid-search', label: 'Paid Search', configured: false, spend: null, clicks: null, leads: null, ok: false }], blendedSpend: null, blendedClicks: null })
    render(await PaidMediaOverviewReport({ clientSlug: 'acme', dateRange: 'last_30_days' }))
    expect(screen.queryByRole('note')).toBeNull()
  })
})

describe('Meta data delayed on the Overview (C2)', () => {
  const channels = (metaOk: boolean, metaConfigured = true) => ({
    channels: [
      { key: 'paid-search', label: 'Paid Search', configured: false, spend: null, clicks: null, leads: null, ok: false },
      metaOk
        ? { key: 'meta', label: 'Meta Advertising', configured: true, spend: 500, clicks: 80, leads: null, ok: true }
        : { key: 'meta', label: 'Meta Advertising', configured: metaConfigured, spend: null, clicks: null, leads: null, ok: false },
    ],
    blendedSpend: null, blendedClicks: null,
  })

  test('the clipped window reaches every channel and both fetchers, and the notice names Meta', async () => {
    const clipped = 'custom:2024-01-01,2026-11-16'
    ;(metaWindow as Mock).mockResolvedValueOnce({ dateRange: clipped, notice: { kind: 'clipped', from: '2024-01-01', through: '2026-11-16', empty: false, late: true } })
    mock.mockResolvedValue(channels(true))
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: 'custom:2023-06-01,2026-11-17' }))
    expect(screen.getAllByRole('note')[0].textContent).toBe(
      'Meta data delayed — showing through Nov 16, 2026. Meta history starts Jan 1, 2024, so this range is shown from then.',
    )
    expect(metaWindow).toHaveBeenLastCalledWith('renaissance', 'custom:2023-06-01,2026-11-17', ['mart_fbads_creative_performance'])
    expect(mock).toHaveBeenLastCalledWith('renaissance', clipped, null, clipped, clipped, clipped)
    expect(getPaidMediaTrend).toHaveBeenLastCalledWith('renaissance', clipped, clipped, clipped, clipped)
  })

  test('Meta failing on BigQuery says Meta data cannot be loaded', async () => {
    ;(bqEnabled as Mock).mockImplementation((source: string) => source === 'meta')
    mock.mockResolvedValue(channels(false))
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: 'last_30_days' }))
    expect(screen.getByRole('note').textContent).toBe("Data delayed — Meta data can't be loaded right now. Try again shortly.")
    ;(bqEnabled as Mock).mockImplementation(() => false)
  })

  test('Meta failing live (switched off) adds no notice', async () => {
    mock.mockResolvedValue(channels(false))
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: 'last_30_days' }))
    expect(screen.queryByRole('note')).toBeNull()
  })

  test('Meta with no range: the window notice only, not the failure notice too', async () => {
    ;(bqEnabled as Mock).mockImplementation((source: string) => source === 'meta')
    ;(metaWindow as Mock).mockResolvedValueOnce({ dateRange: null, notice: { kind: 'unavailable' } })
    mock.mockResolvedValue(channels(false))
    render(await PaidMediaOverviewReport({ clientSlug: 'renaissance', dateRange: 'last_30_days' }))
    expect(screen.getAllByRole('note').map((n) => n.textContent)).toEqual(["Data delayed — Meta data can't be loaded right now. Try again shortly."])
    expect(mock).toHaveBeenLastCalledWith('renaissance', 'last_30_days', null, 'last_30_days', null, 'last_30_days')
    ;(bqEnabled as Mock).mockImplementation(() => false)
  })

  test('no notice for a client that does not run Meta', async () => {
    ;(metaWindow as Mock).mockResolvedValueOnce({ dateRange: null, notice: { kind: 'unavailable' } })
    mock.mockResolvedValue(channels(false, false))
    render(await PaidMediaOverviewReport({ clientSlug: 'acme', dateRange: 'last_30_days' }))
    expect(screen.queryByRole('note')).toBeNull()
  })
})
