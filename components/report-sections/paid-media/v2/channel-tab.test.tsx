import { describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import type { Mock } from 'vitest'

vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ id: 'c1', slug: 'acme', metaConfig: { metaAdAccountId: 'act_111' } })),
}))
vi.mock('@/lib/paid-media/v2/data', () => ({ getChannelTab: vi.fn() }))
vi.mock('@/lib/bq/meta', () => ({ readMetaMarts: vi.fn() }))
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({
  SharedPartsHeader: ({ viewKey }: { viewKey: string }) => <div data-testid="commentary" data-view={viewKey} />,
}))
const trendProps = vi.hoisted(() => ({ points: [] as unknown[] }))
vi.mock('./trend-chart', () => ({
  PaidTrendChart: ({ points }: { points: unknown[] }) => {
    trendProps.points = points
    return <div data-testid="trend" />
  },
}))

import { ChannelTabReport } from './channel-tab'
import { getChannelTab } from '@/lib/paid-media/v2/data'
import { readMetaMarts } from '@/lib/bq/meta'
import { BqUnavailable } from '@/lib/bq/errors'
import { EMPTY_PARTS } from '@/lib/paid-media/v2/metrics'
import type { ChannelTab } from '@/lib/paid-media/v2/data'

const c = (current: number | null, previous: number | null = 1, previousYear: number | null = 1, reason?: string) => ({
  current: { value: current, ...(current === null && reason ? { reason } : {}) },
  previous: { value: previous },
  previousYear: { value: previousYear },
})
const ALL_IDS = [
  'spend', 'revenue', 'purchases', 'cpa', 'aov', 'roas', 'impressions', 'cpm', 'clicks', 'ctr', 'cpc',
  'landing_page_views', 'add_to_cart', 'checkouts', 'cvr', 'platform_purchases', 'platform_revenue',
] as const
const row = (over: object) => ({ ...EMPTY_PARTS, spend: 100, impressions: 1000, clicks: 50, purchases: 5, revenue: 300, key: 'k1', name: 'Row one', href: null, ...over })

function tab(over: Partial<ChannelTab> = {}): ChannelTab {
  return {
    channel: 'meta',
    empty: false,
    kpis: Object.fromEntries(ALL_IDS.map((id) => [id, c(10)])),
    trend: [{ bucket: '2026-11-01', current: { ...EMPTY_PARTS, spend: 10 }, previous: { ...EMPTY_PARTS, spend: 8 } }],
    breakdown: {
      level: 'campaign', outcomes: 'triple_whale', unattributed: null,
      rows: [row({ href: '?section=paid-media&subsection=meta&level=ad_set&campaign=k1' }), row({ key: null, name: '(campaign level)', href: null })],
    },
    freshness: [{ source: 'platform', through: '2026-11-30' }],
    ...over,
  } as ChannelTab
}
const props: Parameters<typeof ChannelTabReport>[0] = {
  clientSlug: 'acme', channel: 'meta', dateRange: 'last_30_days', compareRange: 'previous_period', grain: 'week', level: 'campaign',
}
async function show(t: ChannelTab, p = props) {
  ;(getChannelTab as Mock).mockResolvedValue(t)
  render(await ChannelTabReport(p))
}
const titles = () => Array.from(document.querySelectorAll('p.uppercase')).map((e) => e.textContent)

describe('ChannelTabReport', () => {
  test('Meta KPI cards follow pilot 7.2 order, reach and frequency after impressions', async () => {
    ;(readMetaMarts as Mock).mockResolvedValue([{ reach: '5000', Frequency: '2.5' }])
    await show(tab())
    expect(titles().slice(0, 17)).toEqual([
      'Spend', 'Revenue', 'Purchases', 'CPA', 'AOV', 'ROAS', 'Impressions', 'Reach', 'Frequency', 'CPM', 'Clicks', 'CTR', 'CPC',
      'Landing page views', 'Add to cart', 'Checkouts', 'CVR',
    ])
    expect(screen.getByText('5,000')).toBeInTheDocument()
  })

  test('Google hides the metrics it lacks even when the loader returns them, and has no reach', async () => {
    ;(readMetaMarts as Mock).mockClear()
    await show(tab({ channel: 'google-ads' }), { ...props, channel: 'google-ads' })
    const t = titles()
    for (const hidden of ['Landing page views', 'Add to cart', 'Checkouts', 'CVR', 'Reach', 'Frequency']) expect(t).not.toContain(hidden)
    expect(t).toContain('Clicks')
    expect(readMetaMarts).not.toHaveBeenCalled()
  })

  test('a metric the loader omits is not shown', async () => {
    const t = tab()
    delete t.kpis.aov
    await show(t)
    expect(titles()).not.toContain('AOV')
  })

  test('reach is a dash with a reason for a custom range, and the marts are not read', async () => {
    ;(readMetaMarts as Mock).mockClear()
    await show(tab(), { ...props, dateRange: 'custom:2026-11-01,2026-11-10' })
    const card = screen.getByText('Reach', { selector: 'p.uppercase' }).closest('div.rounded-lg') as HTMLElement
    expect(within(card).getByText('—', { selector: 'p.text-3xl' })).toBeInTheDocument()
    expect(within(card).getByRole('tooltip')).toHaveTextContent(/preset/i)
    expect(readMetaMarts).not.toHaveBeenCalled()
  })

  test('reach is a dash when the marts hold no reach for the range or cannot be read', async () => {
    ;(readMetaMarts as Mock).mockResolvedValue([{}])
    await show(tab())
    const card = screen.getByText('Reach', { selector: 'p.uppercase' }).closest('div.rounded-lg') as HTMLElement
    expect(within(card).getByText('—', { selector: 'p.text-3xl' })).toBeInTheDocument()
  })

  test('an empty or null reach is a dash, never a reach of 0', async () => {
    for (const r of [{ reach: '', Frequency: '' }, { reach: null, Frequency: null }]) {
      cleanup()
      ;(readMetaMarts as Mock).mockResolvedValue([r])
      await show(tab())
      for (const title of ['Reach', 'Frequency']) {
        const card = screen.getByText(title, { selector: 'p.uppercase' }).closest('div.rounded-lg') as HTMLElement
        expect(within(card).getByText('—', { selector: 'p.text-3xl' })).toBeInTheDocument()
      }
    }
  })

  test('an account the reach marts do not serve has a steady reason, and nothing is logged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    ;(readMetaMarts as Mock).mockRejectedValue(new BqUnavailable('unsupported', 'Meta account has no verified mart history'))
    await show(tab())
    const card = screen.getByText('Reach', { selector: 'p.uppercase' }).closest('div.rounded-lg') as HTMLElement
    expect(within(card).getByRole('tooltip')).toHaveTextContent('Reach is not available for this account yet')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  test('any other reach failure says it could not be read now, and is logged with the client', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    ;(readMetaMarts as Mock).mockRejectedValue(new BqUnavailable('stale', 'mart holds data through 2026-11-01'))
    await show(tab())
    const card = screen.getByText('Reach', { selector: 'p.uppercase' }).closest('div.rounded-lg') as HTMLElement
    expect(within(card).getByRole('tooltip')).toHaveTextContent('Reach could not be read right now')
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[paid-media\] Meta reach read failed: client=acme reason=stale/))
    warn.mockRestore()
  })

  test('an empty tab says so, with no table and no cards', async () => {
    await show(tab({ empty: true }))
    expect(screen.getByText('No Meta spend in this range')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    expect(titles()).toEqual([])
  })

  test('Google empty tab names Google Ads', async () => {
    await show(tab({ empty: true, channel: 'google-ads' }), { ...props, channel: 'google-ads' })
    expect(screen.getByText('No Google Ads spend in this range')).toBeInTheDocument()
  })

  test('platform-reported purchases and revenue are labelled secondary cards; Google calls them conversions', async () => {
    await show(tab())
    expect(titles()).toContain('Purchases (platform-reported)')
    expect(titles()).toContain('Revenue (platform-reported)')
  })

  test('Google labels the secondary cards conversions', async () => {
    await show(tab({ channel: 'google-ads' }), { ...props, channel: 'google-ads' })
    expect(titles()).toContain('Conversions (platform-reported)')
    expect(titles()).toContain('Conversion value (platform-reported)')
  })

  test('level switch links keep dateRange, compareRange and grain, and drop deeper ids going up', async () => {
    await show(tab({ breakdown: { ...tab().breakdown, level: 'ad' } }), { ...props, level: 'ad', campaignId: 'k1', adSetId: 's1' })
    const nav = screen.getByRole('navigation', { name: 'Breakdown level' })
    const q = (name: string) => Object.fromEntries(new URLSearchParams(within(nav).getByRole('link', { name }).getAttribute('href')!.slice(1)))
    const keep = { section: 'paid-media', subsection: 'meta', dateRange: 'last_30_days', compareRange: 'previous_period', grain: 'week' }
    expect(q('Campaign')).toEqual({ ...keep, level: 'campaign' })
    expect(q('Ad set')).toEqual({ ...keep, level: 'ad_set', campaign: 'k1' })
    expect(q('Market')).toEqual({ ...keep, level: 'market' })
    expect(within(nav).getByText('Ad')).toHaveAttribute('aria-current', 'true')
    expect(within(nav).queryByText(/creative|product/i)).toBeNull()
  })

  test('a row link keeps the view settings; a key-less row is unlinked', async () => {
    await show(tab())
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    const href = within(rows[0]).getByRole('link', { name: 'Row one' }).getAttribute('href')!
    expect(Object.fromEntries(new URLSearchParams(href.slice(1)))).toEqual({
      section: 'paid-media', subsection: 'meta', level: 'ad_set', campaign: 'k1', dateRange: 'last_30_days', compareRange: 'previous_period', grain: 'week',
    })
    expect(within(rows[1]).queryByRole('link')).toBeNull()
    expect(within(rows[1]).getByText('(campaign level)')).toBeInTheDocument()
  })

  test('market rows label outcomes platform-reported and show the not-placed spend', async () => {
    const t = tab({
      breakdown: { level: 'market', outcomes: 'platform', rows: [row({ key: 'US', name: 'US' })], unattributed: { ...EMPTY_PARTS, spend: 42 } },
    })
    await show(t, { ...props, level: 'market' })
    expect(screen.getByRole('columnheader', { name: 'Purchases (platform-reported)' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Revenue (platform-reported)' })).toBeInTheDocument()
    const last = within(screen.getByRole('table')).getAllByRole('row').at(-1)!
    expect(within(last).getByText('Not placed in a country')).toBeInTheDocument()
    expect(within(last).getByText('$42.00')).toBeInTheDocument()
  })

  test('Google market headers say conversions', async () => {
    const t = tab({ channel: 'google-ads', breakdown: { level: 'market', outcomes: 'platform', rows: [row({})], unattributed: null } })
    await show(t, { ...props, channel: 'google-ads', level: 'market' })
    expect(screen.getByRole('columnheader', { name: 'Conversions (platform-reported)' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Conversion value (platform-reported)' })).toBeInTheDocument()
  })

  test('Triple Whale outcomes with no row to take them show a not-matched row at that level', async () => {
    const t = tab({ breakdown: { ...tab().breakdown, level: 'ad_set', unattributed: { ...EMPTY_PARTS, purchases: 3, revenue: 90 } } })
    await show(t, { ...props, level: 'ad_set' })
    expect(screen.getByRole('columnheader', { name: 'Purchases' })).toBeInTheDocument()
    const last = within(screen.getByRole('table')).getAllByRole('row').at(-1)!
    expect(within(last).getByText('Not matched to an ad set')).toBeInTheDocument()
    expect(within(last).getByText('$90.00')).toBeInTheDocument()
  })

  test('one notice per stale source, and the insights box uses the channel view key', async () => {
    await show(tab({ freshness: [
      { source: 'platform', through: '2026-11-20' },
      { source: 'triple_whale', through: null, reason: 'Triple Whale could not be read' },
    ] }))
    expect(screen.getByText('Triple Whale could not be read')).toBeInTheDocument()
    expect(screen.getAllByRole('note').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByTestId('commentary')).toHaveAttribute('data-view', 'paid-media:meta')
  })

  test('the trend gets the previous period per bucket, ratios from its own parts, nulls kept as null', async () => {
    ;(readMetaMarts as Mock).mockResolvedValue([{}])
    await show(tab({ trend: [{
      bucket: '2026-11-01',
      current: { ...EMPTY_PARTS, spend: 10, revenue: 30 },
      previous: { ...EMPTY_PARTS, spend: 8, revenue: 16, purchases: null },
    }] }))
    expect(trendProps.points).toEqual([{
      bucket: '2026-11-01', spend: 10, revenue: 30, purchases: null, roas: 3, cpa: null,
      previous: { spend: 8, revenue: 16, purchases: null, roas: 2, cpa: null },
    }])
  })

  test('Meta frequency is a card through the definitions table', async () => {
    ;(readMetaMarts as Mock).mockResolvedValue([{ reach: '5000', Frequency: '2.5' }])
    await show(tab())
    const card = screen.getByText('Frequency', { selector: 'p.uppercase' }).closest('div.rounded-lg') as HTMLElement
    expect(within(card).getByText('2.50x', { selector: 'p.text-3xl' })).toBeInTheDocument()
  })
})
