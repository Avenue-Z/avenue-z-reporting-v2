// Metric maths and the one definitions table (pilot P3). Ratios are always computed from summed
// parts over the range, never averaged from daily ratios. A missing number is null, never 0.

export interface Parts {
  spend: number | null
  impressions: number | null
  clicks: number | null
  linkClicks: number | null
  landingPageViews: number | null
  addToCart: number | null
  checkouts: number | null
  purchases: number | null
  revenue: number | null
  ncPurchases: number | null
  ncRevenue: number | null
  platformPurchases: number | null
  platformRevenue: number | null
}

export const EMPTY_PARTS: Parts = {
  spend: null,
  impressions: null,
  clicks: null,
  linkClicks: null,
  landingPageViews: null,
  addToCart: null,
  checkouts: null,
  purchases: null,
  revenue: null,
  ncPurchases: null,
  ncRevenue: null,
  platformPurchases: null,
  platformRevenue: null,
}

const PART_KEYS = Object.keys(EMPTY_PARTS) as (keyof Parts)[]

/** Per field: null only if every row is null. */
export function sumParts(rows: readonly Parts[]): Parts {
  const out: Parts = { ...EMPTY_PARTS }
  for (const key of PART_KEYS) {
    let sum: number | null = null
    for (const row of rows) {
      const v = row[key]
      if (v !== null) sum = (sum ?? 0) + v
    }
    out[key] = sum
  }
  return out
}

/** num / den * scale; null on a null or zero denominator, a null numerator, or a non-finite result. */
export function ratio(num: number | null, den: number | null, scale = 1): number | null {
  if (num === null || den === null || den === 0) return null
  const v = (num / den) * scale
  return Number.isFinite(v) ? v : null
}

export type MetricId =
  | 'spend' | 'revenue' | 'purchases' | 'roas' | 'cpa' | 'nc_cpa' | 'nc_roas' | 'mer' | 'aov'
  | 'new_customers' | 'impressions' | 'reach' | 'cpm' | 'clicks' | 'ctr' | 'cpc' | 'landing_page_views'
  | 'add_to_cart' | 'checkouts' | 'cvr' | 'platform_purchases' | 'platform_revenue' | 'frequency'

export interface MetricExtra {
  shopSales?: number | null
  totalSpend?: number | null
  newCustomers?: number | null
  sessions?: number | null
  orders?: number | null
  reach?: number | null
  frequency?: number | null
}

export function metricValue(
  id: MetricId,
  p: Parts,
  extra: MetricExtra = {},
  page: 'summary' | 'channel' = 'channel',
): number | null {
  switch (id) {
    case 'spend': return p.spend
    case 'revenue': return p.revenue
    case 'purchases': return p.purchases
    case 'roas': return ratio(p.revenue, p.spend)
    case 'cpa': return ratio(p.spend, p.purchases)
    case 'nc_cpa': return ratio(p.spend, p.ncPurchases)
    case 'nc_roas': return ratio(p.ncRevenue, p.spend)
    case 'mer': return ratio(extra.shopSales ?? null, extra.totalSpend ?? null)
    case 'aov': return ratio(p.revenue, p.purchases)
    case 'new_customers': return extra.newCustomers ?? null
    case 'impressions': return p.impressions
    case 'reach': return extra.reach ?? null
    case 'frequency': return extra.frequency ?? null
    case 'cpm': return ratio(p.spend, p.impressions, 1000)
    case 'clicks': return p.clicks
    case 'ctr': return ratio(p.clicks, p.impressions)
    case 'cpc': return ratio(p.spend, p.clicks)
    case 'landing_page_views': return p.landingPageViews
    case 'add_to_cart': return p.addToCart
    case 'checkouts': return p.checkouts
    case 'cvr':
      return page === 'summary'
        ? ratio(extra.orders ?? null, extra.sessions ?? null)
        : ratio(p.purchases, p.landingPageViews)
    case 'platform_purchases': return p.platformPurchases
    case 'platform_revenue': return p.platformRevenue
  }
}

export interface MetricDef {
  id: MetricId
  label: string
  formula: string
  source: string
  format: 'money' | 'number' | 'ratio' | 'percent'
  lowerIsBetter: boolean
}

export const METRIC_DEFINITIONS: Record<MetricId, MetricDef> = {
  spend: { id: 'spend', label: 'Spend', formula: 'Sum of platform spend', source: 'Platform', format: 'money', lowerIsBetter: false },
  revenue: { id: 'revenue', label: 'Revenue', formula: 'Triple Attribution revenue', source: 'Triple Whale', format: 'money', lowerIsBetter: false },
  purchases: { id: 'purchases', label: 'Purchases', formula: 'Triple Attribution orders', source: 'Triple Whale', format: 'number', lowerIsBetter: false },
  roas: { id: 'roas', label: 'ROAS', formula: 'Revenue ÷ spend', source: 'Both', format: 'ratio', lowerIsBetter: false },
  cpa: { id: 'cpa', label: 'CPA', formula: 'Spend ÷ purchases', source: 'Both', format: 'money', lowerIsBetter: true },
  nc_cpa: { id: 'nc_cpa', label: 'New-customer CPA', formula: 'Spend ÷ new-customer purchases', source: 'Both', format: 'money', lowerIsBetter: true },
  nc_roas: { id: 'nc_roas', label: 'New-customer ROAS', formula: 'New-customer revenue ÷ spend', source: 'Both', format: 'ratio', lowerIsBetter: false },
  mer: { id: 'mer', label: 'MER', formula: 'Shop total sales ÷ total paid spend (all channels)', source: 'Triple Whale shop + platforms', format: 'ratio', lowerIsBetter: false },
  aov: { id: 'aov', label: 'AOV', formula: 'Executive Summary: shop total sales ÷ orders. Channel tabs: revenue ÷ purchases', source: 'Triple Whale', format: 'money', lowerIsBetter: false },
  new_customers: { id: 'new_customers', label: 'New customers', formula: 'Shop new customers, from the store data (not attributed to ads)', source: 'Triple Whale shop totals', format: 'number', lowerIsBetter: false },
  impressions: { id: 'impressions', label: 'Impressions', formula: 'Sum of platform impressions', source: 'Platform', format: 'number', lowerIsBetter: false },
  reach: { id: 'reach', label: 'Reach', formula: 'Meta reach for the selected preset range; not additive', source: 'Platform', format: 'number', lowerIsBetter: false },
  frequency: { id: 'frequency', label: 'Frequency', formula: 'Impressions ÷ reach (Meta, preset ranges only)', source: 'Platform', format: 'ratio', lowerIsBetter: false },
  cpm: { id: 'cpm', label: 'CPM', formula: 'Spend ÷ impressions × 1000', source: 'Platform', format: 'money', lowerIsBetter: true },
  clicks: { id: 'clicks', label: 'Clicks', formula: 'Sum of platform clicks', source: 'Platform', format: 'number', lowerIsBetter: false },
  ctr: { id: 'ctr', label: 'CTR', formula: 'Clicks ÷ impressions', source: 'Platform', format: 'percent', lowerIsBetter: false },
  cpc: { id: 'cpc', label: 'CPC', formula: 'Spend ÷ clicks', source: 'Platform', format: 'money', lowerIsBetter: true },
  landing_page_views: { id: 'landing_page_views', label: 'Landing page views', formula: 'Sum of platform landing page views', source: 'Platform', format: 'number', lowerIsBetter: false },
  add_to_cart: { id: 'add_to_cart', label: 'Add to cart', formula: 'Sum of platform add-to-cart events', source: 'Platform', format: 'number', lowerIsBetter: false },
  checkouts: { id: 'checkouts', label: 'Checkouts', formula: 'Sum of platform checkouts initiated', source: 'Platform', format: 'number', lowerIsBetter: false },
  cvr: { id: 'cvr', label: 'CVR', formula: 'Purchases ÷ landing page views (channel tabs); orders ÷ sessions (Executive Summary)', source: 'Both', format: 'percent', lowerIsBetter: false },
  platform_purchases: { id: 'platform_purchases', label: 'Platform-reported purchases', formula: 'Sum of platform-reported purchases (secondary figure)', source: 'Platform', format: 'number', lowerIsBetter: false },
  platform_revenue: { id: 'platform_revenue', label: 'Platform-reported revenue', formula: 'Sum of platform-reported purchase revenue (secondary figure)', source: 'Platform', format: 'money', lowerIsBetter: false },
}
