import { BarChart } from '@/components/charts/bar-chart'
import { KpiCard } from '@/components/charts/kpi-card'
import type { LinkedInGeoRow } from '@/lib/linkedin/types'
import type { ReachState } from '@/lib/bq/reach'
import { money } from '@/lib/paid-media/format'

/** Why geography shows "—" on BigQuery, as REACH_TOOLTIP says it for reach. */
export const GEO_TOOLTIP: Record<ReachState, string> = {
  'preset-only': 'Geography is shown for the preset date ranges only.',
  delayed: "Geography is waiting on today's snapshot.",
  unavailable: "Geography can't be loaded right now.",
}

export function LinkedInGeoSection({ rows }: { rows: LinkedInGeoRow[] | ReachState }) {
  const note = typeof rows === 'string' ? GEO_TOOLTIP[rows] : undefined
  const top10 = typeof rows === 'string' ? [] : rows.slice(0, 10)
  const chartData = top10.map((r) => ({ region: r.region, spend: r.spend }))
  const yKeys = [{ key: 'spend', label: 'Spend', color: '#60FF80' }] // brand green (Meta + LinkedIn unified)
  const topRegion = top10[0] ?? null
  const totalGeos = note ? '—' : rows.length

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3" data-export-block="">
        <KpiCard title="Top Region" value={topRegion?.region ?? '—'} tooltip={note} />
        <KpiCard title="Spend (Top Region)" value={topRegion ? money(topRegion.spend) : '—'} tooltip={note} />
        <KpiCard title="Total Regions" value={totalGeos} tooltip={note} />
      </div>

      <div data-export-block="">
        <p className="mb-3 text-xs font-extrabold uppercase tracking-widest text-text-muted" data-export-keep-with-next="">
          Top Regions by Spend
        </p>
        {top10.length > 0 ? (
          <BarChart data={chartData} xKey="region" yKeys={yKeys} height={320} valueFormat="currency-cents" />
        ) : (
          <div className="rounded-lg border border-white/[0.06] bg-bg-surface p-6 text-center text-sm text-text-muted">
            {note ?? 'No geo data available for this period.'}
          </div>
        )}
      </div>
    </div>
  )
}
