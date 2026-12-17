import { describe, expect, it } from 'vitest'
import {
  EMPTY_PARTS,
  METRIC_DEFINITIONS,
  metricValue,
  ratio,
  sumParts,
  type MetricId,
  type Parts,
} from './metrics'

const parts = (o: Partial<Parts>): Parts => ({ ...EMPTY_PARTS, ...o })

describe('sumParts', () => {
  it('adds fields and keeps null only where every row is null', () => {
    const out = sumParts([parts({ spend: 10 }), parts({ spend: 5 })])
    expect(out.spend).toBe(15)
    expect(out.linkClicks).toBeNull()
  })
  it('treats a null beside a number as the number', () => {
    expect(sumParts([parts({ spend: 10 }), parts({ spend: null })]).spend).toBe(10)
  })
  it('an empty list is all null', () => {
    expect(sumParts([])).toEqual(EMPTY_PARTS)
  })
})

describe('ratio', () => {
  it('is null on a zero or null denominator or null numerator', () => {
    expect(ratio(50, 0)).toBeNull()
    expect(ratio(50, null)).toBeNull()
    expect(ratio(null, 5)).toBeNull()
  })
  it('applies the scale', () => {
    expect(ratio(5, 1000, 1000)).toBe(5)
  })
  it('never returns NaN or Infinity', () => {
    expect(ratio(Infinity, 1)).toBeNull()
    expect(ratio(NaN, 1)).toBeNull()
  })
})

describe('metricValue', () => {
  it('CPA is null when purchases are 0', () => {
    expect(metricValue('cpa', parts({ spend: 100, purchases: 0 }))).toBeNull()
  })
  it('ROAS is computed from summed parts, not the mean of daily ratios', () => {
    const total = sumParts([parts({ spend: 10, revenue: 100 }), parts({ spend: 90, revenue: 300 })])
    expect(metricValue('roas', total)).toBe(4)
  })
  it('CTR, CPC and CPM', () => {
    const p = parts({ spend: 50, clicks: 100, impressions: 10000 })
    expect(metricValue('ctr', p)).toBe(0.01)
    expect(metricValue('cpc', p)).toBe(0.5)
    expect(metricValue('cpm', p)).toBe(5)
  })
  it('new-customer CPA and ROAS, AOV', () => {
    const p = parts({ spend: 100, ncPurchases: 4, ncRevenue: 300, revenue: 500, purchases: 10 })
    expect(metricValue('nc_cpa', p)).toBe(25)
    expect(metricValue('nc_roas', p)).toBe(3)
    expect(metricValue('aov', p)).toBe(50)
  })
  it('MER is shop sales over total spend', () => {
    expect(metricValue('mer', EMPTY_PARTS, { shopSales: 900, totalSpend: 300 })).toBe(3)
    expect(metricValue('mer', EMPTY_PARTS, { shopSales: 900 })).toBeNull()
  })
  it('CVR depends on the page', () => {
    const p = parts({ purchases: 5, landingPageViews: 100 })
    expect(metricValue('cvr', p, { orders: 20, sessions: 400 }, 'channel')).toBe(0.05)
    expect(metricValue('cvr', p, { orders: 20, sessions: 400 }, 'summary')).toBe(0.05)
    expect(metricValue('cvr', p, { orders: 10, sessions: 400 }, 'summary')).toBe(0.025)
    expect(metricValue('cvr', p, {}, 'summary')).toBeNull()
  })
  it('reads new customers and reach from extra', () => {
    expect(metricValue('new_customers', EMPTY_PARTS, { newCustomers: 7 })).toBe(7)
    expect(metricValue('new_customers', EMPTY_PARTS)).toBeNull()
    expect(metricValue('reach', EMPTY_PARTS, { reach: 1200 })).toBe(1200)
    expect(metricValue('frequency', EMPTY_PARTS, { frequency: 2.5 })).toBe(2.5)
    expect(metricValue('frequency', EMPTY_PARTS)).toBeNull()
  })
  it('returns raw sums for plain parts', () => {
    expect(metricValue('spend', parts({ spend: 12 }))).toBe(12)
    expect(metricValue('platform_revenue', parts({ platformRevenue: 9 }))).toBe(9)
    expect(metricValue('checkouts', EMPTY_PARTS)).toBeNull()
  })
})

describe('METRIC_DEFINITIONS', () => {
  it('has a complete definition for every metric id', () => {
    const ids = Object.keys(METRIC_DEFINITIONS) as MetricId[]
    expect(ids).toHaveLength(23)
    for (const id of ids) {
      const d = METRIC_DEFINITIONS[id]
      expect(d.id).toBe(id)
      expect(d.label).not.toBe('')
      expect(d.formula).not.toBe('')
      expect(d.source).not.toBe('')
    }
  })
  it('new customers is the shop\'s own count from Triple Whale\'s shop totals, not an attributed figure', () => {
    // The loader reads mart_shop_daily.new_customers (data.ts, the new_customers KPI); the definition must say so.
    expect(METRIC_DEFINITIONS.new_customers.formula).not.toMatch(/Triple Attribution/)
    expect(METRIC_DEFINITIONS.new_customers.formula).toMatch(/store data/)
    expect(METRIC_DEFINITIONS.new_customers.source).toBe('Triple Whale shop totals')
  })
  it('lower is better only for cost metrics', () => {
    const lower = (Object.values(METRIC_DEFINITIONS)).filter((d) => d.lowerIsBetter).map((d) => d.id).sort()
    expect(lower).toEqual(['cpa', 'cpc', 'cpm', 'nc_cpa'])
  })
})
