import { cached } from '@/lib/cache'
import type { PaidMediaChannel } from '@/lib/db/schema'
import { isEmptySpan, type Span } from '@/lib/paid-media/v2/ranges'
import type { Parts } from '@/lib/paid-media/v2/metrics'
import { bqRows, martRef } from './client'

export type Level = 'campaign' | 'ad_set' | 'ad'
export interface Drill { campaignId?: string; adSetId?: string }
export type PaidMart =
  | 'mart_paid_channel_daily'
  | 'mart_paid_geo_daily'
  | 'mart_paid_outcomes_daily'
  | 'mart_shop_daily'
  | 'mart_tw_spend_daily'

export interface DeliveryRow
  extends Pick<Parts, 'spend' | 'impressions' | 'clicks' | 'linkClicks' | 'landingPageViews' | 'addToCart' | 'checkouts' | 'platformPurchases' | 'platformRevenue'> {
  date?: string
  channel: string
  key?: string
  name?: string
  currency: string | null
}
export interface OutcomeRow extends Pick<Parts, 'purchases' | 'revenue' | 'ncPurchases' | 'ncRevenue'> {
  date?: string
  channel: string
  key?: string
}
export interface ShopRow {
  date: string
  totalSales: number | null
  orders: number | null
  newCustomers: number | null
  returningCustomers: number | null
  sessions: number | null
  currency: string | null
}
export interface SpendMirrorRow { date: string; channel: string; spend: number | null }
export interface GeoRow {
  country: string | null
  spend: number | null
  impressions: number | null
  clicks: number | null
  platformPurchases: number | null
  platformRevenue: number | null
}

type Row = Record<string, unknown>
type Keys = { shopId: string | null; accounts: string[] }

/** BigQuery numerics arrive as numbers, numeric strings or Big objects. A null or unparseable value stays null. */
function num(v: unknown): number | null {
  if (v === null || v === undefined) return null
  const n = typeof v === 'number' ? v : Number(String(v))
  return Number.isFinite(n) ? n : null
}
const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v))

const LEVEL_COLS: Record<Level, { id: string; name: string }> = {
  campaign: { id: 'campaign_id', name: 'campaign_name' },
  ad_set: { id: 'ad_set_id', name: 'ad_set_name' },
  ad: { id: 'ad_id', name: 'ad_name' },
}

/** Only the fixed column names above and `@params` reach the SQL text. */
function drillSql(drill: Drill, params: Record<string, string | string[]>): string {
  let out = ''
  if (drill.campaignId) {
    out += ' and campaign_id = @campaign'
    params.campaign = drill.campaignId
  }
  if (drill.adSetId) {
    out += ' and ad_set_id = @adset'
    params.adset = drill.adSetId
  }
  return out
}

const DELIVERY_SUMS = `sum(spend) as spend, sum(impressions) as impressions, sum(clicks) as clicks,
  sum(link_clicks) as link_clicks, sum(landing_page_views) as landing_page_views, sum(add_to_cart) as add_to_cart,
  sum(checkouts) as checkouts, sum(platform_purchases) as platform_purchases, sum(platform_revenue) as platform_revenue,
  if(count(distinct currency) = 1, any_value(currency), null) as currency`

function deliveryRow(r: Row): DeliveryRow {
  const out: DeliveryRow = {
    channel: String(r.channel),
    spend: num(r.spend),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    linkClicks: num(r.link_clicks),
    landingPageViews: num(r.landing_page_views),
    addToCart: num(r.add_to_cart),
    checkouts: num(r.checkouts),
    platformPurchases: num(r.platform_purchases),
    platformRevenue: num(r.platform_revenue),
    currency: str(r.currency),
  }
  if (r.event_date !== undefined) out.date = String(r.event_date)
  // A SQL NULL key (PMax remainder rows, Triple Whale rows without an ad set or ad) leaves key absent; name is
  // independent, so the PMax remainder keeps its '(campaign level)' label.
  if (r.key !== null && r.key !== undefined) out.key = String(r.key)
  if (r.name !== null && r.name !== undefined) out.name = String(r.name)
  return out
}

function outcomeRow(r: Row): OutcomeRow {
  const out: OutcomeRow = {
    channel: String(r.channel),
    revenue: num(r.revenue),
    purchases: num(r.purchases),
    ncRevenue: num(r.new_customer_revenue),
    ncPurchases: num(r.new_customer_purchases),
  }
  if (r.event_date !== undefined) out.date = String(r.event_date)
  if (r.key !== null && r.key !== undefined) out.key = String(r.key)
  return out
}

const spanTags = ([, , span]: unknown[]) => {
  const s = span as Span | undefined
  return s ? { dateRange: `${s.start},${s.end}` } : {}
}

async function deliveryDailyImpl(accounts: string[], span: Span): Promise<DeliveryRow[]> {
  if (!accounts.length || isEmptySpan(span)) return []
  const rows = await bqRows(
    `select cast(event_date as string) as event_date, channel, ${DELIVERY_SUMS}
from ${martRef('mart_paid_channel_daily')}
where account_id IN UNNEST(@accounts) and event_date between date(@start) and date(@end)
group by event_date, channel order by event_date, channel`,
    { accounts, start: span.start, end: span.end },
  )
  return rows.map(deliveryRow)
}
const deliveryDailyCached = cached('bigquery', 'paidMediaDeliveryDaily', deliveryDailyImpl, {
  ttlSeconds: 3600,
  version: 'v1',
  extractTags: ([, span]) => spanTags([0, 0, span]),
})
export function readDeliveryDaily(accounts: string[], span: Span): Promise<DeliveryRow[]> {
  return deliveryDailyCached(accounts, span)
}

async function deliveryBreakdownImpl(accounts: string[], channel: PaidMediaChannel, span: Span, level: Level, drill: Drill): Promise<DeliveryRow[]> {
  if (!accounts.length || isEmptySpan(span)) return []
  const { id, name } = LEVEL_COLS[level]
  const params: Record<string, string | string[]> = { accounts, channel, start: span.start, end: span.end }
  const where = drillSql(drill, params)
  const rows = await bqRows(
    `select ${id} as key, any_value(${name}) as name, channel, ${DELIVERY_SUMS}
from ${martRef('mart_paid_channel_daily')}
where account_id IN UNNEST(@accounts) and channel = @channel
  and event_date between date(@start) and date(@end)${where}
group by ${id}, channel order by sum(spend) desc`,
    params,
  )
  return rows.map(deliveryRow)
}
const deliveryBreakdownCached = cached('bigquery', 'paidMediaDeliveryBreakdown', deliveryBreakdownImpl, {
  ttlSeconds: 3600,
  version: 'v1',
  extractTags: ([, channel, span]) => ({ channel: channel as string, ...spanTags([0, 0, span]) }),
})
export function readDeliveryBreakdown(accounts: string[], channel: PaidMediaChannel, span: Span, level: Level, drill: Drill): Promise<DeliveryRow[]> {
  return deliveryBreakdownCached(accounts, channel, span, level, drill)
}

/** Triple Whale outcomes are keyed by shop, platform outcomes by account. Null when the source has no key to read by. */
function outcomeScope(source: 'triple_whale' | 'platform', keys: Keys, params: Record<string, string | string[]>): string | null {
  params.source = source
  if (source === 'triple_whale') {
    if (!keys.shopId) return null
    params.shop = keys.shopId
    return 'source = @source and shop_id = @shop'
  }
  if (!keys.accounts.length) return null
  params.accounts = keys.accounts
  return 'source = @source and account_id IN UNNEST(@accounts)'
}

const OUTCOME_SUMS = `sum(revenue) as revenue, sum(purchases) as purchases,
  sum(new_customer_revenue) as new_customer_revenue, sum(new_customer_purchases) as new_customer_purchases`

async function outcomesDailyImpl(source: 'triple_whale' | 'platform', keys: Keys, span: Span): Promise<OutcomeRow[]> {
  if (isEmptySpan(span)) return []
  const params: Record<string, string | string[]> = { start: span.start, end: span.end }
  const scope = outcomeScope(source, keys, params)
  if (!scope) return []
  const rows = await bqRows(
    `select cast(event_date as string) as event_date, channel, ${OUTCOME_SUMS}
from ${martRef('mart_paid_outcomes_daily')}
where ${scope} and event_date between date(@start) and date(@end)
group by event_date, channel order by event_date, channel`,
    params,
  )
  return rows.map(outcomeRow)
}
const outcomesDailyCached = cached('bigquery', 'paidMediaOutcomesDaily', outcomesDailyImpl, {
  ttlSeconds: 3600,
  version: 'v1',
  extractTags: ([source, , span]) => ({ source: source as string, ...spanTags([0, 0, span]) }),
})
export function readOutcomesDaily(source: 'triple_whale' | 'platform', keys: Keys, span: Span): Promise<OutcomeRow[]> {
  return outcomesDailyCached(source, keys, span)
}

async function outcomesBreakdownImpl(source: 'triple_whale' | 'platform', keys: Keys, channel: PaidMediaChannel, span: Span, level: Level, drill: Drill): Promise<OutcomeRow[]> {
  if (isEmptySpan(span)) return []
  const params: Record<string, string | string[]> = { channel, start: span.start, end: span.end }
  const scope = outcomeScope(source, keys, params)
  if (!scope) return []
  const { id } = LEVEL_COLS[level]
  const where = drillSql(drill, params)
  const rows = await bqRows(
    `select ${id} as key, channel, ${OUTCOME_SUMS}
from ${martRef('mart_paid_outcomes_daily')}
where ${scope} and channel = @channel and event_date between date(@start) and date(@end)${where}
group by ${id}, channel`,
    params,
  )
  return rows.map(outcomeRow)
}
const outcomesBreakdownCached = cached('bigquery', 'paidMediaOutcomesBreakdown', outcomesBreakdownImpl, {
  ttlSeconds: 3600,
  version: 'v1',
  extractTags: ([source, , channel, span]) => ({ source: source as string, channel: channel as string, ...spanTags([0, 0, span]) }),
})
export function readOutcomesBreakdown(source: 'triple_whale' | 'platform', keys: Keys, channel: PaidMediaChannel, span: Span, level: Level, drill: Drill): Promise<OutcomeRow[]> {
  return outcomesBreakdownCached(source, keys, channel, span, level, drill)
}

async function shopDailyImpl(source: 'triple_whale', shopId: string, span: Span): Promise<ShopRow[]> {
  if (!shopId || isEmptySpan(span)) return []
  const rows = await bqRows(
    `select cast(event_date as string) as event_date, currency, total_sales, orders, new_customers, returning_customers, sessions
from ${martRef('mart_shop_daily')}
where source = @source and shop_id = @shop and event_date between date(@start) and date(@end)
order by event_date`,
    { source, shop: shopId, start: span.start, end: span.end },
  )
  return rows.map((r) => ({
    date: String(r.event_date),
    totalSales: num(r.total_sales),
    orders: num(r.orders),
    newCustomers: num(r.new_customers),
    returningCustomers: num(r.returning_customers),
    sessions: num(r.sessions),
    currency: str(r.currency),
  }))
}
const shopDailyCached = cached('bigquery', 'paidMediaShopDaily', shopDailyImpl, {
  ttlSeconds: 3600,
  version: 'v1',
  extractTags: ([, , span]) => spanTags([0, 0, span]),
})
export function readShopDaily(source: 'triple_whale', shopId: string, span: Span): Promise<ShopRow[]> {
  return shopDailyCached(source, shopId, span)
}

async function spendMirrorImpl(shopId: string, span: Span): Promise<SpendMirrorRow[]> {
  if (!shopId || isEmptySpan(span)) return []
  const rows = await bqRows(
    `select cast(event_date as string) as event_date, channel, sum(spend) as spend
from ${martRef('mart_tw_spend_daily')}
where shop_id = @shop and event_date between date(@start) and date(@end)
group by event_date, channel order by event_date, channel`,
    { shop: shopId, start: span.start, end: span.end },
  )
  return rows.map((r) => ({ date: String(r.event_date), channel: String(r.channel), spend: num(r.spend) }))
}
const spendMirrorCached = cached('bigquery', 'paidMediaSpendMirrorDaily', spendMirrorImpl, {
  ttlSeconds: 3600,
  version: 'v1',
  extractTags: ([, span]) => spanTags([0, 0, span]),
})
export function readSpendMirrorDaily(shopId: string, span: Span): Promise<SpendMirrorRow[]> {
  return spendMirrorCached(shopId, span)
}

async function geoImpl(accounts: string[], channel: PaidMediaChannel, span: Span): Promise<GeoRow[]> {
  if (!accounts.length || isEmptySpan(span)) return []
  const rows = await bqRows(
    `select country_code, sum(spend) as spend, sum(impressions) as impressions, sum(clicks) as clicks,
  sum(platform_purchases) as platform_purchases, sum(platform_revenue) as platform_revenue
from ${martRef('mart_paid_geo_daily')}
where account_id IN UNNEST(@accounts) and channel = @channel and event_date between date(@start) and date(@end)
group by country_code order by sum(spend) desc`,
    { accounts, channel, start: span.start, end: span.end },
  )
  return rows.map((r) => ({
    country: str(r.country_code),
    spend: num(r.spend),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    platformPurchases: num(r.platform_purchases),
    platformRevenue: num(r.platform_revenue),
  }))
}
const geoCached = cached('bigquery', 'paidMediaGeo', geoImpl, {
  ttlSeconds: 3600,
  version: 'v1',
  extractTags: ([, channel, span]) => ({ channel: channel as string, ...spanTags([0, 0, span]) }),
})
export function readGeo(accounts: string[], channel: PaidMediaChannel, span: Span): Promise<GeoRow[]> {
  return geoCached(accounts, channel, span)
}

/** Each mart is keyed by account (the paid marts) or by shop (the Triple Whale ones). */
const KEY_COLUMN: Record<PaidMart, 'account_id' | 'shop_id'> = {
  mart_paid_channel_daily: 'account_id',
  mart_paid_geo_daily: 'account_id',
  mart_paid_outcomes_daily: 'account_id',
  mart_shop_daily: 'shop_id',
  mart_tw_spend_daily: 'shop_id',
}

/**
 * The first day history holds for EVERY key read: the latest of the keys' own first dates. A comparison span that
 * starts earlier would sum some accounts and miss others, so it is blocked from that date (pilot: "History starts").
 */
async function firstDateImpl(table: PaidMart, keys: string[]): Promise<string | null> {
  if (!keys.length) return null
  const key = KEY_COLUMN[table]
  const rows = await bqRows(
    `select cast(max(first) as string) as d from (select min(event_date) as first from ${martRef(table)} where ${key} IN UNNEST(@keys) group by ${key})`,
    { keys },
  )
  return str(rows[0]?.d)
}
const firstDateCached = cached('bigquery', 'paidMediaFirstDate', firstDateImpl, {
  ttlSeconds: 3600,
  version: 'v2',
  extractTags: ([table]) => ({ table: table as string }),
})
export function readFirstDate(table: PaidMart, keys: string[]): Promise<string | null> {
  return firstDateCached(table, keys)
}

/** The account-keyed marts that report freshness per channel. */
export type ChannelFreshMart = 'mart_paid_channel_daily' | 'mart_paid_geo_daily'

/**
 * The newest day each channel holds for these accounts, so one connector missing a night shows on its own pages
 * rather than hiding behind another's. A channel with no rows is absent.
 */
async function channelFreshImpl(table: ChannelFreshMart, accounts: string[]): Promise<Partial<Record<string, string>>> {
  if (!accounts.length) return {}
  const rows = await bqRows(
    `select channel, cast(max(event_date) as string) as d from ${martRef(table)} where account_id IN UNNEST(@accounts) group by channel`,
    { accounts },
  )
  const out: Partial<Record<string, string>> = {}
  for (const r of rows) {
    const d = str(r.d)
    if (d !== null) out[String(r.channel)] = d
  }
  return out
}
const channelFreshCached = cached('bigquery', 'paidMediaChannelFresh', channelFreshImpl, {
  ttlSeconds: 3600,
  version: 'v1',
  extractTags: ([table]) => ({ table: table as string }),
})
export function readChannelFreshThrough(table: ChannelFreshMart, accounts: string[]): Promise<Partial<Record<string, string>>> {
  return channelFreshCached(table, accounts)
}

/** The newest day `mart_shop_daily` holds for this shop, so a shop whose pull failed is not hidden behind the others. */
async function shopFreshImpl(shopId: string): Promise<string | null> {
  const rows = await bqRows(
    `select cast(max(event_date) as string) as d from ${martRef('mart_shop_daily')} where shop_id = @shopId`,
    { shopId },
  )
  return str(rows[0]?.d)
}
const shopFreshCached = cached('bigquery', 'paidMediaShopFresh', shopFreshImpl, { ttlSeconds: 3600, version: 'v1' })
export function readShopFreshThrough(shopId: string): Promise<string | null> {
  return shopFreshCached(shopId)
}
