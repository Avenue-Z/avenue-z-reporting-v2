// Paid Media Executive Summary, ecommerce variant (pilot 7.1): the eleven KPI cards, the trend, the channel table,
// budget pacing and the Insights box. All numbers come from getExecSummary; a missing number is a dash with a reason.
import Link from 'next/link'
import { format } from 'date-fns'
import { DataTable } from '@/components/charts/data-table'
import { KpiCard } from '@/components/charts/kpi-card'
import { SharedPartsHeader } from '@/components/report-sections/shared/shared-parts-header'
import { getClientBySlug } from '@/lib/db/queries'
import { DASH, money } from '@/lib/paid-media/format'
import { getExecSummary, type ExecSummary, type Freshness } from '@/lib/paid-media/v2/data'
import type { GoalStatus } from '@/lib/paid-media/v2/goals'
import { METRIC_DEFINITIONS, type MetricId } from '@/lib/paid-media/v2/metrics'
import { comparisonRanges, type Granularity } from '@/lib/paid-media/v2/ranges'
import { DataDelayedNotice } from '../data-delayed-notice'
import { GranularityToggle } from './granularity-toggle'
import { formatMetric, PaidKpi } from './kpi'
import { drillHref } from './links'
import { PaidTrendChart } from './trend-chart'

/** The cards of pilot 7.1, in order, before budget pacing. Spend is "Total paid spend": it includes the mirror (D16). */
const KPI_ORDER: { id: MetricId; title?: string }[] = [
  { id: 'spend', title: 'Total paid spend' },
  { id: 'revenue' }, { id: 'purchases' }, { id: 'cpa' }, { id: 'nc_cpa' }, { id: 'roas' }, { id: 'nc_roas' },
  { id: 'mer' }, { id: 'aov' }, { id: 'new_customers' },
]

const STATUS_TEXT: Record<GoalStatus, string> = { on_track: 'On track', watch: 'Watch', off_track: 'Off track', no_goal: 'No goal' }
const STATUS_CLASS: Record<GoalStatus, string> = {
  on_track: 'bg-brand-green/15 text-brand-green',
  watch: 'bg-brand-yellow/15 text-brand-yellow',
  off_track: 'bg-[#FF4444]/15 text-[#FF4444]',
  no_goal: 'bg-white/10 text-text-muted',
}
const PACE_TEXT = { on_pace: 'On pace', over: 'Over pace', under: 'Under pace', no_budget: 'No budget set' } as const
const SOURCE_NAME: Record<Freshness['source'], string> = { platform: 'Platform', triple_whale: 'Triple Whale' }

const orDash = (n: number | null, f: (n: number) => string) => (n === null ? DASH : f(n))
const monthName = (iso: string) => format(new Date(`${iso.slice(0, 7)}-01T00:00:00`), 'MMMM yyyy')

function FreshnessNotices({ freshness, start, end }: { freshness: Freshness[]; start: string; end: string }) {
  return (
    <>
      {freshness.map((f) => {
        if (f.through === null) {
          if (!f.reason) return null
          return (
            <p key={f.source} role="note" data-export-block="" className="rounded-lg border border-brand-yellow/30 bg-bg-surface px-4 py-3 text-sm text-brand-yellow">
              {f.reason}
            </p>
          )
        }
        if (f.through >= end) return null
        return (
          <DataDelayedNotice
            key={f.source}
            notice={{ kind: 'clipped', from: null, through: f.through, empty: f.through < start }}
            channel={SOURCE_NAME[f.source]}
            source={SOURCE_NAME[f.source]}
          />
        )
      })}
    </>
  )
}

function PacingBlock({ pacing }: { pacing: NonNullable<ExecSummary['pacing']> }) {
  const { budget, spend, expected } = pacing
  const filled = budget && spend !== null ? Math.min(100, (spend / budget) * 100) : 0
  const pace = budget && expected !== null ? Math.min(100, (expected / budget) * 100) : null
  return (
    <section className="space-y-3 rounded-lg border border-white/[0.08] bg-bg-surface px-6 py-5" data-export-block="">
      <p className="text-xs font-extrabold uppercase tracking-widest text-text-muted">Budget pacing, {monthName(pacing.month)}</p>
      {budget === null ? (
        <p className="text-sm text-white">No budget set</p>
      ) : (
        <>
          <div className="relative h-2 rounded-full bg-white/10" aria-hidden="true">
            <div className="h-2 rounded-full bg-brand-green" style={{ width: `${filled}%` }} />
            {pace !== null && <div className="absolute top-[-3px] h-3.5 w-px bg-white" style={{ left: `${pace}%` }} />}
          </div>
          <p className="text-sm text-white">
            {orDash(spend, money)} of {money(budget)} spent; linear pace {orDash(expected, money)}; projected month-end {orDash(pacing.projected, money)} ({PACE_TEXT[pacing.status]}).
          </p>
        </>
      )}
      <p className="text-xs text-text-muted">
        Spend as a share of revenue: {orDash(pacing.spendShareOfRevenue, (n) => `${(n * 100).toFixed(1)}%`)}. MER guardrail: {orDash(pacing.merGuardrail, (n) => `${n.toFixed(2)}x`)}.
      </p>
    </section>
  )
}

export async function ExecutiveSummaryReport({
  clientSlug,
  dateRange,
  compareRange,
  grain,
}: {
  clientSlug: string
  dateRange: string
  compareRange: string | null
  grain: Granularity
}) {
  const client = await getClientBySlug(clientSlug)
  if (!client) throw new Error(`Executive Summary: no client for slug ${clientSlug}`)
  const ranges = comparisonRanges(dateRange, compareRange)
  const today = new Date().toISOString().slice(0, 10)
  const s = await getExecSummary(client, ranges, grain, today)
  const view = { dateRange, compareRange, grain }

  const rows = s.channels.map((c) => ({
    channel: (
      <span className="flex flex-col">
        {c.href ? <Link href={drillHref(c.href, view)} className="font-semibold text-white underline-offset-2 hover:underline">{c.label}</Link> : <span>{c.label}</span>}
        {c.via === 'triple_whale' && <span className="text-xs text-text-muted">via Triple Whale</span>}
      </span>
    ),
    spend: orDash(c.spend, money),
    revenue: orDash(c.revenue, money),
    purchases: orDash(c.purchases, (n) => Math.round(n).toLocaleString('en-US')),
    cpa: orDash(c.cpa, money),
    aov: orDash(c.aov, money),
    roas: orDash(c.roas, (n) => formatMetric('ratio', n)),
    share: orDash(c.shareOfSpend, (n) => `${(n * 100).toFixed(1)}%`),
    status: <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_CLASS[c.status]}`}>{STATUS_TEXT[c.status]}</span>,
  }))
  const columns = [
    { key: 'channel', label: 'Channel' },
    { key: 'spend', label: 'Spend', align: 'right' as const },
    { key: 'revenue', label: 'Revenue', align: 'right' as const },
    { key: 'purchases', label: 'Purchases', align: 'right' as const },
    { key: 'cpa', label: 'CPA', align: 'right' as const },
    { key: 'aov', label: 'AOV', align: 'right' as const },
    { key: 'roas', label: 'ROAS', align: 'right' as const },
    { key: 'share', label: 'Share of spend', align: 'right' as const },
    { key: 'status', label: 'Status' },
  ]

  const pacing = s.pacing
  return (
    <div className="space-y-8">
      <FreshnessNotices freshness={s.freshness} start={ranges.current.start} end={ranges.current.end} />
      <SharedPartsHeader viewKey="paid-media:executive" clientSlug={clientSlug} requestedRange={dateRange} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" data-export-block="">
        {KPI_ORDER.map(({ id, title }) => {
          const value = s.kpis[id]
          return value ? (
            <PaidKpi key={id} def={METRIC_DEFINITIONS[id]} value={value} title={title} />
          ) : (
            <KpiCard key={id} title={title ?? METRIC_DEFINITIONS[id].label} value={DASH} tooltip="No data for this range" />
          )
        })}
        <KpiCard
          title="Budget pacing"
          value={pacing ? PACE_TEXT[pacing.status] : DASH}
          tooltip="Month to date against the month's budget, whatever range is selected"
          subValue={pacing?.budget != null ? `Projected ${orDash(pacing.projected, money)} of ${money(pacing.budget)}` : undefined}
        />
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between" data-export-keep-with-next="">
          <p className="text-xs font-extrabold uppercase tracking-widest text-text-muted">Trends</p>
          <GranularityToggle grain={grain} dateRange={dateRange} compareRange={compareRange} />
        </div>
        <PaidTrendChart points={s.trend} />
      </section>

      <section className="space-y-3" data-export-block="">
        <p className="text-xs font-extrabold uppercase tracking-widest text-text-muted" data-export-keep-with-next="">By Channel</p>
        <DataTable columns={columns} rows={rows} />
      </section>

      {pacing && <PacingBlock pacing={pacing} />}
    </div>
  )
}
