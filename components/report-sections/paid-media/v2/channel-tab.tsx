// Paid Media channel tab (pilot 7.2): KPI cards, trend, and a breakdown with a level switch (campaign, ad set, ad,
// market). Meta and Google Ads share it. All numbers come from getChannelTab; a missing number is a dash with a reason.
import Link from 'next/link'
import { SharedPartsHeader } from '@/components/report-sections/shared/shared-parts-header'
import { BqUnavailable } from '@/lib/bq/errors'
import { readMetaMarts } from '@/lib/bq/meta'
import type { Level } from '@/lib/bq/paid-media'
import { getClientBySlug } from '@/lib/db/queries'
import { getChannelTab, type ChannelTab, type Compared } from '@/lib/paid-media/v2/data'
import { METRIC_DEFINITIONS, metricValue, type MetricId } from '@/lib/paid-media/v2/metrics'
import { comparisonRanges, type Granularity } from '@/lib/paid-media/v2/ranges'
import { BreakdownTable } from './breakdown-table'
import { Definitions } from './definitions'
import { FreshnessNotices } from './freshness-notices'
import { GranularityToggle } from './granularity-toggle'
import { PaidKpi } from './kpi'
import { csvHref, drillHref, type ViewSettings } from './links'
import { PaidTrendChart } from './trend-chart'

type Channel = 'meta' | 'google-ads'

const CHANNEL_NAME: Record<Channel, string> = { meta: 'Meta', 'google-ads': 'Google Ads' }
const NO_REACH = 'Reach and frequency are shown for the preset date ranges only.'

/** Pilot 7.2's card order. Frequency is Meta's, read with reach rather than from the loader. */
const CARD_ORDER: MetricId[] = [
  'spend', 'revenue', 'purchases', 'cpa', 'aov', 'roas', 'impressions', 'reach', 'frequency', 'cpm', 'clicks', 'ctr', 'cpc',
  'landing_page_views', 'add_to_cart', 'checkouts', 'cvr', 'platform_purchases', 'platform_revenue',
]
/** Hidden by channel whatever the loader returns: Google reports no landing page views, add to cart or checkouts. */
const LACKS: Record<Channel, ReadonlySet<MetricId>> = {
  meta: new Set(),
  'google-ads': new Set<MetricId>(['landing_page_views', 'add_to_cart', 'checkouts', 'cvr', 'reach', 'frequency']),
}
/** Google's platform-reported purchases are conversions (warehouse ruling). */
const SECONDARY_TITLE: Record<Channel, Partial<Record<MetricId, string>>> = {
  meta: { platform_purchases: 'Purchases (platform-reported)', platform_revenue: 'Revenue (platform-reported)' },
  'google-ads': { platform_purchases: 'Conversions (platform-reported)', platform_revenue: 'Conversion value (platform-reported)' },
}

const LEVELS: { level: Level | 'market'; label: string }[] = [
  { level: 'campaign', label: 'Campaign' },
  { level: 'ad_set', label: 'Ad set' },
  { level: 'ad', label: 'Ad' },
  { level: 'market', label: 'Market' },
]

/** The page's own query params for a level: deeper drill ids are dropped when switching up. */
function pageParams(channel: Channel, level: Level | 'market', campaignId?: string, adSetId?: string): Record<string, string> {
  const p: Record<string, string> = { section: 'paid-media', subsection: channel, level }
  if ((level === 'ad_set' || level === 'ad') && campaignId) p.campaign = campaignId
  if (level === 'ad' && adSetId) p.adset = adSetId
  return p
}

const isPreset = (dateRange: string) => !dateRange.startsWith('custom:') && !dateRange.includes(',')

/** A mart value as a number; empty, null or unparseable is null, never 0 (Number('') is 0). */
function martNumber(v: unknown): number | null {
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * Meta reach and frequency: the marts hold them for the preset windows only. Null with a reason otherwise. An account
 * the marts do not serve yet ('unsupported') has a steady reason; any other failure is logged and said to be passing.
 */
async function readReach(clientSlug: string, accountId: string | undefined, dateRange: string, start: string, end: string) {
  const none = { reach: null as number | null, frequency: null as number | null, reason: NO_REACH }
  if (!accountId || !isPreset(dateRange)) return none
  try {
    const [row] = await readMetaMarts(accountId, ['reach', 'Frequency'], start, end)
    const reach = martNumber(row?.reach)
    return reach !== null ? { reach, frequency: martNumber(row?.Frequency), reason: NO_REACH } : none
  } catch (e) {
    if (e instanceof BqUnavailable && e.reason === 'unsupported') return { ...none, reason: 'Reach is not available for this account yet' }
    console.warn(`[paid-media] Meta reach read failed: client=${clientSlug} reason=${e instanceof BqUnavailable ? e.reason : 'error'}`)
    return { ...none, reason: 'Reach could not be read right now' }
  }
}

export async function ChannelTabReport({
  clientSlug, channel, dateRange, compareRange, grain, level, campaignId, adSetId,
}: {
  clientSlug: string
  channel: Channel
  dateRange: string
  compareRange: string | null
  grain: Granularity
  level: Level | 'market'
  campaignId?: string
  adSetId?: string
}) {
  const client = await getClientBySlug(clientSlug)
  if (!client) throw new Error(`Channel tab: no client for slug ${clientSlug}`)
  const ranges = comparisonRanges(dateRange, compareRange)
  const name = CHANNEL_NAME[channel]
  const t = await getChannelTab(client, channel, ranges, grain, { level, ...(campaignId ? { campaignId } : {}), ...(adSetId ? { adSetId } : {}) })
  const notices = <FreshnessNotices freshness={t.freshness} start={ranges.current.start} end={ranges.current.end} />
  if (t.empty) {
    return (
      <div className="space-y-8">
        {notices}
        <p className="rounded-lg border border-white/[0.06] bg-bg-surface p-6 text-center text-sm text-text-muted">No {name} spend in this range</p>
      </div>
    )
  }

  const view: ViewSettings = { dateRange, compareRange, grain }
  const reach = channel === 'meta' ? await readReach(client.slug, client.metaConfig?.metaAdAccountId, dateRange, ranges.current.start, ranges.current.end) : null
  const lacks = LACKS[channel]
  const sources = {
    attribution: client.paidMediaConfig?.attributionSource ?? 'triple_whale',
    shopTotals: client.paidMediaConfig?.shopTotalsSource ?? 'triple_whale',
  } as const

  const cards = CARD_ORDER.flatMap((id) => {
    if (lacks.has(id)) return []
    if (id === 'reach') {
      const compared: Compared = {
        current: reach?.reach != null ? { value: reach.reach } : { value: null, reason: reach?.reason ?? NO_REACH },
        previous: { value: null, reason: 'Reach is not additive across ranges' },
        previousYear: { value: null, reason: 'Reach is not additive across ranges' },
      }
      return [<PaidKpi key={id} def={METRIC_DEFINITIONS.reach} value={compared} />]
    }
    if (id === 'frequency') {
      const compared: Compared = {
        current: reach?.frequency != null ? { value: reach.frequency } : { value: null, reason: reach?.reason ?? NO_REACH },
        previous: { value: null, reason: 'Frequency is not additive across ranges' },
        previousYear: { value: null, reason: 'Frequency is not additive across ranges' },
      }
      return [<PaidKpi key={id} def={METRIC_DEFINITIONS.frequency} value={compared} />]
    }
    const value = t.kpis[id]
    if (!value) return []
    return [<PaidKpi key={id} def={METRIC_DEFINITIONS[id]} value={value} title={SECONDARY_TITLE[channel][id]} />]
  })

  const trend = t.trend.map((b) => ({
    bucket: b.bucket,
    spend: b.current.spend,
    revenue: b.current.revenue,
    purchases: b.current.purchases,
    roas: metricValue('roas', b.current),
    cpa: metricValue('cpa', b.current),
    previous: {
      spend: b.previous.spend,
      revenue: b.previous.revenue,
      purchases: b.previous.purchases,
      roas: metricValue('roas', b.previous),
      cpa: metricValue('cpa', b.previous),
    },
  }))
  const here = pageParams(channel, level, campaignId, adSetId)

  return (
    <div className="space-y-8">
      {notices}
      <Definitions
        metrics={CARD_ORDER.filter((id) => !lacks.has(id))}
        sources={sources}
        page="channel"
        channel={channel}
        market={level === 'market'}
        platformOutcomes={level === 'market' || t.breakdown.outcomes === 'platform'}
      />
      <SharedPartsHeader viewKey={`paid-media:${channel}`} clientSlug={clientSlug} requestedRange={dateRange} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" data-export-block="">{cards}</div>

      <section className="space-y-3">
        <div className="flex items-center justify-between" data-export-keep-with-next="">
          <p className="text-xs font-extrabold uppercase tracking-widest text-text-muted">Trends</p>
          <GranularityToggle grain={grain} dateRange={dateRange} compareRange={compareRange} extra={here} />
        </div>
        <PaidTrendChart points={trend} />
      </section>

      <section className="space-y-3" data-export-block="">
        <div className="flex items-center justify-between" data-export-keep-with-next="">
          <p className="text-xs font-extrabold uppercase tracking-widest text-text-muted">Breakdown</p>
          <nav aria-label="Breakdown level" className="flex gap-1" data-export-hide="">
            {LEVELS.map((l) => {
              const className = l.level === level
                ? 'rounded-md bg-white/10 px-3 py-1 text-xs font-semibold text-white'
                : 'rounded-md px-3 py-1 text-xs text-text-muted transition-colors hover:bg-white/10 hover:text-white'
              return l.level === level ? (
                <span key={l.level} aria-current="true" className={className}>{l.label}</span>
              ) : (
                <Link key={l.level} href={drillHref(`?${new URLSearchParams(pageParams(channel, l.level, campaignId, adSetId))}`, view)} className={className}>{l.label}</Link>
              )
            })}
          </nav>
        </div>
        <BreakdownTable channel={channel} breakdown={t.breakdown} view={view} csvHref={csvHref(clientSlug, 'breakdown', view, { channel, level, ...(campaignId ? { campaign: campaignId } : {}), ...(adSetId ? { adset: adSetId } : {}) })} />
      </section>
    </div>
  )
}
