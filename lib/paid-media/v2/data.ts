// The Paid Media loaders (pilot 7.1, 7.2): every number the Executive Summary and the channel tabs show, assembled
// from the mart reads, the metric maths, the comparison spans and the goals. A missing number is null with a reason.
import { format } from 'date-fns'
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
  type DeliveryRow,
  type Drill,
  type GeoRow,
  type Level,
  type OutcomeRow,
  type ShopRow,
  type SpendMirrorRow,
} from '@/lib/bq/paid-media'
import { martFreshThrough } from '@/lib/bq/freshness'
import { metaAccount } from '@/lib/bq/meta'
import type { Client, PaidMediaChannel, PaidMediaConfig, PaidMediaGoal } from '@/lib/db/schema'
import { getGoals, goalStatus, goalTarget, pacing, prorate, type GoalStatus, type Pacing } from './goals'
import { EMPTY_PARTS, metricValue, ratio, sumParts, type MetricId, type Parts } from './metrics'
import { alignToFresh, bucketStart, isEmptySpan, type Granularity, type PaidRanges, type Span } from './ranges'
import { PAID_MEDIA_V2_TABS } from './tabs'

export interface Sourced<T> { value: T | null; reason?: string }
export interface Compared { current: Sourced<number>; previous: Sourced<number>; previousYear: Sourced<number> }
/**
 * `reason` is set when the source could not be read at all (`through` is then null). 'market' is the channel tab's
 * country breakdown, listed only when its mart is behind the channel's.
 */
export interface Freshness { source: 'platform' | 'triple_whale' | 'market'; through: string | null; reason?: string }
export interface ExecSummary {
  kpis: Partial<Record<MetricId, Compared>>
  trend: { bucket: string; spend: number | null; revenue: number | null; purchases: number | null; roas: number | null; cpa: number | null }[]
  /** `statusReason` says why a 'no_data' status has no value to judge, where that is known. */
  channels: { channel: string; label: string; via: 'platform' | 'triple_whale'; spend: number | null; revenue: number | null; purchases: number | null; cpa: number | null; aov: number | null; roas: number | null; shareOfSpend: number | null; status: GoalStatus; statusReason?: string; href: string | null }[]
  pacing: Pacing | null
  /** The client-wide monthly budget prorated by days over the selected range (spec 7.1); null on a month-to-date range, which the pacing card covers. */
  rangeBudget: Sourced<number> | null
  freshness: Freshness[]
  sources: { attribution: PaidMediaConfig['attributionSource']; shopTotals: PaidMediaConfig['shopTotalsSource'] }
}
export type BreakdownRow = Parts & { key: string | null; name: string; href: string | null }
export interface ChannelTab {
  channel: PaidMediaChannel
  /** No spend in the range. */
  empty: boolean
  /** A metric null in all three spans for no known reason is left out. */
  kpis: Partial<Record<MetricId, Compared>>
  trend: { bucket: string; current: Parts; previous: Parts }[]
  /** `outcomes` says where the rows' revenue and purchases come from; 'platform' is platform-reported (D12). */
  breakdown: { level: Level | 'market'; outcomes: 'triple_whale' | 'platform'; rows: BreakdownRow[]; unattributed: Parts | null }
  freshness: Freshness[]
}

type ConnectorChannel = 'meta' | 'google-ads'
/** Channels the pilot pulls from their own connector (D7). Every other channel reaches spend through the mirror (D16). */
const CONNECTOR_CHANNELS: ConnectorChannel[] = ['meta', 'google-ads']

/**
 * The level Triple Whale outcomes join platform rows at, per channel; deeper rows show platform-reported outcomes,
 * labelled. 'ad' unless the warehouse probe (warehouse Task 6) found the channel's ids don't match Triple Whale's.
 */
export const TW_JOIN_LEVEL: Record<ConnectorChannel, Level> = { meta: 'ad', 'google-ads': 'ad' }

const REASON = {
  noShop: 'No Triple Whale shop set for this client',
  noTwData: 'No Triple Whale data for this range',
  shopify: 'Shop totals from Shopify are not connected yet',
  mixed: 'Mixed currencies',
  noPlatformData: 'No platform data for this range',
  notYet: 'No data for this range yet',
  twUnavailable: 'Triple Whale data is not available yet',
  history: (date: string) => `History starts ${date}`,
  noBudget: (month: string) => `No budget set for ${format(new Date(`${month}T00:00:00`), 'MMMM yyyy')}`,
}

const SPANS = ['current', 'previous', 'previousYear'] as const
type SpanKey = (typeof SPANS)[number]
const LEVEL_DEPTH: Record<Level, number> = { campaign: 0, ad_set: 1, ad: 2 }
const NEXT_LEVEL: Partial<Record<Level, Level>> = { campaign: 'ad_set', ad_set: 'ad' }
/** Under a cent, a spend gap is float noise, not unplaced spend. */
const UNPLACED_MIN = 0.005

const LABELS: Record<PaidMediaChannel, string> = {
  meta: 'Meta',
  'google-ads': 'Google Ads',
  snapchat: 'Snapchat',
  axon: 'AppLovin',
  linkedin: 'LinkedIn',
  tiktok: 'TikTok',
  'tiktok-shop': 'TikTok Shop',
  blitz: 'Blitz',
}

export function channelLabel(channel: string): string {
  if (channel.startsWith('other:')) return `Other (${channel.slice('other:'.length)})`
  if (Object.hasOwn(LABELS, channel)) return LABELS[channel as PaidMediaChannel]
  return channel.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

export function paidAccounts(client: Client): Record<ConnectorChannel, string[]> {
  const meta = client.metaConfig?.metaAdAccountId
  const google = client.paidSearchConfig?.googleAdsAccountId
  return { meta: meta ? [metaAccount(meta)] : [], 'google-ads': google ? [google] : [] }
}

// ---- helpers -------------------------------------------------------------------------------------------------------

const DAY_MS = 86_400_000
function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
}
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
}
const monthOf = (iso: string): string => `${iso.slice(0, 7)}-01`

/** The earlier of two fresh-through dates; a source with none does not hold the other back. */
function earlier(a: string | null, b: string | null): string | null {
  if (a === null) return b
  if (b === null) return a
  return a < b ? a : b
}

/** The earliest and latest of the given fresh-through dates; a channel with none (no rows) is left out. */
function freshBounds(dates: (string | null)[]): { earliest: string | null; latest: string | null } {
  const known = dates.filter((d): d is string => d !== null).sort()
  return { earliest: known[0] ?? null, latest: known.at(-1) ?? null }
}

/** The first of each month `span` touches ('yyyy-mm-01'). */
function monthsIn(span: Span): string[] {
  const out: string[] = []
  for (let m = monthOf(span.start); m <= span.end; m = monthOf(addDays(m, 32))) out.push(m)
  return out
}

type TwResult<T> = { ok: true; value: T } | { ok: false }

/**
 * Runs one Triple Whale read. A failure (its marts can land later than the platforms', or not exist yet) becomes
 * `{ ok: false }` with a warning naming the client and the call, so the platform figures still render.
 */
function twReader(slug: string) {
  const state = { failed: false }
  const read = async <T>(call: string, fn: () => Promise<T>): Promise<TwResult<T>> => {
    try {
      return { ok: true, value: await fn() }
    } catch {
      state.failed = true
      console.warn(`[paid-media] Triple Whale read failed: client=${slug} call=${call}`)
      return { ok: false }
    }
  }
  return { read, state }
}

function twFreshness(fresh: string | null, failed: boolean): Freshness {
  return failed ? { source: 'triple_whale', through: null, reason: REASON.twUnavailable } : { source: 'triple_whale', through: fresh }
}

/** Daily rows on or before `end`. */
function upTo<T extends { date?: string }>(rows: T[], end: string): T[] {
  return rows.filter((r) => r.date !== undefined && r.date <= end)
}

/** Null only when every value is null. */
function sumNullable(values: (number | null)[]): number | null {
  let sum: number | null = null
  for (const v of values) if (v !== null) sum = (sum ?? 0) + v
  return sum
}

function requireConfig(client: Client): PaidMediaConfig {
  if (!client.paidMediaConfig) throw new Error(`paid_media_config missing for ${client.slug}`)
  return client.paidMediaConfig
}

/** Why a source is not read for a span: not fresh that far, or a comparison that starts before its history. */
function spanBlock(span: Span, firstDate: string | null, key: SpanKey): string | undefined {
  if (isEmptySpan(span)) return REASON.notYet
  if (key !== 'current' && firstDate && span.start < firstDate) return REASON.history(firstDate)
  return undefined
}

/** One source in one span: `blocked` nulls every metric using it; `noRows` explains a null that is otherwise unexplained. */
interface SourceState { blocked?: string; noRows?: string }

function sourced(states: SourceState[], compute: () => number | null, mixed = false): Sourced<number> {
  const blocked = states.find((s) => s.blocked)?.blocked
  if (blocked) return { value: null, reason: blocked }
  if (mixed) return { value: null, reason: REASON.mixed }
  const value = compute()
  if (value !== null) return { value }
  const why = states.find((s) => s.noRows)?.noRows
  return why ? { value: null, reason: why } : { value: null }
}

function deliveryParts(r: DeliveryRow): Parts {
  return {
    ...EMPTY_PARTS,
    spend: r.spend, impressions: r.impressions, clicks: r.clicks, linkClicks: r.linkClicks,
    landingPageViews: r.landingPageViews, addToCart: r.addToCart, checkouts: r.checkouts,
    platformPurchases: r.platformPurchases, platformRevenue: r.platformRevenue,
  }
}
function outcomeParts(r: OutcomeRow): Parts {
  return { ...EMPTY_PARTS, purchases: r.purchases, revenue: r.revenue, ncPurchases: r.ncPurchases, ncRevenue: r.ncRevenue }
}
/** Delivery fields from the platform, outcome fields from the outcome rows. */
function joinParts(delivery: Parts, outcomes: Parts): Parts {
  return { ...delivery, purchases: outcomes.purchases, revenue: outcomes.revenue, ncPurchases: outcomes.ncPurchases, ncRevenue: outcomes.ncRevenue }
}

/** Bucket starts covering `start` through `end`, in order. */
function buckets(start: string, end: string, grain: Granularity): string[] {
  const out: string[] = []
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const b = bucketStart(d, grain)
    if (out.at(-1) !== b) out.push(b)
  }
  return out
}

/** Trends run from the range start to the freshest source's end, so there are no trailing empty buckets. */
function trendEnd(ranges: PaidRanges, aligned: PaidRanges[]): string {
  const ends = aligned.map((a) => a.current).filter((s) => !isEmptySpan(s)).map((s) => s.end)
  return ends.length ? ends.reduce((a, b) => (a > b ? a : b)) : addDays(ranges.current.start, -1)
}

function groupBy<T>(rows: readonly T[], key: (r: T) => string | undefined): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const r of rows) {
    const k = key(r)
    if (k === undefined) continue
    const list = out.get(k)
    if (list) list.push(r)
    else out.set(k, [r])
  }
  return out
}

/** A goal with no value to judge ranks below every judged one: a known status is the more useful thing to show. */
const STATUS_RANK: Record<GoalStatus, number> = { no_goal: 0, no_data: 1, on_track: 2, watch: 3, off_track: 4 }

/** The worst of the ROAS and CPA statuses among the goals set for the channel; 'no_goal' when neither is set. */
function channelStatus(goals: PaidMediaGoal[], channel: string, month: string, roas: number | null, cpa: number | null): GoalStatus {
  let worst: GoalStatus = 'no_goal'
  for (const [metric, value] of [['roas', roas], ['cpa', cpa]] as const) {
    const t = goalTarget(goals, metric, channel, month)
    if (!t) continue
    const s = goalStatus(value, t.target, t.direction)
    if (STATUS_RANK[s] > STATUS_RANK[worst]) worst = s
  }
  return worst
}

// ---- Executive Summary ---------------------------------------------------------------------------------------------

interface ExecSpan {
  /** Connector channels only. */
  delivery: DeliveryRow[]
  outcomes: OutcomeRow[]
  /** Channels without a connector only (D16). */
  mirror: SpendMirrorRow[]
  shop: ShopRow[]
  /** `platform` covers sums (each channel's own span); `platformJoint` ratios (the earliest channel's span). */
  state: { platform: SourceState; platformJoint: SourceState; outcomes: SourceState; mirror: SourceState; shop: SourceState }
}

const EXEC_KPIS: MetricId[] = ['spend', 'revenue', 'purchases', 'cpa', 'nc_cpa', 'roas', 'nc_roas', 'mer', 'aov', 'new_customers']
/** Blended KPIs that add or divide amounts from different accounts or the shop: null when currencies differ (D14). */
const CURRENCY_MIXING = new Set<MetricId>(['spend', 'cpa', 'nc_cpa', 'roas', 'nc_roas', 'mer'])

export async function getExecSummary(client: Client, ranges: PaidRanges, grain: Granularity, today: string): Promise<ExecSummary> {
  const cfg = requireConfig(client)
  const accountsByChannel = paidAccounts(client)
  const connectors = CONNECTOR_CHANNELS.filter((c) => cfg.channels.includes(c))
  const accounts = connectors.flatMap((c) => accountsByChannel[c])
  const isConnector = (channel: string) => (connectors as string[]).includes(channel)
  const shopId = client.triplewhaleShopId
  const twOutcomes = cfg.attributionSource === 'triple_whale'
  const twShop = cfg.shopTotalsSource === 'triple_whale'

  const tw = twReader(client.slug)
  const [channelFresh, twFreshRead, platformFirst, twFirstRead] = await Promise.all([
    readChannelFreshThrough('mart_paid_channel_daily', accounts),
    shopId ? tw.read('martFreshThrough(mart_shop_daily)', () => martFreshThrough('mart_shop_daily')) : null,
    readFirstDate('mart_paid_channel_daily', accounts),
    shopId ? tw.read('readFirstDate(mart_shop_daily)', () => readFirstDate('mart_shop_daily', [shopId])) : null,
  ])
  const twDown = twFreshRead?.ok === false || twFirstRead?.ok === false
  const twFresh = twFreshRead?.ok ? twFreshRead.value : null
  const twFirst = twFirstRead?.ok ? twFirstRead.value : null
  // Each connector is fresh through its own date, so one missing a night is not hidden by another. Sums read to the
  // freshest and keep each channel's rows to its own span; ratios and the platform notice use the earliest.
  const freshOf = (channel: string) => channelFresh[channel] ?? null
  const { earliest: platformFresh, latest: platformLatest } = freshBounds(connectors.map(freshOf))
  const pSpans = alignToFresh(ranges, platformFresh)
  const pWide = alignToFresh(ranges, platformLatest)
  const ownSpans = new Map(connectors.map((c) => [c as string, alignToFresh(ranges, freshOf(c))]))
  /** Platform rows of a span kept to their channel's own span (a non-connector channel to the earliest). */
  const ownCut = <T extends { channel: string; date?: string }>(rows: T[], key: SpanKey): T[] =>
    rows.filter((r) => r.date !== undefined && r.date <= (ownSpans.get(r.channel) ?? pSpans)[key].end)
  const tSpans = alignToFresh(ranges, twFresh)
  // A ratio of platform and Triple Whale numbers covers only the days both are fresh through; only when the outcomes
  // or the shop totals come from Triple Whale (otherwise its date would cut ratios that hold none of its numbers).
  const twJoint = !!shopId && (twOutcomes || twShop)
  const jSpans = alignToFresh(ranges, twJoint ? earlier(platformFresh, twFresh) : platformFresh)

  // Pacing is the month the platforms are fresh through, never later than yesterday (pilot 7.1).
  const yesterday = addDays(today, -1)
  const through = platformFresh && platformFresh < yesterday ? platformFresh : yesterday
  const paceMonth = monthOf(through)
  const mtd: Span = { start: paceMonth, end: through }
  const goalMonth = monthOf(ranges.current.end)

  const loadSpan = async (key: SpanKey): Promise<ExecSpan> => {
    const pBlock = spanBlock(pWide[key], platformFirst, key)
    const pJointBlock = spanBlock(pSpans[key], platformFirst, key)
    const tBlock = !shopId ? REASON.noShop : twDown ? REASON.twUnavailable : spanBlock(tSpans[key], twFirst, key)
    const oBlock = twOutcomes ? tBlock : pBlock
    const sBlock = twShop ? tBlock : REASON.shopify
    // No shop means no mirror spend to add, not a missing number; a shop the span can't read does block the total.
    const mBlock = shopId ? tBlock : undefined
    const [delivery, outcomes, mirror, shop] = await Promise.all([
      pBlock ? null : readDeliveryDaily(accounts, pWide[key]),
      oBlock ? null
        : twOutcomes ? tw.read('readOutcomesDaily(triple_whale)', () => readOutcomesDaily('triple_whale', { shopId, accounts }, tSpans[key]))
          : readOutcomesDaily('platform', { shopId: null, accounts }, pWide[key]).then((value) => ({ ok: true as const, value: ownCut(value, key) })),
      mBlock || !shopId ? null : tw.read('readSpendMirrorDaily', () => readSpendMirrorDaily(shopId, tSpans[key])),
      sBlock || !shopId ? null : tw.read('readShopDaily', () => readShopDaily('triple_whale', shopId, tSpans[key])),
    ])
    const rows = <T>(r: TwResult<T[]> | null): T[] | null => (r?.ok ? r.value : null)
    const failed = (r: TwResult<unknown> | null, block: string | undefined) => (r?.ok === false ? REASON.twUnavailable : block)
    const o = rows(outcomes)
    const m = rows(mirror)
    const sh = rows(shop)
    const noOutcomes = twOutcomes ? REASON.noTwData : REASON.noPlatformData
    const d = ownCut((delivery ?? []).filter((r) => isConnector(r.channel)), key)
    const noPlatformRows = delivery && d.length === 0 ? REASON.noPlatformData : undefined
    return {
      delivery: d,
      outcomes: o ?? [],
      mirror: (m ?? []).filter((r) => !isConnector(r.channel)),
      shop: sh ?? [],
      state: {
        platform: { blocked: pBlock, noRows: noPlatformRows },
        platformJoint: { blocked: pBlock ?? pJointBlock, noRows: noPlatformRows },
        outcomes: { blocked: failed(outcomes, oBlock), noRows: o?.length === 0 ? noOutcomes : undefined },
        mirror: { blocked: failed(mirror, mBlock) },
        shop: { blocked: failed(shop, sBlock), noRows: sh?.length === 0 ? REASON.noTwData : undefined },
      },
    }
  }

  const loadPacing = async () => {
    // While Triple Whale can't be read, pacing spend is connector spend only.
    const [delivery, mirror, shop] = await Promise.all([
      readDeliveryDaily(accounts, mtd),
      shopId && !twDown ? tw.read('readSpendMirrorDaily(pacing)', () => readSpendMirrorDaily(shopId, mtd)) : null,
      shopId && twShop && !twDown ? tw.read('readShopDaily(pacing)', () => readShopDaily('triple_whale', shopId, mtd)) : null,
    ])
    return {
      spend: sumNullable([
        ...delivery.filter((r) => isConnector(r.channel)).map((r) => r.spend),
        ...(mirror?.ok ? mirror.value : []).filter((r) => !isConnector(r.channel)).map((r) => r.spend),
      ]),
      revenue: shop?.ok ? sumNullable(shop.value.map((r) => r.totalSales)) : null,
    }
  }

  const [spans, mtdTotals, goals] = await Promise.all([
    Promise.all(SPANS.map(loadSpan)),
    loadPacing(),
    getGoals(client.id, [...new Set([paceMonth, goalMonth, ...monthsIn(ranges.current)])]),
  ])

  /** Paid channels in a span: the connectors plus every channel the mirror shows spend for. */
  const paidChannels = (s: ExecSpan) => new Set<string>([...connectors, ...s.mirror.map((r) => r.channel)])
  /** A span's rows cut to `end` (the joint span), or as read (each source's own span). */
  const cutSpan = (s: ExecSpan, end: string): ExecSpan =>
    ({ ...s, delivery: upTo(s.delivery, end), outcomes: upTo(s.outcomes, end), mirror: upTo(s.mirror, end), shop: upTo(s.shop, end) })
  const summarize = (s: ExecSpan) => {
    const paid = paidChannels(s)
    const platformSpend = sumNullable(s.delivery.map((r) => r.spend))
    const outcomes = sumParts(s.outcomes.filter((r) => paid.has(r.channel)).map(outcomeParts))
    return {
      s,
      blended: { ...joinParts(EMPTY_PARTS, outcomes), spend: sumNullable([platformSpend, ...s.mirror.map((r) => r.spend)]) },
      shopSales: sumNullable(s.shop.map((r) => r.totalSales)),
      orders: sumNullable(s.shop.map((r) => r.orders)),
      newCustomers: sumNullable(s.shop.map((r) => r.newCustomers)),
      mixed: new Set([...s.delivery.map((r) => r.currency), ...s.shop.map((r) => r.currency)].filter((c) => c !== null)).size > 1,
    }
  }
  type Summary = ReturnType<typeof summarize>
  const [cur, prev, yoy] = spans.map(summarize)
  const [curJ, prevJ, yoyJ] = spans.map((s, i) => summarize(cutSpan(s, jSpans[SPANS[i]].end)))

  /** `own`: each source over its own span; `joint`: over the span every source is fresh through. */
  const kpiFor = (id: MetricId, own: Summary, joint: Summary): Sourced<number> => {
    const { platform, platformJoint, outcomes, mirror, shop } = own.s.state
    const mixed = CURRENCY_MIXING.has(id) && own.mixed
    switch (id) {
      case 'revenue':
      case 'purchases':
        return sourced([outcomes], () => metricValue(id, own.blended))
      case 'aov': // shop AOV, shop total sales ÷ orders (product spec P2: shop totals feed MER and AOV)
        return sourced([shop], () => metricValue(id, { ...EMPTY_PARTS, revenue: own.shopSales, purchases: own.orders }))
      case 'new_customers':
        return sourced([shop], () => metricValue(id, EMPTY_PARTS, { newCustomers: own.newCustomers }))
      case 'mer':
        return sourced([shop, platformJoint, mirror], () => metricValue(id, joint.blended, { shopSales: joint.shopSales, totalSpend: joint.blended.spend }, 'summary'), mixed)
      case 'spend': {
        // A sum, not a ratio: connector spend over the platform span plus mirror spend over Triple Whale's. A mirror
        // that can't be read leaves connector spend only (its freshness entry says why).
        const spendMirror = mirror.blocked === REASON.twUnavailable ? {} : mirror
        return sourced([platform, spendMirror], () => metricValue(id, own.blended), mixed)
      }
      default:
        return sourced([platformJoint, mirror, outcomes], () => metricValue(id, joint.blended, {}, 'summary'), mixed)
    }
  }
  const kpis: ExecSummary['kpis'] = {}
  for (const id of EXEC_KPIS) kpis[id] = { current: kpiFor(id, cur, curJ), previous: kpiFor(id, prev, prevJ), previousYear: kpiFor(id, yoy, yoyJ) }

  const curPaid = paidChannels(cur.s)
  const dayBucket = (date: string | undefined) => (date ? bucketStart(date, grain) : undefined)
  // Spend, revenue and purchases points are sums over each source's own span; ROAS and CPA points are ratios across
  // sources, so they come from the joint span.
  const spendBy = (s: ExecSpan) => groupBy([...s.delivery, ...s.mirror], (r) => dayBucket(r.date))
  const paidOutcomesBy = (s: ExecSpan) => groupBy(s.outcomes.filter((r) => curPaid.has(r.channel)), (r) => dayBucket(r.date))
  const ownSpend = spendBy(cur.s)
  const jointSpend = spendBy(curJ.s)
  const ownOutcomes = paidOutcomesBy(cur.s)
  const jointOutcomes = paidOutcomesBy(curJ.s)
  const trendBuckets = buckets(ranges.current.start, trendEnd(ranges, shopId ? [pWide, tSpans] : [pWide]), grain)
  const trend: ExecSummary['trend'] = trendBuckets.map((bucket) => {
    const spend = sumNullable((ownSpend.get(bucket) ?? []).map((r) => r.spend))
    const o = sumParts((ownOutcomes.get(bucket) ?? []).map(outcomeParts))
    const p = {
      ...joinParts(EMPTY_PARTS, sumParts((jointOutcomes.get(bucket) ?? []).map(outcomeParts))),
      spend: sumNullable((jointSpend.get(bucket) ?? []).map((r) => r.spend)),
    }
    return {
      bucket,
      spend: cur.mixed ? null : spend,
      revenue: o.revenue,
      purchases: o.purchases,
      roas: cur.mixed ? null : metricValue('roas', p),
      cpa: cur.mixed ? null : metricValue('cpa', p),
    }
  })

  const tabChannels = new Set<string>(PAID_MEDIA_V2_TABS.flatMap((t) => (t.channel ? [t.channel] : [])))
  const outcomesByChannel = groupBy(cur.s.outcomes, (r) => r.channel)
  // Under Triple Whale attribution a row's ratios mix sources, so they use the joint span; spend, revenue and
  // purchases stay on their own source's span.
  const ratioSpan = twOutcomes ? curJ.s : cur.s
  const ratioOutcomes = groupBy(ratioSpan.outcomes, (r) => r.channel)
  const ratioSpend = (channel: string) =>
    sumNullable([...ratioSpan.delivery, ...ratioSpan.mirror].filter((r) => r.channel === channel).map((r) => r.spend))
  /** Why a channel's ROAS and CPA may have no value, where the sources say: a blocked read, then no outcome rows. */
  const statusWhy = (channel: string): string | undefined => {
    const st = cur.s.state
    return st.outcomes.blocked ?? (isConnector(channel) ? st.platformJoint.blocked : st.mirror.blocked)
      ?? (outcomesByChannel.has(channel) ? undefined : st.outcomes.noRows ?? (twOutcomes ? REASON.noTwData : REASON.noPlatformData))
  }
  const channelRow = (channel: string, via: 'platform' | 'triple_whale', spend: number | null): ExecSummary['channels'][number] => {
    const o = sumParts((outcomesByChannel.get(channel) ?? []).map(outcomeParts))
    const p = { ...joinParts(EMPTY_PARTS, sumParts((ratioOutcomes.get(channel) ?? []).map(outcomeParts))), spend: ratioSpend(channel) }
    const roas = metricValue('roas', p)
    const cpa = metricValue('cpa', p)
    const status = channelStatus(goals, channel, goalMonth, roas, cpa)
    const why = status === 'no_data' ? statusWhy(channel) : undefined
    return {
      channel,
      label: channelLabel(channel),
      via,
      spend,
      revenue: o.revenue,
      purchases: o.purchases,
      cpa,
      aov: metricValue('aov', p),
      roas,
      shareOfSpend: cur.mixed ? null : ratio(spend, cur.blended.spend),
      status,
      ...(why ? { statusReason: why } : {}),
      href: via === 'platform' && tabChannels.has(channel) ? `?section=paid-media&subsection=${channel}` : null,
    }
  }
  const deliveryByChannel = groupBy(cur.s.delivery, (r) => r.channel)
  const mirrorByChannel = groupBy(cur.s.mirror, (r) => r.channel)
  const channels = [
    ...connectors.map((c) => channelRow(c, 'platform', sumNullable((deliveryByChannel.get(c) ?? []).map((r) => r.spend)))),
    ...[...mirrorByChannel]
      .map(([c, rows]) => channelRow(c, 'triple_whale', sumNullable(rows.map((r) => r.spend))))
      .sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0)),
  ]

  const budget = goals.find((g) => g.metric === 'spend_budget' && g.month === paceMonth && g.channel === null)?.target ?? null
  const merGoal = goalTarget(goals, 'mer', null, paceMonth)?.target ?? null
  // Month to date is the pacing card's own span; any other range gets the monthly budget prorated by days (spec 7.1).
  const monthToDate = ranges.current.start === paceMonth && ranges.current.end >= through
  const prorated = monthToDate ? null : prorate(goals, 'spend_budget', null, ranges.current)
  const unbudgeted = monthsIn(ranges.current).find((m) => !goals.some((g) => g.metric === 'spend_budget' && g.month === m && g.channel === null))
  const rangeBudget: Sourced<number> | null = monthToDate ? null
    : prorated !== null ? { value: prorated }
      : { value: null, reason: unbudgeted ? REASON.noBudget(unbudgeted) : REASON.notYet }

  return {
    kpis,
    trend,
    channels,
    pacing: accounts.length || shopId ? pacing(paceMonth, through, budget, mtdTotals.spend, mtdTotals.revenue, merGoal) : null,
    rangeBudget,
    freshness: [
      { source: 'platform', through: platformFresh },
      ...(shopId ? [twFreshness(twFresh, tw.state.failed)] : []),
    ],
    sources: { attribution: cfg.attributionSource, shopTotals: cfg.shopTotalsSource },
  }
}

// ---- Channel tab ---------------------------------------------------------------------------------------------------

const CHANNEL_KPIS: MetricId[] = [
  'spend', 'revenue', 'purchases', 'cpa', 'aov', 'roas', 'impressions', 'cpm', 'clicks', 'ctr', 'cpc',
  'landing_page_views', 'add_to_cart', 'checkouts', 'cvr', 'platform_purchases', 'platform_revenue',
]
const OUTCOME_ONLY = new Set<MetricId>(['revenue', 'purchases', 'aov'])
const BOTH_SOURCES = new Set<MetricId>(['cpa', 'roas', 'cvr'])

interface ChannelSpan {
  delivery: DeliveryRow[]
  outcomes: OutcomeRow[]
  parts: Parts
  /** The same rows cut to the joint span, for metrics that combine sources. */
  jointParts: Parts
  state: { platform: SourceState; outcomes: SourceState }
}

/** The same page one level deeper; null for a key-less row and at ad level. */
function drillHref(channel: ConnectorChannel, level: Level, key: string | null, drill: Drill): string | null {
  const next = NEXT_LEVEL[level]
  if (key === null || !next) return null
  const p = new URLSearchParams({ section: 'paid-media', subsection: channel, level: next })
  if (level === 'campaign') p.set('campaign', key)
  else {
    if (drill.campaignId) p.set('campaign', drill.campaignId)
    p.set('adset', key)
  }
  return `?${p}`
}

export async function getChannelTab(
  client: Client,
  channel: ConnectorChannel,
  ranges: PaidRanges,
  grain: Granularity,
  view: { level: Level | 'market' } & Drill,
): Promise<ChannelTab> {
  const cfg = requireConfig(client)
  const accounts = paidAccounts(client)[channel]
  const shopId = client.triplewhaleShopId
  const twOutcomes = cfg.attributionSource === 'triple_whale'
  const readsTw = twOutcomes && !!shopId
  const level = view.level
  const drill: Drill = {}
  if (view.campaignId) drill.campaignId = view.campaignId
  if (view.adSetId) drill.adSetId = view.adSetId

  const tw = twReader(client.slug)
  const [channelFresh, geoFresh, twFreshRead, platformFirst, twFirstRead] = await Promise.all([
    readChannelFreshThrough('mart_paid_channel_daily', accounts),
    level === 'market' ? readChannelFreshThrough('mart_paid_geo_daily', accounts) : null,
    readsTw ? tw.read('martFreshThrough(mart_shop_daily)', () => martFreshThrough('mart_shop_daily')) : null,
    readFirstDate('mart_paid_channel_daily', accounts),
    readsTw && shopId ? tw.read('readFirstDate(mart_shop_daily)', () => readFirstDate('mart_shop_daily', [shopId])) : null,
  ])
  // This channel's own date, so another connector landing does not hide a night this one missed.
  const platformFresh = channelFresh[channel] ?? null
  // The market table covers the days both the geo mart and the channel's daily rows hold, so the unplaced gap
  // compares spend over the same days.
  const marketFresh = geoFresh?.[channel] ?? null
  const marketSpan = alignToFresh(ranges, earlier(platformFresh, marketFresh)).current
  const twDown = twFreshRead?.ok === false || twFirstRead?.ok === false
  const twFresh = twFreshRead?.ok ? twFreshRead.value : null
  const twFirst = twFirstRead?.ok ? twFirstRead.value : null
  const pSpans = alignToFresh(ranges, platformFresh)
  const tSpans = alignToFresh(ranges, twFresh)
  const oSpans = twOutcomes ? tSpans : pSpans
  // CPA, ROAS and CVR combine platform and Triple Whale numbers: they cover only the days both are fresh through.
  const jSpans = alignToFresh(ranges, readsTw ? earlier(platformFresh, twFresh) : platformFresh)
  const outcomeSource = twOutcomes ? 'triple_whale' as const : 'platform' as const
  const keys = { shopId: twOutcomes ? shopId : null, accounts }

  const blocks = (key: SpanKey) => {
    const platform = spanBlock(pSpans[key], platformFirst, key)
    const outcomes = !twOutcomes ? platform
      : !shopId ? REASON.noShop
        : twDown ? REASON.twUnavailable
          : spanBlock(tSpans[key], twFirst, key)
    return { platform, outcomes }
  }

  const loadSpan = async (key: SpanKey): Promise<ChannelSpan> => {
    const b = blocks(key)
    const [delivery, outcomesRead] = await Promise.all([
      b.platform ? null : readDeliveryDaily(accounts, pSpans[key]),
      b.outcomes ? null
        : twOutcomes ? tw.read('readOutcomesDaily(triple_whale)', () => readOutcomesDaily(outcomeSource, keys, oSpans[key]))
          : readOutcomesDaily(outcomeSource, keys, oSpans[key]).then((value) => ({ ok: true as const, value })),
    ])
    const outcomes = outcomesRead?.ok ? outcomesRead.value : null
    if (outcomesRead?.ok === false) b.outcomes = REASON.twUnavailable
    const d = (delivery ?? []).filter((r) => r.channel === channel)
    const o = (outcomes ?? []).filter((r) => r.channel === channel)
    const noOutcomes = twOutcomes ? REASON.noTwData : REASON.noPlatformData
    return {
      delivery: d,
      outcomes: o,
      parts: joinParts(sumParts(d.map(deliveryParts)), sumParts(o.map(outcomeParts))),
      jointParts: joinParts(sumParts(upTo(d, jSpans[key].end).map(deliveryParts)), sumParts(upTo(o, jSpans[key].end).map(outcomeParts))),
      state: {
        platform: { blocked: b.platform, noRows: delivery && d.length === 0 ? REASON.noPlatformData : undefined },
        outcomes: { blocked: b.outcomes, noRows: outcomes && o.length === 0 ? noOutcomes : undefined },
      },
    }
  }

  // Triple Whale outcomes join only down to TW_JOIN_LEVEL; the market view and deeper levels are platform-reported.
  const tableOutcomes: 'triple_whale' | 'platform' =
    level !== 'market' && twOutcomes && LEVEL_DEPTH[level] <= LEVEL_DEPTH[TW_JOIN_LEVEL[channel]] ? 'triple_whale' : 'platform'
  const current = blocks('current')
  const loadBreakdown = async (): Promise<{ delivery: DeliveryRow[]; outcomes: OutcomeRow[] | null; geo: GeoRow[] }> => {
    if (current.platform) return { delivery: [], outcomes: null, geo: [] }
    if (level === 'market') return { delivery: [], outcomes: null, geo: await readGeo(accounts, channel, marketSpan) }
    // Rows joining Triple Whale outcomes read both sides over the joint span, so their ratios agree with the tiles.
    // Without Triple Whale outcomes for the range, the rows are platform spend over the platform span.
    const joins = tableOutcomes === 'triple_whale' && !current.outcomes && !isEmptySpan(jSpans.current)
    const span = joins ? jSpans.current : pSpans.current
    const [delivery, outcomes] = await Promise.all([
      readDeliveryBreakdown(accounts, channel, span, level, drill),
      joins ? tw.read('readOutcomesBreakdown(triple_whale)', () => readOutcomesBreakdown('triple_whale', keys, channel, span, level, drill)) : null,
    ])
    return { delivery, outcomes: outcomes?.ok ? outcomes.value : null, geo: [] }
  }

  const [[cur, prev, yoy], table] = await Promise.all([Promise.all(SPANS.map(loadSpan)), loadBreakdown()])

  const kpiFor = (id: MetricId, s: ChannelSpan): Sourced<number> => {
    const { platform, outcomes } = s.state
    if (BOTH_SOURCES.has(id)) return sourced([platform, outcomes], () => metricValue(id, s.jointParts))
    return sourced(OUTCOME_ONLY.has(id) ? [outcomes] : [platform], () => metricValue(id, s.parts))
  }
  const kpis: ChannelTab['kpis'] = {}
  for (const id of CHANNEL_KPIS) {
    const c: Compared = { current: kpiFor(id, cur), previous: kpiFor(id, prev), previousYear: kpiFor(id, yoy) }
    if ([c.current, c.previous, c.previousYear].every((v) => v.value === null && !v.reason)) continue
    kpis[id] = c
  }

  // The previous period lines up with the current one day by day, then both fall into the current range's buckets.
  const offset = daysBetween(ranges.previous.start, ranges.current.start)
  const bucketed = (s: ChannelSpan, shift: number) => {
    const at = (date: string | undefined) => (date ? bucketStart(addDays(date, shift), grain) : undefined)
    const d = groupBy(s.delivery, (r) => at(r.date))
    const o = groupBy(s.outcomes, (r) => at(r.date))
    return (bucket: string) => joinParts(sumParts((d.get(bucket) ?? []).map(deliveryParts)), sumParts((o.get(bucket) ?? []).map(outcomeParts)))
  }
  const curAt = bucketed(cur, 0)
  const prevAt = bucketed(prev, offset)
  const lastDay = trendEnd(ranges, readsTw ? [pSpans, tSpans] : [pSpans])
  const trendBuckets = buckets(ranges.current.start, lastDay, grain)
  // With Triple Whale outcomes, a bucket holding any day past the joint fresh-through date keeps its spend but shows
  // no outcomes, so no ratio read from it divides spend and outcomes over different days.
  const pastJoint = (i: number) =>
    twOutcomes && (i + 1 < trendBuckets.length ? addDays(trendBuckets[i + 1], -1) : lastDay) > jSpans.current.end
  const noOutcomes = (p: Parts): Parts => joinParts(p, EMPTY_PARTS)
  const trend = trendBuckets.map((bucket, i) => {
    const current = curAt(bucket)
    const previous = prevAt(bucket)
    return pastJoint(i) ? { bucket, current: noOutcomes(current), previous: noOutcomes(previous) } : { bucket, current, previous }
  })

  const tabSpend = cur.parts.spend
  let rows: BreakdownRow[]
  let unattributed: Parts | null = null
  if (level === 'market') {
    rows = table.geo.map((g) => ({
      ...EMPTY_PARTS,
      spend: g.spend, impressions: g.impressions, clicks: g.clicks,
      platformPurchases: g.platformPurchases, platformRevenue: g.platformRevenue,
      purchases: g.platformPurchases, revenue: g.platformRevenue,
      key: g.country, name: g.country ?? '(unattributed)', href: null,
    }))
    // Google drops spend it cannot place in a country: show the gap rather than lose it, over the market table's days.
    const placed = sumNullable(table.geo.map((g) => g.spend)) ?? 0
    const marketSpend = sumNullable(upTo(cur.delivery, marketSpan.end).map((r) => r.spend))
    if (marketSpend !== null && marketSpend - placed > UNPLACED_MIN) unattributed = { ...EMPTY_PARTS, spend: marketSpend - placed }
  } else {
    const outcomeRows = table.outcomes ?? []
    const byKey = groupBy(outcomeRows, (r) => r.key)
    const rowKeys = new Set(table.delivery.flatMap((r) => (r.key === undefined ? [] : [r.key])))
    rows = table.delivery.map((r) => {
      const key = r.key ?? null
      const delivery = deliveryParts(r)
      const parts = tableOutcomes === 'triple_whale'
        ? joinParts(delivery, sumParts((key === null ? [] : byKey.get(key) ?? []).map(outcomeParts)))
        : { ...delivery, purchases: r.platformPurchases, revenue: r.platformRevenue }
      return { ...parts, key, name: r.name ?? key ?? '(unattributed)', href: drillHref(channel, level, key, drill) }
    })
    // Triple Whale outcomes no row holds (no key at this level, or no delivery row in the range) are kept, not dropped.
    const unmatched = outcomeRows.filter((r) => r.key === undefined || !rowKeys.has(r.key))
    if (unmatched.length) unattributed = sumParts(unmatched.map(outcomeParts))
  }

  return {
    channel,
    empty: !(tabSpend !== null && tabSpend > 0),
    kpis,
    trend,
    breakdown: { level, outcomes: tableOutcomes, rows, unattributed },
    freshness: [
      { source: 'platform', through: platformFresh },
      ...(readsTw ? [twFreshness(twFresh, tw.state.failed)] : []),
      ...(marketFresh !== null && platformFresh !== null && marketFresh < platformFresh ? [{ source: 'market' as const, through: marketFresh }] : []),
    ],
  }
}
