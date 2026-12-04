// What the Paid Media tables say, shared by the pages and the CSV download so the two cannot drift: column labels,
// the platform-reported naming, the unattributed row's label, and the raw (unformatted) rows.
import type { BreakdownRow, ChannelTab, ExecSummary } from './data'
import type { GoalStatus } from './goals'
import { EMPTY_PARTS, metricValue, type Parts } from './metrics'

export const STATUS_TEXT: Record<GoalStatus, string> = { on_track: 'On track', watch: 'Watch', off_track: 'Off track', no_goal: 'No goal', no_data: 'No data' }
const NOUN = { campaign: 'a campaign', ad_set: 'an ad set', ad: 'an ad' } as const

/** Header words for the outcome columns. Google's platform-reported purchases are conversions, not purchase-only. */
export function outcomeLabels(channel: ChannelTab['channel'], source: ChannelTab['breakdown']['outcomes']) {
  if (source === 'triple_whale') return { purchases: 'Purchases', revenue: 'Revenue' }
  return channel === 'google-ads'
    ? { purchases: 'Conversions (platform-reported)', revenue: 'Conversion value (platform-reported)' }
    : { purchases: 'Purchases (platform-reported)', revenue: 'Revenue (platform-reported)' }
}

export const breakdownNameLabel = (level: ChannelTab['breakdown']['level']) =>
  level === 'market' ? 'Country' : level === 'ad_set' ? 'Ad set' : level === 'ad' ? 'Ad' : 'Campaign'

export const unattributedLabel = (level: ChannelTab['breakdown']['level']) =>
  level === 'market' ? 'Not placed in a country' : `Not matched to ${NOUN[level]}`

const num = (n: number | null): string | null => (n === null ? null : String(n))

/** The breakdown table as raw numbers: the same columns, rows and extra row as the page. */
export function breakdownCsvTable(channel: ChannelTab['channel'], b: ChannelTab['breakdown']): { header: string[]; rows: (string | null)[][] } {
  const labels = outcomeLabels(channel, b.outcomes)
  const line = (name: string, p: Parts) => [
    name, num(p.spend), num(p.impressions), num(p.clicks), num(metricValue('ctr', p)), num(p.purchases), num(p.revenue), num(metricValue('cpa', p)), num(metricValue('roas', p)),
  ]
  const rows = b.rows.map((r: BreakdownRow) => line(r.name, r))
  if (b.unattributed) rows.push(line(unattributedLabel(b.level), { ...EMPTY_PARTS, ...b.unattributed }))
  return {
    header: [breakdownNameLabel(b.level), 'Spend', 'Impressions', 'Clicks', 'CTR', labels.purchases, labels.revenue, 'CPA', 'ROAS'],
    rows,
  }
}

export function channelsCsvTable(s: ExecSummary): { header: string[]; rows: (string | null)[][] } {
  return {
    header: ['Channel', 'Source', 'Spend', 'Revenue', 'Purchases', 'CPA', 'AOV', 'ROAS', 'Share of spend', 'Status'],
    rows: s.channels.map((c) => [
      c.label, c.via === 'triple_whale' ? 'via Triple Whale' : 'platform', num(c.spend), num(c.revenue), num(c.purchases), num(c.cpa), num(c.aov), num(c.roas), num(c.shareOfSpend), STATUS_TEXT[c.status],
    ]),
  }
}

export function trendCsvTable(points: { bucket: string; spend: number | null; revenue: number | null; purchases: number | null; roas: number | null; cpa: number | null }[]): { header: string[]; rows: (string | null)[][] } {
  return {
    header: ['Period', 'Spend', 'Revenue', 'Purchases', 'ROAS', 'CPA'],
    rows: points.map((p) => [p.bucket, num(p.spend), num(p.revenue), num(p.purchases), num(p.roas), num(p.cpa)]),
  }
}
