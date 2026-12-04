// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Client, PaidMediaConfig, PaidMediaGoal } from '@/lib/db/schema'
import type { DeliveryRow, GeoRow, OutcomeRow, ShopRow, SpendMirrorRow } from '@/lib/bq/paid-media'
import type { PaidRanges } from './ranges'

// Made-up ids and figures only. Every read is keyed by its span's start date.
const h = vi.hoisted(() => ({
  fresh: {} as Record<string, string | null>,
  /** Per-channel freshness by mart; a mart not set here gives every connector channel `fresh[mart]`. */
  channelFresh: {} as Record<string, Record<string, string>>,
  first: {} as Record<string, string | null>,
  delivery: {} as Record<string, DeliveryRow[]>,
  outcomes: {} as Record<string, OutcomeRow[]>,
  mirror: {} as Record<string, SpendMirrorRow[]>,
  shop: {} as Record<string, ShopRow[]>,
  breakdown: [] as DeliveryRow[],
  outcomeBreakdown: [] as OutcomeRow[],
  geo: [] as GeoRow[],
  goals: [] as PaidMediaGoal[],
}))

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
vi.mock('@/lib/db/client', () => ({
  db: { select: () => ({ from: () => ({ where: () => Promise.resolve(h.goals) }) }) },
}))
vi.mock('@/lib/bq/freshness', () => ({ martFreshThrough: vi.fn(), assertCovers: vi.fn() }))
vi.mock('@/lib/bq/paid-media', () => ({
  readDeliveryDaily: vi.fn(),
  readOutcomesDaily: vi.fn(),
  readSpendMirrorDaily: vi.fn(),
  readShopDaily: vi.fn(),
  readDeliveryBreakdown: vi.fn(),
  readOutcomesBreakdown: vi.fn(),
  readGeo: vi.fn(),
  readFirstDate: vi.fn(),
  readChannelFreshThrough: vi.fn(),
}))

import {
  readChannelFreshThrough,
  readDeliveryBreakdown,
  readDeliveryDaily,
  readFirstDate,
  readGeo,
  readOutcomesBreakdown,
  readOutcomesDaily,
  readShopDaily,
  readSpendMirrorDaily,
} from '@/lib/bq/paid-media'
import { martFreshThrough } from '@/lib/bq/freshness'
import { channelLabel, getChannelTab, getExecSummary, paidAccounts, TW_JOIN_LEVEL } from './data'

const CUR = '2026-11-01'
const PREV = '2026-10-02'
const YOY = '2025-11-01'
const MTD = '2026-12-01'
const RANGES: PaidRanges = {
  current: { start: CUR, end: '2026-11-30' },
  previous: { start: PREV, end: '2026-10-31' },
  previousYear: { start: YOY, end: '2025-11-30' },
}
const TODAY = '2026-12-03'

const CONFIG: PaidMediaConfig = {
  channels: ['meta', 'google-ads', 'snapchat'],
  attributionSource: 'triple_whale',
  shopTotalsSource: 'triple_whale',
  internalOnly: true,
}
const makeClient = (over: Record<string, unknown> = {}): Client => ({
  id: 'c1',
  slug: 'test-client',
  triplewhaleShopId: 'shop1',
  metaConfig: { metaAdAccountId: 'act_111' },
  paidSearchConfig: { googleAdsAccountId: '222', leadActions: [] },
  paidMediaConfig: CONFIG,
  ...over,
}) as unknown as Client

const dr = (channel: string, spend: number | null, over: Partial<DeliveryRow> = {}): DeliveryRow => ({
  date: CUR, channel, spend, impressions: null, clicks: null, linkClicks: null, landingPageViews: null, addToCart: null,
  checkouts: null, platformPurchases: null, platformRevenue: null, currency: 'USD', ...over,
})
const out = (channel: string, revenue: number | null, purchases: number | null, over: Partial<OutcomeRow> = {}): OutcomeRow => ({
  date: CUR, channel, revenue, purchases, ncRevenue: null, ncPurchases: null, ...over,
})
const shopRow = (date: string, totalSales: number, orders: number, newCustomers: number, currency = 'USD'): ShopRow => ({
  date, totalSales, orders, newCustomers, returningCustomers: null, sessions: null, currency,
})
const goal = (over: Partial<PaidMediaGoal>): PaidMediaGoal => ({
  id: 'g', clientId: 'c1', month: '2026-11-01', channel: null, metric: 'roas', kind: 'goal',
  target: 3, direction: 'higher', ...over,
})

/** Daily fixtures default to the first day of the current span. */
const days = (from: string, n: number): string[] =>
  Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10))

/** The same mocked month in every span, so the happy-path figures hold for all three. */
function seedHappyPath() {
  for (const start of [CUR, PREV, YOY]) {
    h.delivery[start] = [
      dr('meta', 100, { date: start }),
      dr('meta', 50, { date: start }),
      dr('google-ads', 200, { date: start }),
    ]
    h.outcomes[start] = [
      out('meta', 600, 6, { date: start, ncRevenue: 300, ncPurchases: 3 }),
      out('google-ads', 400, 4, { date: start }),
      out('snapchat', 100, 1, { date: start }),
      // Not a paid channel this span (no spend anywhere): never part of blended revenue.
      out('other:email', 999, 9, { date: start }),
    ]
    h.mirror[start] = [
      { date: start, channel: 'meta', spend: 140 }, // a connector channel: platform spend wins (D7)
      { date: start, channel: 'snapchat', spend: 50 },
      { date: start, channel: 'other:rokt', spend: 25 },
    ]
    h.shop[start] = [shopRow(start, 2000, 20, 8)]
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(readDeliveryDaily).mockImplementation(async (_a, s) => h.delivery[s.start] ?? [])
  vi.mocked(readOutcomesDaily).mockImplementation(async (_src, _k, s) => h.outcomes[s.start] ?? [])
  vi.mocked(readSpendMirrorDaily).mockImplementation(async (_shop, s) => h.mirror[s.start] ?? [])
  vi.mocked(readShopDaily).mockImplementation(async (_src, _shop, s) => h.shop[s.start] ?? [])
  vi.mocked(readDeliveryBreakdown).mockImplementation(async () => h.breakdown)
  vi.mocked(readOutcomesBreakdown).mockImplementation(async () => h.outcomeBreakdown)
  vi.mocked(readGeo).mockImplementation(async () => h.geo)
  vi.mocked(readFirstDate).mockImplementation(async (table) => h.first[table] ?? null)
  vi.mocked(martFreshThrough).mockImplementation(async (table: string) => h.fresh[table] ?? null)
  vi.mocked(readChannelFreshThrough).mockImplementation(async (table) => {
    if (h.channelFresh[table]) return h.channelFresh[table]
    const d = h.fresh[table]
    return d ? { meta: d, 'google-ads': d } : {}
  })
  h.fresh = { mart_paid_channel_daily: '2026-12-02', mart_shop_daily: '2026-12-02' }
  h.channelFresh = {}
  h.first = {}
  h.delivery = {}
  h.outcomes = {}
  h.mirror = {}
  h.shop = {}
  h.breakdown = []
  h.outcomeBreakdown = []
  h.geo = []
  h.goals = []
})

describe('paidAccounts', () => {
  test('reads the Meta account through metaAccount and the Google Ads account as stored', () => {
    expect(paidAccounts(makeClient())).toEqual({ meta: ['111'], 'google-ads': ['222'] })
  })
  test('a missing config gives no accounts', () => {
    expect(paidAccounts(makeClient({ metaConfig: null, paidSearchConfig: null }))).toEqual({ meta: [], 'google-ads': [] })
  })
})

describe('channelLabel', () => {
  test('known channels, title case, and other:<name>', () => {
    expect(channelLabel('meta')).toBe('Meta')
    expect(channelLabel('google-ads')).toBe('Google Ads')
    expect(channelLabel('snapchat')).toBe('Snapchat')
    expect(channelLabel('axon')).toBe('AppLovin')
    expect(channelLabel('other:rokt')).toBe('Other (rokt)')
  })
})

describe('getExecSummary', () => {
  test('colourpop_happy_path', async () => {
    seedHappyPath()
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    // Total paid spend: Meta 150 + Google 200 (platform) + Snapchat 50 + Rokt 25 (mirror, D16) = 425.
    expect(s.kpis.spend?.current).toEqual({ value: 425 })
    expect(s.kpis.revenue?.current).toEqual({ value: 1100 })
    expect(s.kpis.purchases?.current).toEqual({ value: 11 })
    expect(s.kpis.roas?.current.value).toBeCloseTo(1100 / 425, 10)
    expect(s.kpis.cpa?.current.value).toBeCloseTo(425 / 11, 10)
    expect(s.kpis.nc_roas?.current.value).toBeCloseTo(300 / 425, 10)
    expect(s.kpis.nc_cpa?.current.value).toBeCloseTo(425 / 3, 10)
    expect(s.kpis.mer?.current.value).toBeCloseTo(2000 / 425, 10)
    expect(s.kpis.aov?.current).toEqual({ value: 100 })
    expect(s.kpis.new_customers?.current).toEqual({ value: 8 })
    expect(s.kpis.spend?.previous).toEqual({ value: 425 })
    expect(s.kpis.spend?.previousYear).toEqual({ value: 425 })

    expect(s.channels.map((c) => [c.channel, c.label, c.via, c.spend, c.revenue, c.purchases, c.href])).toEqual([
      ['meta', 'Meta', 'platform', 150, 600, 6, '?section=paid-media&subsection=meta'],
      ['google-ads', 'Google Ads', 'platform', 200, 400, 4, '?section=paid-media&subsection=google-ads'],
      ['snapchat', 'Snapchat', 'triple_whale', 50, 100, 1, null],
      ['other:rokt', 'Other (rokt)', 'triple_whale', 25, null, null, null],
    ])
    const meta = s.channels[0]
    expect(meta.roas).toBe(4)
    expect(meta.cpa).toBe(25)
    expect(meta.aov).toBe(100)
    expect(meta.shareOfSpend).toBeCloseTo(150 / 425, 10)
    expect(meta.status).toBe('no_goal')
    const shares = s.channels.reduce((a, c) => a + (c.shareOfSpend ?? 0), 0)
    expect(shares).toBeCloseTo(1, 10)
    expect(s.channels.reduce((a, c) => a + (c.spend ?? 0), 0)).toBe(425)

    expect(s.sources).toEqual({ attribution: 'triple_whale', shopTotals: 'triple_whale' })
    expect(s.freshness).toEqual([
      { source: 'platform', through: '2026-12-02' },
      { source: 'triple_whale', through: '2026-12-02' },
    ])
    expect(s.trend).toHaveLength(30)
    expect(s.trend[0]).toEqual({ bucket: CUR, spend: 425, revenue: 1100, purchases: 11, roas: 1100 / 425, cpa: 425 / 11 })
    expect(s.trend[1]).toEqual({ bucket: '2026-11-02', spend: null, revenue: null, purchases: null, roas: null, cpa: null })
  })

  test('all reads for the three spans start in parallel', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    vi.mocked(readDeliveryDaily).mockImplementation(async () => { await gate; return [] })
    vi.mocked(readOutcomesDaily).mockImplementation(async () => { await gate; return [] })
    const p = getExecSummary(makeClient(), RANGES, 'day', TODAY)
    for (let i = 0; i < 50; i++) await Promise.resolve()
    const starts = (fn: typeof readDeliveryDaily | typeof readOutcomesDaily) =>
      vi.mocked(fn).mock.calls.map((c) => (c.at(-1) as { start: string }).start).sort()
    expect(starts(readDeliveryDaily)).toEqual([YOY, PREV, CUR, MTD].sort())
    expect(starts(readOutcomesDaily)).toEqual([YOY, PREV, CUR].sort())
    release()
    await p
  })

  test('triple_whale attribution with no shop: outcome metrics say no shop is set, never 0', async () => {
    seedHappyPath()
    const s = await getExecSummary(makeClient({ triplewhaleShopId: null }), RANGES, 'day', TODAY)
    const NO_SHOP = { value: null, reason: 'No Triple Whale shop set for this client' }
    for (const id of ['revenue', 'purchases', 'roas', 'cpa', 'nc_roas', 'nc_cpa'] as const) {
      expect(s.kpis[id]).toEqual({ current: NO_SHOP, previous: NO_SHOP, previousYear: NO_SHOP })
    }
    expect(readOutcomesDaily).not.toHaveBeenCalled()
    expect(readShopDaily).not.toHaveBeenCalled()
    expect(readSpendMirrorDaily).not.toHaveBeenCalled()
    expect(s.kpis.spend?.current).toEqual({ value: 350 })
    expect(s.kpis.mer?.current).toEqual(NO_SHOP)
    expect(s.freshness).toEqual([{ source: 'platform', through: '2026-12-02' }])
  })

  test('a shop with no Triple Whale rows in the span: "No Triple Whale data for this range"', async () => {
    h.delivery[CUR] = [dr('meta', 100)]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    const NO_DATA = { value: null, reason: 'No Triple Whale data for this range' }
    for (const id of ['revenue', 'purchases', 'roas', 'cpa'] as const) expect(s.kpis[id]?.current).toEqual(NO_DATA)
    expect(s.kpis.spend?.current).toEqual({ value: 100 })
  })

  test('shopify shop totals: MER, AOV and new customers are not connected yet', async () => {
    seedHappyPath()
    const client = makeClient({ paidMediaConfig: { ...CONFIG, shopTotalsSource: 'shopify' } })
    const s = await getExecSummary(client, RANGES, 'day', TODAY)
    const SHOPIFY = { value: null, reason: 'Shop totals from Shopify are not connected yet' }
    for (const id of ['mer', 'aov', 'new_customers'] as const) {
      expect(s.kpis[id]).toEqual({ current: SHOPIFY, previous: SHOPIFY, previousYear: SHOPIFY })
    }
    expect(readShopDaily).not.toHaveBeenCalled()
    expect(s.kpis.revenue?.current).toEqual({ value: 1100 })
    expect(s.pacing?.spendShareOfRevenue).toBeNull()
  })

  test('a comparison span before a source\'s history: "History starts {date}", and it is not read', async () => {
    seedHappyPath()
    h.first = { mart_paid_channel_daily: '2025-06-01', mart_shop_daily: '2025-12-01' }
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    const HISTORY = { value: null, reason: 'History starts 2025-12-01' }
    for (const id of ['revenue', 'purchases', 'roas', 'cpa', 'mer', 'aov', 'new_customers', 'spend'] as const) {
      expect(s.kpis[id]?.previousYear).toEqual(HISTORY)
      expect(s.kpis[id]?.current.value).not.toBeNull()
      expect(s.kpis[id]?.previous.value).not.toBeNull()
    }
    const readStarts = (fn: typeof readOutcomesDaily | typeof readShopDaily) =>
      vi.mocked(fn).mock.calls.map((c) => (c.at(-1) as { start: string }).start)
    expect(readStarts(readOutcomesDaily)).not.toContain(YOY)
    expect(readStarts(readShopDaily)).not.toContain(YOY)
    // Platform history covers the previous year, so its read still runs.
    expect(vi.mocked(readDeliveryDaily).mock.calls.map((c) => c[1].start)).toContain(YOY)
  })

  test('platform history after the previous period start blocks platform metrics only for that span', async () => {
    seedHappyPath()
    h.first = { mart_paid_channel_daily: '2026-10-15' }
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.kpis.spend?.previous).toEqual({ value: null, reason: 'History starts 2026-10-15' })
    expect(s.kpis.roas?.previous).toEqual({ value: null, reason: 'History starts 2026-10-15' })
    expect(s.kpis.revenue?.previous).toEqual({ value: 1100 })
    // The current span is never blocked by history.
    expect(s.kpis.spend?.current).toEqual({ value: 425 })
  })

  test('history never blocks the current span', async () => {
    seedHappyPath()
    h.first = { mart_paid_channel_daily: '2026-11-10', mart_shop_daily: '2026-11-10' }
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.kpis.spend?.current).toEqual({ value: 425 })
    expect(s.kpis.revenue?.current).toEqual({ value: 1100 })
    expect(s.kpis.spend?.previous).toEqual({ value: null, reason: 'History starts 2026-11-10' })
  })

  test('each source aligns to its own freshness and reports it', async () => {
    h.fresh = { mart_paid_channel_daily: '2026-11-30', mart_shop_daily: '2026-11-20' }
    await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    const spans = (fn: typeof readOutcomesDaily | typeof readDeliveryDaily) => vi.mocked(fn).mock.calls.map((c) => c.at(-1))
    expect(spans(readOutcomesDaily)).toEqual(expect.arrayContaining([
      { start: CUR, end: '2026-11-20' },
      { start: PREV, end: '2026-10-21' },
      { start: YOY, end: '2025-11-20' },
    ]))
    expect(spans(readDeliveryDaily)).toEqual(expect.arrayContaining([
      { start: CUR, end: '2026-11-30' },
      { start: PREV, end: '2026-10-31' },
      { start: YOY, end: '2025-11-30' },
    ]))
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.freshness).toEqual([
      { source: 'platform', through: '2026-11-30' },
      { source: 'triple_whale', through: '2026-11-20' },
    ])
  })

  test('blended ratios use the span both sources are fresh through; sums keep each source\'s own span', async () => {
    // Triple Whale is fresh through day 8, the platforms through day 10.
    h.fresh = { mart_paid_channel_daily: '2026-11-10', mart_shop_daily: '2026-11-08' }
    h.delivery[CUR] = days(CUR, 10).map((date) => dr('meta', 10, { date }))
    h.outcomes[CUR] = days(CUR, 8).map((date) => out('meta', 30, 1, { date }))
    h.mirror[CUR] = days(CUR, 8).map((date) => ({ date, channel: 'other:rokt', spend: 5 }))
    // The previous period shortens by the same days: platforms through Oct 11, Triple Whale and blended through Oct 9.
    h.delivery[PREV] = days(PREV, 10).map((date) => dr('meta', 10, { date }))
    h.outcomes[PREV] = days(PREV, 8).map((date) => out('meta', 30, 1, { date }))
    h.shop[CUR] = days(CUR, 8).map((date) => shopRow(date, 120, 1, 1))
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.kpis.roas?.current).toEqual({ value: 2 }) // 240 ÷ (80 + 40), days 1-8; not 240 ÷ 140
    expect(s.kpis.cpa?.current).toEqual({ value: 15 })
    expect(s.kpis.mer?.current).toEqual({ value: 8 }) // 960 ÷ 120
    expect(s.kpis.roas?.previous).toEqual({ value: 3 })
    expect(s.kpis.revenue?.current).toEqual({ value: 240 })
    // Total spend is a sum: Meta over the platform span (100) plus the mirror over Triple Whale's (40).
    expect(s.kpis.spend?.current).toEqual({ value: 140 })
    expect(s.channels.reduce((a, c) => a + (c.spend ?? 0), 0)).toBe(140)
    expect(s.channels.reduce((a, c) => a + (c.shareOfSpend ?? 0), 0)).toBeCloseTo(1, 10)
    const meta = s.channels.find((c) => c.channel === 'meta')
    expect(meta).toMatchObject({ spend: 100, revenue: 240, roas: 3, cpa: 10, aov: 30 })
    expect(meta?.shareOfSpend).toBeCloseTo(100 / 140, 10)
    expect(s.trend.find((t) => t.bucket === '2026-11-09')).toMatchObject({ spend: 10, roas: null, cpa: null })
    expect(s.trend.find((t) => t.bucket === '2026-11-08')).toMatchObject({ spend: 15, revenue: 30, roas: 2, cpa: 15 })

    h.breakdown = [dr('meta', 80, { key: 'c1', name: 'C1' })]
    h.outcomeBreakdown = [out('meta', 240, 8, { key: 'c1' })]
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'campaign' })
    expect(t.kpis.spend?.current).toEqual({ value: 100 })
    expect(t.kpis.revenue?.current).toEqual({ value: 240 })
    expect(t.kpis.roas?.current).toEqual({ value: 3 })
    expect(t.kpis.cpa?.previous).toEqual({ value: 10 })
    // Breakdown rows that join Triple Whale outcomes read both sides over the joint span.
    const joint = { start: CUR, end: '2026-11-08' }
    expect(readDeliveryBreakdown).toHaveBeenCalledWith(['111'], 'meta', joint, 'campaign', {})
    expect(readOutcomesBreakdown).toHaveBeenCalledWith('triple_whale', expect.anything(), 'meta', joint, 'campaign', {})
  })

  test('channel tab: trend points past the joint date keep spend but show no Triple Whale outcomes', async () => {
    // Here the platforms lag: they are fresh through day 8, Triple Whale through day 10.
    h.fresh = { mart_paid_channel_daily: '2026-11-08', mart_shop_daily: '2026-11-10' }
    h.delivery[CUR] = days(CUR, 8).map((date) => dr('meta', 10, { date }))
    h.outcomes[CUR] = days(CUR, 10).map((date) => out('meta', 30, 1, { date }))
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'campaign' })
    expect(t.trend.find((p) => p.bucket === '2026-11-08')?.current).toMatchObject({ spend: 10, revenue: 30, purchases: 1 })
    expect(t.trend.find((p) => p.bucket === '2026-11-09')?.current).toMatchObject({ spend: null, revenue: null, purchases: null })
    expect(t.trend.find((p) => p.bucket === '2026-11-10')?.previous).toMatchObject({ revenue: null })
    expect(readDeliveryBreakdown).toHaveBeenCalledWith(['111'], 'meta', { start: CUR, end: '2026-11-08' }, 'campaign', {})

    // Platform-attributed outcomes are one source: nothing is cut.
    const platform = makeClient({ paidMediaConfig: { ...CONFIG, attributionSource: 'platform' } })
    h.outcomes[CUR] = days(CUR, 8).map((date) => out('meta', 30, 1, { date }))
    const p = await getChannelTab(platform, 'meta', RANGES, 'week', { level: 'campaign' })
    expect(p.trend.find((b) => b.bucket === '2026-11-02')?.current).toMatchObject({ revenue: 210 })
  })

  test('a source fresh only before the range starts leaves its spans empty and unread', async () => {
    h.fresh = { mart_paid_channel_daily: '2026-10-20', mart_shop_daily: '2026-12-02' }
    seedHappyPath()
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.kpis.spend?.current).toEqual({ value: null, reason: 'No data for this range yet' })
    for (const call of vi.mocked(readDeliveryDaily).mock.calls) expect(call[1].end >= call[1].start).toBe(true)
  })

  test('D16: a mirror channel without a connector adds a via-Triple-Whale row and its spend to every blended total', async () => {
    h.delivery[CUR] = [dr('meta', 100)]
    h.mirror[CUR] = [{ date: CUR, channel: 'meta', spend: 90 }, { date: CUR, channel: 'other:rokt', spend: 100 }]
    h.outcomes[CUR] = [out('meta', 400, 4)]
    h.shop[CUR] = [shopRow(CUR, 1000, 10, 2)]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.kpis.spend?.current).toEqual({ value: 200 })
    expect(s.kpis.roas?.current).toEqual({ value: 2 })
    expect(s.kpis.cpa?.current).toEqual({ value: 50 })
    expect(s.kpis.mer?.current).toEqual({ value: 5 })
    expect(s.channels.find((c) => c.channel === 'other:rokt')).toMatchObject({ via: 'triple_whale', spend: 100, shareOfSpend: 0.5 })
    expect(s.channels.filter((c) => c.channel === 'meta')).toHaveLength(1)
  })

  test('mixed currencies null the blended KPIs that mix them', async () => {
    h.delivery[CUR] = [dr('meta', 100, { date: CUR, currency: 'USD' }), dr('google-ads', 100, { date: CUR, currency: 'CAD' })]
    h.outcomes[CUR] = [out('meta', 400, 4, { date: CUR })]
    h.shop[CUR] = [shopRow(CUR, 1000, 10, 2)]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    const MIXED = { value: null, reason: 'Mixed currencies' }
    for (const id of ['spend', 'roas', 'cpa', 'mer'] as const) expect(s.kpis[id]?.current).toEqual(MIXED)
    expect(s.kpis.revenue?.current).toEqual({ value: 400 })
    expect(s.channels.every((c) => c.shareOfSpend === null)).toBe(true)
    expect(s.trend[0]).toMatchObject({ spend: null, roas: null, cpa: null, revenue: 400 })
  })

  test('pacing: the month of min(platform freshness, yesterday), MTD connector plus mirror spend, monthly budget', async () => {
    h.delivery[MTD] = [dr('meta', 1500), dr('google-ads', 400)]
    h.mirror[MTD] = [{ date: MTD, channel: 'meta', spend: 999 }, { date: MTD, channel: 'other:rokt', spend: 100 }]
    h.shop[MTD] = [shopRow(MTD, 10000, 50, 5)]
    h.goals = [
      goal({ month: '2026-12-01', metric: 'spend_budget', target: 31000, direction: 'lower' }),
      goal({ month: '2026-12-01', metric: 'spend_budget', channel: 'meta', target: 1, direction: 'lower' }),
      goal({ month: '2026-12-01', metric: 'mer', target: 4 }),
    ]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(readDeliveryDaily).toHaveBeenCalledWith(['111', '222'], { start: MTD, end: '2026-12-02' })
    expect(s.pacing).toMatchObject({ month: MTD, budget: 31000, spend: 2000, expected: 2000, status: 'on_pace' })
    expect(s.pacing?.spendShareOfRevenue).toBeCloseTo(0.2, 10)
    expect(s.pacing?.merGuardrail).toBeCloseTo(0.25, 10)
  })

  test('pacing follows a stale platform into the month it is fresh through', async () => {
    h.fresh = { mart_paid_channel_daily: '2026-11-28', mart_shop_daily: '2026-11-28' }
    await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(readDeliveryDaily).toHaveBeenCalledWith(['111', '222'], { start: '2026-11-01', end: '2026-11-28' })
  })

  test('channel status is the worst of its ROAS and CPA goal statuses; no goal without targets', async () => {
    seedHappyPath()
    h.goals = [
      goal({ channel: 'meta', metric: 'roas', target: 3, direction: 'higher' }), // 4: on track
      goal({ channel: 'meta', metric: 'cpa', target: 20, direction: 'lower' }), // 25: off track
      goal({ channel: 'google-ads', metric: 'roas', target: 2.1, direction: 'higher' }), // 2: watch
    ]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    const status = Object.fromEntries(s.channels.map((c) => [c.channel, c.status]))
    expect(status).toEqual({ meta: 'off_track', 'google-ads': 'watch', snapchat: 'no_goal', 'other:rokt': 'no_goal' })
  })

  test('platform attribution reads platform outcomes and says so in sources', async () => {
    h.delivery[CUR] = [dr('meta', 100)]
    h.outcomes[CUR] = [out('meta', 300, 3)]
    const client = makeClient({ paidMediaConfig: { ...CONFIG, attributionSource: 'platform' } })
    const s = await getExecSummary(client, RANGES, 'day', TODAY)
    expect(vi.mocked(readOutcomesDaily).mock.calls.every((c) => c[0] === 'platform')).toBe(true)
    expect(s.sources.attribution).toBe('platform')
    expect(s.kpis.revenue?.current).toEqual({ value: 300 })
  })

  test('zero spend never yields NaN or Infinity', async () => {
    h.delivery[CUR] = [dr('meta', 0)]
    h.outcomes[CUR] = [out('meta', 0, 0)]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.kpis.roas?.current.value).toBeNull()
    expect(s.kpis.cpa?.current.value).toBeNull()
    expect(s.channels[0].shareOfSpend).toBeNull()
  })
})

describe('a Triple Whale read that fails', () => {
  const UNAVAILABLE = { value: null, reason: 'Triple Whale data is not available yet' }
  const TW_DOWN = { source: 'triple_whale', through: null, reason: 'Triple Whale data is not available yet' }
  const missing = () => new Error('Not found: Table mart_shop_daily')
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    seedHappyPath()
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => warn.mockRestore())

  const warned = () => warn.mock.calls.map((c) => String(c[0]))
  /** The warning names the client and the exact call, never an account or shop id. */
  function expectWarned(call: string) {
    expect(warned()).toContain(`[paid-media] Triple Whale read failed: client=test-client call=${call}`)
    for (const l of warned()) for (const id of ['shop1', '111', '222']) expect(l).not.toContain(id)
  }

  test('shop freshness rejects: platform figures render, every Triple Whale figure says why', async () => {
    vi.mocked(martFreshThrough).mockImplementation(async (table: string) => {
      if (table === 'mart_shop_daily') throw missing()
      return '2026-12-02'
    })
    h.delivery[MTD] = [dr('meta', 300)]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.kpis.spend?.current).toEqual({ value: 350 }) // connector spend only
    for (const id of ['revenue', 'purchases', 'roas', 'cpa', 'mer', 'aov', 'new_customers'] as const) {
      expect(s.kpis[id]).toEqual({ current: UNAVAILABLE, previous: UNAVAILABLE, previousYear: UNAVAILABLE })
    }
    expect(s.channels.map((c) => [c.channel, c.spend])).toEqual([['meta', 150], ['google-ads', 200]])
    expect(s.pacing?.spend).toBe(300)
    expect(s.freshness).toEqual([{ source: 'platform', through: '2026-12-02' }, TW_DOWN])
    expect(readOutcomesDaily).not.toHaveBeenCalled()
    expectWarned('martFreshThrough(mart_shop_daily)')

    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'campaign' })
    expect(t.kpis.spend?.current).toEqual({ value: 150 })
    expect(t.kpis.revenue?.current).toEqual(UNAVAILABLE)
    expect(t.freshness).toEqual([{ source: 'platform', through: '2026-12-02' }, TW_DOWN])
  })

  test('the shop first date rejects: platform figures render, every Triple Whale figure says why', async () => {
    vi.mocked(readFirstDate).mockImplementation(async (table) => {
      if (table === 'mart_shop_daily') throw missing()
      return null
    })
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.kpis.spend?.current).toEqual({ value: 350 })
    for (const id of ['revenue', 'roas', 'mer', 'aov'] as const) expect(s.kpis[id]?.previous).toEqual(UNAVAILABLE)
    expect(s.freshness[1]).toEqual(TW_DOWN)
    expectWarned('readFirstDate(mart_shop_daily)')

    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'campaign' })
    expect(t.kpis.spend?.current).toEqual({ value: 150 })
    expect(t.kpis.revenue?.current).toEqual(UNAVAILABLE)
  })

  test('only the pacing mirror read rejects: pacing falls back to connector spend; the span figures are unaffected', async () => {
    vi.mocked(readSpendMirrorDaily).mockImplementation(async (_shop, span) => {
      if (span.start === MTD) throw missing()
      return h.mirror[span.start] ?? []
    })
    h.delivery[MTD] = [dr('meta', 300)]
    h.mirror[MTD] = [{ date: MTD, channel: 'other:rokt', spend: 50 }]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.pacing?.spend).toBe(300)
    expect(s.kpis.spend?.current).toEqual({ value: 425 })
    expect(s.kpis.roas?.current.value).toBeCloseTo(1100 / 425, 10)
    expectWarned('readSpendMirrorDaily(pacing)')
    expect(warned().some((l) => l.endsWith('call=readSpendMirrorDaily'))).toBe(false)
  })

  test('only the pacing shop read rejects: pacing has no revenue share; the span figures are unaffected', async () => {
    vi.mocked(readShopDaily).mockImplementation(async (_src, _shop, span) => {
      if (span.start === MTD) throw missing()
      return h.shop[span.start] ?? []
    })
    h.delivery[MTD] = [dr('meta', 300)]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.pacing).toMatchObject({ spend: 300, spendShareOfRevenue: null })
    expect(s.kpis.mer?.current.value).toBeCloseTo(2000 / 425, 10)
    expectWarned('readShopDaily(pacing)')
    expect(warned().some((l) => l.endsWith('call=readShopDaily'))).toBe(false)
  })

  test('readShopDaily rejects: MER, AOV and new customers say why; the rest render', async () => {
    vi.mocked(readShopDaily).mockRejectedValue(missing())
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    for (const id of ['mer', 'aov', 'new_customers'] as const) expect(s.kpis[id]?.current).toEqual(UNAVAILABLE)
    expect(s.kpis.spend?.current).toEqual({ value: 425 })
    expect(s.kpis.revenue?.current).toEqual({ value: 1100 })
    expect(s.pacing?.spendShareOfRevenue).toBeNull()
    expect(s.freshness[1]).toEqual(TW_DOWN)
    expectWarned('readShopDaily')
  })

  test('readSpendMirrorDaily rejects: total spend and pacing are connector spend only; blended ratios say why', async () => {
    vi.mocked(readSpendMirrorDaily).mockRejectedValue(missing())
    h.delivery[MTD] = [dr('meta', 300)]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.kpis.spend?.current).toEqual({ value: 350 })
    for (const id of ['roas', 'cpa', 'nc_roas', 'nc_cpa', 'mer'] as const) expect(s.kpis[id]?.current).toEqual(UNAVAILABLE)
    expect(s.kpis.revenue?.current.value).not.toBeNull()
    expect(s.channels.map((c) => c.channel)).toEqual(['meta', 'google-ads'])
    expect(s.pacing?.spend).toBe(300)
    expect(s.freshness[1]).toEqual(TW_DOWN)
    expectWarned('readSpendMirrorDaily')
  })

  test('the Triple Whale outcome read rejects: outcomes and their ratios say why; spend and delivery render', async () => {
    vi.mocked(readOutcomesDaily).mockRejectedValue(missing())
    vi.mocked(readOutcomesBreakdown).mockRejectedValue(missing())
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    for (const id of ['revenue', 'purchases', 'roas', 'cpa', 'nc_roas', 'nc_cpa'] as const) expect(s.kpis[id]?.current).toEqual(UNAVAILABLE)
    expect(s.kpis.spend?.current).toEqual({ value: 425 })
    expect(s.kpis.mer?.current.value).toBeCloseTo(2000 / 425, 10)
    expect(s.freshness[1]).toEqual(TW_DOWN)
    expectWarned('readOutcomesDaily(triple_whale)')

    h.delivery[CUR] = [dr('meta', 150, { impressions: 1000 })]
    h.breakdown = [dr('meta', 150, { key: 'c1', name: 'C1' })]
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'campaign' })
    expect(t.kpis.spend?.current).toEqual({ value: 150 })
    expect(t.kpis.impressions?.current).toEqual({ value: 1000 })
    expect(t.kpis.revenue?.current).toEqual(UNAVAILABLE)
    expect(t.kpis.roas?.current).toEqual(UNAVAILABLE)
    expect(t.breakdown.rows).toMatchObject([{ key: 'c1', spend: 150, revenue: null }])
    expectWarned('readOutcomesBreakdown(triple_whale)')
  })
})

describe('getChannelTab', () => {
  test('KPIs from the channel\'s rows only; a metric null in every span with no reason is left out', async () => {
    seedHappyPath()
    h.delivery[CUR] = [dr('google-ads', 200, { impressions: 1000, clicks: 50 }), dr('meta', 999)]
    const t = await getChannelTab(makeClient(), 'google-ads', RANGES, 'day', { level: 'campaign' })
    expect(t.empty).toBe(false)
    expect(t.kpis.spend?.current).toEqual({ value: 200 })
    expect(t.kpis.revenue?.current).toEqual({ value: 400 })
    expect(t.kpis.roas?.current).toEqual({ value: 2 })
    expect(t.kpis.ctr?.current).toEqual({ value: 0.05 })
    expect(t.kpis.landing_page_views).toBeUndefined()
    expect(t.kpis.checkouts).toBeUndefined()
    expect(readDeliveryDaily).toHaveBeenCalledWith(['222'], RANGES.current)
  })

  test('no shop: outcome KPIs stay, with the reason', async () => {
    h.delivery[CUR] = [dr('meta', 100)]
    const t = await getChannelTab(makeClient({ triplewhaleShopId: null }), 'meta', RANGES, 'day', { level: 'campaign' })
    expect(t.kpis.revenue?.current).toEqual({ value: null, reason: 'No Triple Whale shop set for this client' })
    expect(t.kpis.cpa?.previous).toEqual({ value: null, reason: 'No Triple Whale shop set for this client' })
    expect(t.freshness).toEqual([{ source: 'platform', through: '2026-12-02' }])
  })

  test('no spend in the range is the empty state', async () => {
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'campaign' })
    expect(t.empty).toBe(true)
  })

  test('each source aligns to its own freshness', async () => {
    h.fresh = { mart_paid_channel_daily: '2026-11-30', mart_shop_daily: '2026-11-20' }
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'campaign' })
    expect(readOutcomesDaily).toHaveBeenCalledWith('triple_whale', expect.anything(), { start: PREV, end: '2026-10-21' })
    expect(readDeliveryDaily).toHaveBeenCalledWith(['111'], { start: PREV, end: '2026-10-31' })
    expect(t.freshness).toEqual([
      { source: 'platform', through: '2026-11-30' },
      { source: 'triple_whale', through: '2026-11-20' },
    ])
  })

  test('comparison before history: "History starts {date}"', async () => {
    seedHappyPath()
    h.first = { mart_shop_daily: '2025-12-01' }
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'campaign' })
    expect(t.kpis.revenue?.previousYear).toEqual({ value: null, reason: 'History starts 2025-12-01' })
    expect(t.kpis.spend?.previousYear).toEqual({ value: 150 })
  })

  test('trend: current and previous period per bucket, previous lined up by day offset', async () => {
    h.delivery[CUR] = [dr('meta', 10, { date: CUR }), dr('meta', 20, { date: '2026-11-03' })]
    h.delivery[PREV] = [dr('meta', 5, { date: PREV }), dr('meta', 7, { date: '2026-10-04' })]
    h.outcomes[CUR] = [out('meta', 30, 1, { date: CUR })]
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'week', { level: 'campaign' })
    // Weeks start Monday: 2026-10-26 holds Nov 1 (Sunday); 2026-11-02 holds Nov 3, and Oct 4 shifted by 30 days.
    expect(t.trend[0].bucket).toBe('2026-10-26')
    expect(t.trend[0].current).toMatchObject({ spend: 10, revenue: 30, purchases: 1 })
    expect(t.trend[0].previous).toMatchObject({ spend: 5, revenue: null })
    expect(t.trend[1].bucket).toBe('2026-11-02')
    expect(t.trend[1].current.spend).toBe(20)
    expect(t.trend[1].previous.spend).toBe(7)
  })

  test('breakdown joins Triple Whale outcomes on the level key; key-less rows never join', async () => {
    h.delivery[CUR] = [dr('google-ads', 300)]
    h.breakdown = [
      dr('google-ads', 200, { key: 'c1', name: 'Brand' }),
      dr('google-ads', 60, { key: 'c2' }),
      dr('google-ads', 40, { name: '(campaign level)' }),
    ]
    h.outcomeBreakdown = [out('google-ads', 800, 8, { key: 'c1' }), out('google-ads', 50, 1)]
    const t = await getChannelTab(makeClient(), 'google-ads', RANGES, 'day', { level: 'campaign' })
    expect(readOutcomesBreakdown).toHaveBeenCalledWith('triple_whale', { shopId: 'shop1', accounts: ['222'] }, 'google-ads', RANGES.current, 'campaign', {})
    expect(t.breakdown.level).toBe('campaign')
    expect(t.breakdown.outcomes).toBe('triple_whale')
    expect(t.breakdown.rows.map((r) => [r.key, r.name, r.spend, r.revenue, r.purchases, r.href])).toEqual([
      ['c1', 'Brand', 200, 800, 8, '?section=paid-media&subsection=google-ads&level=ad_set&campaign=c1'],
      ['c2', 'c2', 60, null, null, '?section=paid-media&subsection=google-ads&level=ad_set&campaign=c2'],
      [null, '(campaign level)', 40, null, null, null],
    ])
    // Triple Whale outcomes no row can hold are kept, not dropped.
    expect(t.breakdown.unattributed).toMatchObject({ revenue: 50, purchases: 1, spend: null })
  })

  test('a row with neither key nor name is "(unattributed)"; ad rows never link', async () => {
    h.breakdown = [dr('meta', 10, { key: 'a1', name: 'Ad 1' }), dr('meta', 5)]
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'ad', campaignId: 'c1', adSetId: 's1' })
    expect(readDeliveryBreakdown).toHaveBeenCalledWith(['111'], 'meta', RANGES.current, 'ad', { campaignId: 'c1', adSetId: 's1' })
    expect(t.breakdown.rows.map((r) => [r.name, r.href])).toEqual([['Ad 1', null], ['(unattributed)', null]])
  })

  test('an ad set row links one level deeper, keeping the campaign drill', async () => {
    h.breakdown = [dr('meta', 10, { key: 's1', name: 'Set 1' })]
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'ad_set', campaignId: 'c1' })
    expect(t.breakdown.rows[0].href).toBe('?section=paid-media&subsection=meta&level=ad&campaign=c1&adset=s1')
  })

  test('below TW_JOIN_LEVEL, rows show platform-reported outcomes, labelled', async () => {
    const saved = TW_JOIN_LEVEL.meta
    TW_JOIN_LEVEL.meta = 'campaign'
    try {
      h.breakdown = [dr('meta', 10, { key: 'a1', name: 'Ad 1', platformPurchases: 2, platformRevenue: 70 })]
      const ad = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'ad' })
      expect(readOutcomesBreakdown).not.toHaveBeenCalled()
      expect(ad.breakdown.outcomes).toBe('platform')
      expect(ad.breakdown.rows[0]).toMatchObject({ purchases: 2, revenue: 70, platformPurchases: 2 })

      await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'campaign' })
      expect(readOutcomesBreakdown).toHaveBeenCalledTimes(1)
    } finally {
      TW_JOIN_LEVEL.meta = saved
    }
  })

  test('Triple Whale fresh only before the range: breakdown rows still list platform spend', async () => {
    h.fresh = { mart_paid_channel_daily: '2026-12-02', mart_shop_daily: '2026-10-31' }
    h.delivery[CUR] = [dr('meta', 100)]
    h.breakdown = [dr('meta', 100, { key: 'c1', name: 'C1' })]
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'campaign' })
    expect(readDeliveryBreakdown).toHaveBeenCalledWith(['111'], 'meta', RANGES.current, 'campaign', {})
    expect(readOutcomesBreakdown).not.toHaveBeenCalled()
    expect(t.breakdown.rows).toMatchObject([{ key: 'c1', spend: 100, revenue: null, purchases: null }])
    expect(t.kpis.revenue?.current).toEqual({ value: null, reason: 'No data for this range yet' })
  })

  test('market view: geo rows with platform-reported outcomes; unattributed is the spend no country holds', async () => {
    h.delivery[CUR] = [dr('google-ads', 200)]
    h.geo = [
      { country: 'US', spend: 100, impressions: 1000, clicks: 10, platformPurchases: 3, platformRevenue: 90 },
      { country: 'CA', spend: 50, impressions: 500, clicks: 5, platformPurchases: 1, platformRevenue: 20 },
      { country: null, spend: 10, impressions: null, clicks: null, platformPurchases: null, platformRevenue: null },
    ]
    const t = await getChannelTab(makeClient(), 'google-ads', RANGES, 'day', { level: 'market' })
    expect(t.breakdown.level).toBe('market')
    expect(t.breakdown.outcomes).toBe('platform')
    expect(t.breakdown.rows.map((r) => [r.key, r.name, r.spend, r.purchases, r.revenue, r.href])).toEqual([
      ['US', 'US', 100, 3, 90, null],
      ['CA', 'CA', 50, 1, 20, null],
      [null, '(unattributed)', 10, null, null, null],
    ])
    expect(t.breakdown.unattributed).toMatchObject({ spend: 40 })
    expect(readDeliveryBreakdown).not.toHaveBeenCalled()
  })

  test('market view: no unattributed row when the countries hold all the spend', async () => {
    h.delivery[CUR] = [dr('meta', 100)]
    h.geo = [{ country: 'US', spend: 100, impressions: null, clicks: null, platformPurchases: null, platformRevenue: null }]
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'market' })
    expect(t.breakdown.unattributed).toBeNull()
  })
})

describe('freshness per channel (final review)', () => {
  test('exec: each channel sums over its own date; ratios and the platform notice use the earliest', async () => {
    h.fresh = { mart_shop_daily: '2026-12-02' }
    h.channelFresh = { mart_paid_channel_daily: { meta: '2026-11-08', 'google-ads': '2026-11-10' } }
    h.delivery[CUR] = [...days(CUR, 8).map((date) => dr('meta', 10, { date })), ...days(CUR, 10).map((date) => dr('google-ads', 20, { date }))]
    // The previous period read holds every day; each channel keeps only its own shortened span.
    h.delivery[PREV] = days(PREV, 10).flatMap((date) => [dr('meta', 10, { date }), dr('google-ads', 20, { date })])
    h.outcomes[CUR] = days(CUR, 10).map((date) => out('meta', 30, 1, { date }))
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(readChannelFreshThrough).toHaveBeenCalledWith('mart_paid_channel_daily', ['111', '222'])
    expect(vi.mocked(martFreshThrough).mock.calls.map((c) => c[0])).not.toContain('mart_paid_channel_daily')
    // Read to the freshest channel; Meta's previous period ends 22 days early, Google's 20.
    expect(readDeliveryDaily).toHaveBeenCalledWith(['111', '222'], { start: CUR, end: '2026-11-10' })
    expect(readDeliveryDaily).toHaveBeenCalledWith(['111', '222'], { start: PREV, end: '2026-10-11' })
    expect(s.kpis.spend?.current).toEqual({ value: 80 + 200 })
    expect(s.kpis.spend?.previous).toEqual({ value: 80 + 200 }) // not 100 + 200: Meta's Oct 10 and 11 are cut
    expect(s.channels.map((c) => [c.channel, c.spend])).toEqual([['meta', 80], ['google-ads', 200]])
    // ROAS over days 1-8, the earliest channel's date: 240 ÷ (80 + 160).
    expect(s.kpis.roas?.current).toEqual({ value: 1 })
    expect(s.kpis.revenue?.current).toEqual({ value: 300 })
    expect(s.trend.find((t) => t.bucket === '2026-11-09')).toMatchObject({ spend: 20, roas: null })
    expect(s.freshness).toEqual([
      { source: 'platform', through: '2026-11-08' },
      { source: 'triple_whale', through: '2026-12-02' },
    ])
  })

  test('exec: pacing runs to the earliest connector date', async () => {
    h.channelFresh = { mart_paid_channel_daily: { meta: '2026-11-28', 'google-ads': '2026-12-02' } }
    await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(readDeliveryDaily).toHaveBeenCalledWith(['111', '222'], { start: '2026-11-01', end: '2026-11-28' })
  })

  test('channel tab: the channel\'s own date, not another connector\'s', async () => {
    h.channelFresh = { mart_paid_channel_daily: { meta: '2026-11-08', 'google-ads': '2026-11-30' } }
    const t = await getChannelTab(makeClient(), 'meta', RANGES, 'day', { level: 'campaign' })
    expect(readChannelFreshThrough).toHaveBeenCalledWith('mart_paid_channel_daily', ['111'])
    expect(readChannelFreshThrough).not.toHaveBeenCalledWith('mart_paid_geo_daily', expect.anything())
    expect(readDeliveryDaily).toHaveBeenCalledWith(['111'], { start: CUR, end: '2026-11-08' })
    expect(t.freshness).toEqual([{ source: 'platform', through: '2026-11-08' }, { source: 'triple_whale', through: '2026-12-02' }])
    const g = await getChannelTab(makeClient(), 'google-ads', RANGES, 'day', { level: 'campaign' })
    expect(g.freshness[0]).toEqual({ source: 'platform', through: '2026-11-30' })
  })

  test('market view: the geo mart\'s own date for the channel; the unplaced gap compares the same days', async () => {
    h.channelFresh = {
      mart_paid_channel_daily: { 'google-ads': '2026-11-10' },
      mart_paid_geo_daily: { 'google-ads': '2026-11-05' },
    }
    h.delivery[CUR] = days(CUR, 10).map((date) => dr('google-ads', 20, { date }))
    h.geo = [{ country: 'US', spend: 80, impressions: null, clicks: null, platformPurchases: null, platformRevenue: null }]
    const t = await getChannelTab(makeClient(), 'google-ads', RANGES, 'day', { level: 'market' })
    expect(readChannelFreshThrough).toHaveBeenCalledWith('mart_paid_geo_daily', ['222'])
    expect(readGeo).toHaveBeenCalledWith(['222'], 'google-ads', { start: CUR, end: '2026-11-05' })
    // Days 1-5 hold 100 of spend; the countries hold 80. Not 200 - 80.
    expect(t.breakdown.unattributed).toMatchObject({ spend: 20 })
    expect(t.kpis.spend?.current).toEqual({ value: 200 })
    expect(t.freshness).toContainEqual({ source: 'market', through: '2026-11-05' })
  })
})

describe('the joint span (M7)', () => {
  test('neither outcomes nor shop totals from Triple Whale: ratios are not cut to Triple Whale\'s date', async () => {
    h.fresh = { mart_paid_channel_daily: '2026-11-10', mart_shop_daily: '2026-11-05' }
    h.delivery[CUR] = days(CUR, 10).map((date) => dr('meta', 10, { date }))
    h.outcomes[CUR] = days(CUR, 10).map((date, i) => out('meta', i < 5 ? 10 : 50, 1, { date }))
    const client = makeClient({ paidMediaConfig: { ...CONFIG, attributionSource: 'platform', shopTotalsSource: 'shopify' } })
    const s = await getExecSummary(client, RANGES, 'day', TODAY)
    expect(s.kpis.roas?.current).toEqual({ value: 3 }) // 300 ÷ 100 over all ten days, not 50 ÷ 50 over five
  })
})

describe('prorated budget (spec 7.1)', () => {
  const budget = (month: string, target: number, channel: PaidMediaGoal['channel'] = null) =>
    goal({ month, channel, metric: 'spend_budget', target, direction: 'lower' })

  test('a range other than month to date gets the monthly budget prorated by days', async () => {
    h.goals = [budget('2026-11-01', 30000), budget('2026-11-01', 999, 'meta')]
    expect((await getExecSummary(makeClient(), RANGES, 'day', TODAY)).rangeBudget).toEqual({ value: 30000 })
    h.goals = [budget('2026-11-01', 30000), budget('2026-12-01', 31000)]
    const span: PaidRanges = { ...RANGES, current: { start: '2026-11-21', end: '2026-12-02' } }
    expect((await getExecSummary(makeClient(), span, 'day', TODAY)).rangeBudget?.value).toBeCloseTo(10000 + 2000, 6)
  })

  test('a month without a client-wide budget is "No budget" with the month named', async () => {
    h.goals = [budget('2026-11-01', 999, 'meta')]
    expect((await getExecSummary(makeClient(), RANGES, 'day', TODAY)).rangeBudget).toEqual({ value: null, reason: 'No budget set for November 2026' })
  })

  test('month to date has no prorated budget: the pacing card covers it', async () => {
    h.goals = [budget('2026-12-01', 31000)]
    const mtd: PaidRanges = {
      current: { start: MTD, end: '2026-12-02' },
      previous: { start: '2026-11-29', end: '2026-11-30' },
      previousYear: { start: '2025-12-01', end: '2025-12-02' },
    }
    const s = await getExecSummary(makeClient(), mtd, 'day', TODAY)
    expect(s.rangeBudget).toBeNull()
    expect(s.pacing?.budget).toBe(31000)
  })
})

describe('channel goal status (A6 amended, M5)', () => {
  test('a channel never takes the client-wide goal: no channel row is "no goal"', async () => {
    seedHappyPath()
    h.goals = [goal({ metric: 'roas', target: 3 }), goal({ metric: 'cpa', target: 1, direction: 'lower' })]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.channels.every((c) => c.status === 'no_goal')).toBe(true)
  })

  test('a goal set with no value to judge is "no data", with the reason', async () => {
    h.delivery[CUR] = [dr('meta', 100)]
    h.goals = [goal({ channel: 'meta', metric: 'roas', target: 3 })]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.channels[0]).toMatchObject({ channel: 'meta', status: 'no_data', statusReason: 'No Triple Whale data for this range' })
  })

  test('a judged goal outranks one with no data', async () => {
    h.delivery[CUR] = [dr('meta', 100)]
    h.outcomes[CUR] = [out('meta', 400, 0)] // ROAS 4, CPA has no purchases to divide by
    h.goals = [goal({ channel: 'meta', metric: 'roas', target: 3 }), goal({ channel: 'meta', metric: 'cpa', target: 20, direction: 'lower' })]
    const s = await getExecSummary(makeClient(), RANGES, 'day', TODAY)
    expect(s.channels[0].status).toBe('on_track')
  })
})
