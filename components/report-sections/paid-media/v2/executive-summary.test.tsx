import { describe, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import type { Mock } from 'vitest'

vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn(async () => ({ id: 'c1', slug: 'acme' })) }))
vi.mock('@/lib/paid-media/v2/data', () => ({ getExecSummary: vi.fn() }))
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({
  SharedPartsHeader: ({ viewKey }: { viewKey: string }) => <div data-testid="commentary" data-view={viewKey} />,
}))
vi.mock('./trend-chart', () => ({ PaidTrendChart: () => <div data-testid="trend" /> }))

import { ExecutiveSummaryReport } from './executive-summary'
import { getExecSummary } from '@/lib/paid-media/v2/data'
import { COMMENTARY_VIEWS } from '@/lib/commentary/views'
import type { ExecSummary } from '@/lib/paid-media/v2/data'

const c = (current: number | null, previous: number | null, previousYear: number | null, reason?: string) => ({
  current: { value: current, ...(current === null && reason ? { reason } : {}) },
  previous: { value: previous },
  previousYear: previousYear === null ? { value: null, reason: 'History starts Nov 1, 2024' } : { value: previousYear },
})

function summary(over: Partial<ExecSummary> = {}): ExecSummary {
  return {
    kpis: {
      spend: c(1000, 800, 500), revenue: c(3000, 2000, 1500), purchases: c(60, 50, 30),
      cpa: c(16, 20, 25), nc_cpa: c(null, 30, 40, 'No new-customer data for this range'), roas: c(3, 2.5, 3),
      nc_roas: c(1.2, 1, 1), mer: c(2.5, 2, 2), aov: c(50, 40, 50), new_customers: c(20, 10, 10),
    },
    trend: [{ bucket: '2026-11-01', spend: 10, revenue: 30, purchases: 1, roas: 3, cpa: 10 }],
    channels: [
      { channel: 'meta', label: 'Meta', via: 'platform', spend: 600, revenue: 1800, purchases: 36, cpa: 16.67, aov: 50, roas: 3, shareOfSpend: 0.6, status: 'on_track', href: '?section=paid-media&subsection=meta' },
      { channel: 'rokt', label: 'Rokt', via: 'triple_whale', spend: 400, revenue: null, purchases: null, cpa: null, aov: null, roas: null, shareOfSpend: 0.4, status: 'no_goal', href: null },
    ],
    pacing: { month: '2026-12-01', budget: 3100, spend: 1000, expected: 900, projected: 3200, status: 'over', spendShareOfRevenue: 0.3, merGuardrail: 2 },
    rangeBudget: null,
    freshness: [],
    sources: { attribution: 'triple_whale', shopTotals: 'triple_whale' },
    ...over,
  }
}
const props: Parameters<typeof ExecutiveSummaryReport>[0] = { clientSlug: 'acme', dateRange: 'last_30_days', compareRange: null, grain: 'day' }
async function show(s: ExecSummary, p = props) {
  ;(getExecSummary as Mock).mockResolvedValue(s)
  render(await ExecutiveSummaryReport(p))
}

describe('ExecutiveSummaryReport', () => {
  test('the eleven KPI cards render in pilot 7.1 order', async () => {
    await show(summary())
    const titles = Array.from(document.querySelectorAll('p.uppercase')).map((e) => e.textContent)
    expect(titles.slice(0, 11)).toEqual([
      'Total paid spend', 'Revenue', 'Purchases', 'CPA', 'New-customer CPA', 'ROAS', 'New-customer ROAS', 'MER', 'AOV',
      'New customers', 'Budget pacing',
    ])
  })

  test('a null KPI shows a dash and its reason in the tooltip, never 0', async () => {
    await show(summary())
    const card = screen.getByText('New-customer CPA', { selector: 'p.uppercase' }).closest('div.rounded-lg') as HTMLElement
    expect(within(card).getByText('—', { selector: 'p.text-3xl' })).toBeInTheDocument()
    expect(within(card).getByRole('tooltip')).toHaveTextContent('No new-customer data for this range')
  })

  test('a fall in CPA reads as good (green) and the previous-year line shows change and value', async () => {
    await show(summary())
    const card = screen.getByText('CPA', { selector: 'p.uppercase' }).closest('div.rounded-lg') as HTMLElement
    expect(within(card).getByText(/20\.0% vs previous period/)).toHaveClass('text-brand-green')
    expect(within(card).getByText(/vs previous year: -36\.0% \(\$25\.00\)/)).toBeInTheDocument()
  })

  test('previous year without history shows a dash with its reason', async () => {
    await show(summary({ kpis: { ...summary().kpis, spend: c(1000, 800, null) } }))
    expect(screen.getByText('vs previous year: — (History starts Nov 1, 2024)')).toBeInTheDocument()
  })

  test('channel table: one row per channel, mirror label, status chips, drill link keeps the view settings', async () => {
    await show(summary(), { ...props, compareRange: 'previous_period', grain: 'week' })
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('On track')).toBeInTheDocument()
    expect(within(rows[1]).getByText('via Triple Whale')).toBeInTheDocument()
    expect(within(rows[1]).getByText('No goal')).toBeInTheDocument()
    const href = within(rows[0]).getByRole('link', { name: 'Meta' }).getAttribute('href')!
    const p = new URLSearchParams(href.slice(1))
    expect(Object.fromEntries(p)).toEqual({
      section: 'paid-media', subsection: 'meta', dateRange: 'last_30_days', compareRange: 'previous_period', grain: 'week',
    })
    expect(within(rows[1]).queryByRole('link')).toBeNull()
  })

  test('a range other than month to date shows its prorated budget beside Total paid spend', async () => {
    await show(summary({ rangeBudget: { value: 30000 } }))
    const titles = Array.from(document.querySelectorAll('p.uppercase')).map((e) => e.textContent)
    expect(titles.slice(0, 3)).toEqual(['Total paid spend', 'Budget for this range', 'Revenue'])
    const card = screen.getByText('Budget for this range', { selector: 'p.uppercase' }).closest('div.rounded-lg') as HTMLElement
    expect(within(card).getByText('$30,000.00', { selector: 'p.text-3xl' })).toBeInTheDocument()
  })

  test('a missing prorated budget reads "No budget" with its reason, never 0', async () => {
    await show(summary({ rangeBudget: { value: null, reason: 'No budget set for November 2026' } }))
    const card = screen.getByText('Budget for this range', { selector: 'p.uppercase' }).closest('div.rounded-lg') as HTMLElement
    expect(within(card).getByText('No budget', { selector: 'p.text-3xl' })).toBeInTheDocument()
    expect(within(card).getByRole('tooltip')).toHaveTextContent('No budget set for November 2026')
  })

  test('month to date has no prorated budget card: the pacing card covers it', async () => {
    await show(summary({ rangeBudget: null }))
    expect(screen.queryByText('Budget for this range')).toBeNull()
  })

  test('a goal with no value to judge reads "No data", its reason on hover', async () => {
    const [meta, rokt] = summary().channels
    await show(summary({ channels: [{ ...meta, roas: null, status: 'no_data', statusReason: 'No Triple Whale data for this range' }, rokt] }))
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('No data')).toHaveAttribute('title', 'No Triple Whale data for this range')
  })

  test('pacing shows the pacing month whatever the date range is', async () => {
    await show(summary(), { ...props, dateRange: 'last_7_days' })
    expect(screen.getByText(/December 2026/)).toBeInTheDocument()
  })

  test('no budget reads "No budget set", not 0', async () => {
    await show(summary({ pacing: { month: '2026-12-01', budget: null, spend: 1000, expected: null, projected: null, status: 'no_budget', spendShareOfRevenue: null, merGuardrail: null } }))
    expect(screen.getAllByText('No budget set').length).toBeGreaterThan(0)
  })

  test('one notice per stale source; an unreadable source shows its reason', async () => {
    await show(summary({
      freshness: [
        { source: 'platform', through: '2026-11-20' },
        { source: 'triple_whale', through: null, reason: 'Triple Whale data is not available yet' },
      ],
    }))
    const notes = screen.getAllByRole('note')
    expect(notes).toHaveLength(2)
    expect(notes[0]).toHaveTextContent(/showing through Nov 20, 2026/)
    expect(notes[1]).toHaveTextContent('Triple Whale data is not available yet')
  })

  test('a source fresh through the end of the range shows no notice', async () => {
    const end = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
    await show(summary({ freshness: [{ source: 'platform', through: end }] }))
    expect(screen.queryByRole('note')).toBeNull()
  })

  test('the commentary box renders with view key paid-media:executive', async () => {
    await show(summary())
    expect(screen.getByTestId('commentary')).toHaveAttribute('data-view', 'paid-media:executive')
    expect(COMMENTARY_VIEWS['paid-media:executive'].owner).toBe('Paid Media')
    expect(COMMENTARY_VIEWS['paid-media:meta'].owner).toBe('Paid Media')
    expect(COMMENTARY_VIEWS['paid-media:google-ads'].owner).toBe('Paid Media')
  })

  test('granularity toggle is links that write ?grain=', async () => {
    await show(summary())
    expect(screen.getByRole('link', { name: 'Weekly' }).getAttribute('href')).toContain('grain=week')
  })
})
