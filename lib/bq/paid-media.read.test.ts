import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
vi.mock('@/lib/bq/client', () => ({ martRef: (t: string) => t, bqRows: vi.fn() }))

import { bqRows } from '@/lib/bq/client'
import {
  readDeliveryBreakdown,
  readDeliveryDaily,
  readChannelFreshThrough,
  readFirstDate,
  readGeo,
  readOutcomesBreakdown,
  readOutcomesDaily,
  readShopDaily,
  readShopFreshThrough,
  readSpendMirrorDaily,
} from './paid-media'

const span = { start: '2026-10-01', end: '2026-10-31' }
const empty = { start: '2026-10-02', end: '2026-10-01' }
const sql = () => vi.mocked(bqRows).mock.calls.at(-1)![0] as string
const params = () => vi.mocked(bqRows).mock.calls.at(-1)![1]

beforeEach(() => {
  vi.mocked(bqRows).mockReset()
  vi.mocked(bqRows).mockResolvedValue([])
})

describe('delivery reads', () => {
  test('drill_is_scoped_to_accounts', async () => {
    await readDeliveryBreakdown(['111'], 'meta', span, 'ad_set', { campaignId: '999' })
    expect(sql()).toContain('account_id IN UNNEST(@accounts)')
    expect(sql()).toContain('campaign_id = @campaign')
    expect(sql()).not.toContain('999')
    expect(sql()).not.toContain('111')
    expect(params()).toMatchObject({ accounts: ['111'], campaign: '999', channel: 'meta', start: '2026-10-01', end: '2026-10-31' })
  })
  test('the ad set drill is added only when given', async () => {
    await readDeliveryBreakdown(['111'], 'meta', span, 'ad', {})
    expect(sql()).not.toContain('@campaign')
    expect(sql()).not.toContain('@adset')
    await readDeliveryBreakdown(['111'], 'meta', span, 'ad', { adSetId: '5' })
    expect(sql()).toContain('ad_set_id = @adset')
    expect(params()).toMatchObject({ adset: '5' })
  })
  test('empty_accounts_skip_bigquery', async () => {
    expect(await readDeliveryDaily([], span)).toEqual([])
    expect(await readDeliveryBreakdown([], 'meta', span, 'ad', {})).toEqual([])
    expect(await readGeo([], 'meta', span)).toEqual([])
    expect(bqRows).not.toHaveBeenCalled()
  })
  test('an empty span skips bigquery', async () => {
    expect(await readDeliveryDaily(['111'], empty)).toEqual([])
    expect(await readShopDaily('triple_whale', 's', empty)).toEqual([])
    expect(bqRows).not.toHaveBeenCalled()
  })
  test('nulls_survive and numerics are coerced', async () => {
    vi.mocked(bqRows).mockResolvedValue([
      { event_date: '2026-10-01', channel: 'google-ads', currency: 'USD', spend: '12.5', impressions: 10, clicks: { toString: () => '3' }, link_clicks: null, landing_page_views: null, add_to_cart: null, checkouts: null, platform_purchases: '2', platform_revenue: 0 },
    ])
    const [row] = await readDeliveryDaily(['111'], span)
    expect(row).toMatchObject({ date: '2026-10-01', channel: 'google-ads', spend: 12.5, impressions: 10, clicks: 3, linkClicks: null, landingPageViews: null, addToCart: null, checkouts: null, platformPurchases: 2, platformRevenue: 0, currency: 'USD' })
  })
  test('level_picks_columns', async () => {
    vi.mocked(bqRows).mockResolvedValue([{ key: 'ad1', name: 'Ad One', channel: 'meta', currency: 'USD', spend: 1 }])
    const rows = await readDeliveryBreakdown(['111'], 'meta', span, 'ad', {})
    expect(sql()).toMatch(/group by[^]*ad_id/i)
    expect(sql()).toContain('ad_name')
    expect(rows[0]).toMatchObject({ key: 'ad1', name: 'Ad One' })
    await readDeliveryBreakdown(['111'], 'meta', span, 'campaign', {})
    expect(sql()).toContain('campaign_id')
    expect(sql()).not.toMatch(/ad_set_id/)
  })
})

describe('null keys', () => {
  test('a delivery row with key null has no key but keeps its name', async () => {
    vi.mocked(bqRows).mockResolvedValue([{ key: null, name: '(campaign level)', channel: 'google-ads', spend: 1 }])
    const [row] = await readDeliveryBreakdown(['111'], 'google-ads', span, 'ad', {})
    expect(row.key).toBeUndefined()
    expect(row.name).toBe('(campaign level)')
    expect('key' in row).toBe(false)
  })
  test('an outcome row with key null has no key', async () => {
    vi.mocked(bqRows).mockResolvedValue([{ key: null, channel: 'meta', revenue: 1 }])
    const [row] = await readOutcomesBreakdown('platform', { shopId: null, accounts: ['111'] }, 'meta', span, 'ad', {})
    expect(row.key).toBeUndefined()
    expect('key' in row).toBe(false)
  })
})

describe('outcome reads', () => {
  const keys = { shopId: 'shop1', accounts: ['111'] }
  test('outcome_source_filter', async () => {
    await readOutcomesDaily('triple_whale', keys, span)
    expect(sql()).toContain('source = @source')
    expect(sql()).toContain('shop_id = @shop')
    expect(sql()).not.toContain('UNNEST')
    expect(params()).toMatchObject({ source: 'triple_whale', shop: 'shop1' })
    await readOutcomesDaily('platform', keys, span)
    expect(sql()).toContain('account_id IN UNNEST(@accounts)')
    expect(sql()).not.toContain('@shop')
    expect(params()).toMatchObject({ source: 'platform', accounts: ['111'] })
  })
  test('a Triple Whale read with no shop, or a platform read with no accounts, skips bigquery', async () => {
    expect(await readOutcomesDaily('triple_whale', { shopId: null, accounts: ['111'] }, span)).toEqual([])
    expect(await readOutcomesDaily('platform', { shopId: 's', accounts: [] }, span)).toEqual([])
    expect(bqRows).not.toHaveBeenCalled()
  })
  test('breakdown has key only, scoped, with drill', async () => {
    vi.mocked(bqRows).mockResolvedValue([{ key: 'c1', channel: 'meta', revenue: '5', purchases: 1, new_customer_revenue: null, new_customer_purchases: '2' }])
    const rows = await readOutcomesBreakdown('platform', keys, 'meta', span, 'ad_set', { campaignId: '999' })
    expect(sql()).toContain('account_id IN UNNEST(@accounts)')
    expect(sql()).toContain('campaign_id = @campaign')
    expect(sql()).not.toContain('999')
    expect(rows).toEqual([{ channel: 'meta', key: 'c1', revenue: 5, purchases: 1, ncRevenue: null, ncPurchases: 2 }])
  })
})

describe('other reads', () => {
  test('shop daily and spend mirror filter by shop', async () => {
    vi.mocked(bqRows).mockResolvedValue([{ event_date: '2026-10-01', total_sales: '9', orders: 2, new_customers: null, returning_customers: 1, sessions: 7, currency: 'USD' }])
    const rows = await readShopDaily('triple_whale', 'shop1', span)
    expect(sql()).toContain('mart_shop_daily')
    expect(sql()).toContain('shop_id = @shop')
    expect(rows[0]).toEqual({ date: '2026-10-01', totalSales: 9, orders: 2, newCustomers: null, returningCustomers: 1, sessions: 7, currency: 'USD' })
    vi.mocked(bqRows).mockResolvedValue([{ event_date: '2026-10-01', channel: 'tiktok', spend: '4' }])
    expect(await readSpendMirrorDaily('shop1', span)).toEqual([{ date: '2026-10-01', channel: 'tiktok', spend: 4 }])
    expect(sql()).toContain('mart_tw_spend_daily')
  })
  test('geo maps country_code to country', async () => {
    vi.mocked(bqRows).mockResolvedValue([{ country_code: 'US', spend: 1, impressions: 2, clicks: null, platform_purchases: 3, platform_revenue: 4 }])
    expect(await readGeo(['111'], 'meta', span)).toEqual([{ country: 'US', spend: 1, impressions: 2, clicks: null, platformPurchases: 3, platformRevenue: 4 }])
    expect(sql()).toContain('account_id IN UNNEST(@accounts)')
  })
  test('readFirstDate picks the table filter by mart', async () => {
    vi.mocked(bqRows).mockResolvedValue([{ d: '2024-11-01' }])
    expect(await readFirstDate('mart_paid_channel_daily', ['111'])).toBe('2024-11-01')
    expect(sql()).toContain('account_id IN UNNEST(@keys)')
    expect(params()).toEqual({ keys: ['111'] })
    await readFirstDate('mart_shop_daily', ['s'])
    expect(sql()).toContain('shop_id IN UNNEST(@keys)')
    vi.mocked(bqRows).mockResolvedValue([{ d: null }])
    expect(await readFirstDate('mart_tw_spend_daily', ['s'])).toBeNull()
    vi.mocked(bqRows).mockClear()
    expect(await readFirstDate('mart_shop_daily', [])).toBeNull()
    expect(bqRows).not.toHaveBeenCalled()
  })
  test('readFirstDate is the latest of the keys\' own first dates, so history holds for every account read', async () => {
    await readFirstDate('mart_paid_channel_daily', ['111', '222'])
    expect(sql().replace(/\s+/g, ' ')).toMatch(/select cast\(max\(first\) as string\) as d from \(select min\(event_date\) as first from mart_paid_channel_daily where account_id IN UNNEST\(@keys\) group by account_id\)/)
    expect(sql()).not.toMatch(/111|222/)
  })
  test('readShopFreshThrough: the newest day for this shop only, by bound param', async () => {
    vi.mocked(bqRows).mockResolvedValue([{ d: '2026-11-29' }])
    expect(await readShopFreshThrough('s')).toBe('2026-11-29')
    expect(sql()).toContain('from mart_shop_daily where shop_id = @shopId')
    expect(params()).toEqual({ shopId: 's' })
    vi.mocked(bqRows).mockResolvedValue([{ d: null }])
    expect(await readShopFreshThrough('s')).toBeNull()
  })
  test('readChannelFreshThrough: the newest day per channel for the given accounts only, by bound params', async () => {
    vi.mocked(bqRows).mockResolvedValue([{ channel: 'meta', d: '2026-11-29' }, { channel: 'google-ads', d: '2026-11-30' }, { channel: 'snapchat', d: null }])
    expect(await readChannelFreshThrough('mart_paid_channel_daily', ['111', '222'])).toEqual({ meta: '2026-11-29', 'google-ads': '2026-11-30' })
    expect(sql().replace(/\s+/g, ' ')).toContain('select channel, cast(max(event_date) as string) as d from mart_paid_channel_daily where account_id IN UNNEST(@accounts) group by channel')
    expect(params()).toEqual({ accounts: ['111', '222'] })
    await readChannelFreshThrough('mart_paid_geo_daily', ['111'])
    expect(sql()).toContain('from mart_paid_geo_daily')
    vi.mocked(bqRows).mockClear()
    expect(await readChannelFreshThrough('mart_paid_channel_daily', [])).toEqual({})
    expect(bqRows).not.toHaveBeenCalled()
  })
})
