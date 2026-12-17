// The channel tab's breakdown: campaign, ad set, ad or market rows, each linking one level deeper when it can.
// Plain data in (RSC-safe): outcome headers say where the outcomes come from, and the one extra row carries what
// no row could take.
import Link from 'next/link'
import { DataTable } from '@/components/charts/data-table'
import { DASH, money } from '@/lib/paid-media/format'
import type { BreakdownRow, ChannelTab } from '@/lib/paid-media/v2/data'
import { EMPTY_PARTS, metricValue, type Parts } from '@/lib/paid-media/v2/metrics'
import { breakdownNameLabel, outcomeLabels, unattributedLabel } from '@/lib/paid-media/v2/tables'
import { formatMetric } from './kpi'
import { drillHref, type ViewSettings } from './links'

const orDash = (n: number | null, f: (n: number) => string) => (n === null ? DASH : f(n))
const count = (n: number) => Math.round(n).toLocaleString('en-US')

function cells(p: Parts) {
  return {
    spend: orDash(p.spend, money),
    impressions: orDash(p.impressions, count),
    clicks: orDash(p.clicks, count),
    ctr: orDash(metricValue('ctr', p), (n) => formatMetric('percent', n)),
    purchases: orDash(p.purchases, count),
    revenue: orDash(p.revenue, money),
    cpa: orDash(metricValue('cpa', p), money),
    roas: orDash(metricValue('roas', p), (n) => formatMetric('ratio', n)),
  }
}

export function BreakdownTable({
  channel,
  breakdown,
  view,
  csvHref,
}: {
  channel: ChannelTab['channel']
  breakdown: ChannelTab['breakdown']
  view: ViewSettings
  /** The Download CSV link, carrying the page's current params. */
  csvHref?: string
}) {
  const { level, outcomes, rows, unattributed } = breakdown
  const labels = outcomeLabels(channel, outcomes)
  const nameOf = (r: BreakdownRow) =>
    r.href ? <Link href={drillHref(r.href, view)} className="font-semibold text-white underline-offset-2 hover:underline">{r.name}</Link> : <span>{r.name}</span>

  const body = rows.map((r) => ({ name: nameOf(r), ...cells(r) }))
  if (unattributed) {
    body.push({ name: <span className="italic text-text-muted">{unattributedLabel(level)}</span>, ...cells({ ...EMPTY_PARTS, ...unattributed }) })
  }
  const columns = [
    { key: 'name', label: breakdownNameLabel(level) },
    { key: 'spend', label: 'Spend', align: 'right' as const },
    { key: 'impressions', label: 'Impressions', align: 'right' as const },
    { key: 'clicks', label: 'Clicks', align: 'right' as const },
    { key: 'ctr', label: 'CTR', align: 'right' as const },
    { key: 'purchases', label: labels.purchases, align: 'right' as const },
    { key: 'revenue', label: labels.revenue, align: 'right' as const },
    { key: 'cpa', label: 'CPA', align: 'right' as const },
    { key: 'roas', label: 'ROAS', align: 'right' as const },
  ]
  return (
    <div className="space-y-2">
      <DataTable columns={columns} rows={body} />
      {csvHref && <a href={csvHref} download className="inline-block text-xs text-text-muted underline-offset-2 hover:text-white hover:underline" data-export-hide="">Download CSV</a>}
    </div>
  )
}
