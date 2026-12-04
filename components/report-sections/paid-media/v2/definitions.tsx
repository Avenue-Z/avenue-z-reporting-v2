// Definitions drawer: a native <details> beside the page header, no client JS. Lists the metrics the page shows
// (label, formula, source) and the rules a reader needs to interpret them (D6, D12, D14, D16).
import { METRIC_DEFINITIONS, type MetricId } from '@/lib/paid-media/v2/metrics'
import type { ExecSummary } from '@/lib/paid-media/v2/data'

export function Definitions({
  metrics, sources, page, channel, platformOutcomes = false, market = false,
}: {
  metrics: MetricId[]
  sources: ExecSummary['sources']
  page: 'summary' | 'channel'
  channel?: 'meta' | 'google-ads'
  /** True when this view shows platform-reported outcomes even under Triple Whale attribution (market view, deeper levels). */
  platformOutcomes?: boolean
  /** The market (country) view, which words the platform-reported line "by country". */
  market?: boolean
}) {
  const triple = sources.attribution === 'triple_whale'
  const notes: string[] = []
  if (triple) notes.push('Revenue, purchases, and new-customer revenue and purchases use Triple Whale\'s Triple Attribution with a 7-day window.')
  if (!triple) {
    notes.push('Where a figure is marked platform-reported, it is the ad platform\'s own count of outcomes, not Triple Whale\'s, and the two will not match.')
  } else if (platformOutcomes) {
    notes.push(`In the table below, purchases and revenue are platform-reported (the figure the ad platform itself reports), because Triple Whale cannot attribute ${market ? 'by country' : 'at this level'}.`)
  }
  notes.push('Each platform\'s day is its own account\'s time zone; cross-channel daily totals are summed as reported.')
  if (page === 'summary') {
    notes.push('"via Triple Whale" marks spend for channels without their own connector, taken from Triple Whale\'s spend mirror and included in total paid spend.')
  }
  if (page === 'channel' && channel === 'google-ads') {
    notes.push('Google\'s platform-reported purchases and revenue are Google conversions and conversion value, which are not purchase-only.')
  }
  return (
    <details className="rounded-lg border border-white/[0.08] bg-bg-surface px-4 py-2 text-sm" data-export-hide="">
      <summary className="cursor-pointer text-xs font-extrabold uppercase tracking-widest text-text-muted">Definitions</summary>
      <div className="space-y-3 py-3">
        <ul className="space-y-1 text-text-muted">{notes.map((n) => <li key={n}>{n}</li>)}</ul>
        <dl className="grid grid-cols-[max-content_1fr_max-content] gap-x-4 gap-y-1">
          {metrics.map((id) => {
            const d = METRIC_DEFINITIONS[id]
            return (
              <div key={id} className="contents">
                <dt className="font-semibold text-white">{d.label}</dt>
                <dd className="text-text-muted">{d.formula}</dd>
                <dd className="text-text-muted">{d.source}</dd>
              </div>
            )
          })}
        </dl>
      </div>
    </details>
  )
}
