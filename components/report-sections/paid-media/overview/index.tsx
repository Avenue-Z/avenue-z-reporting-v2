// Paid Media Overview — the default landing subpage (item 5). Rolls up Paid
// Search, Meta, and LinkedIn into a combined top line plus a per-channel
// breakdown (items 1, 11a, 11b). It deliberately does NOT render a
// SharedPartsHeader: the Overview has no commentary box (item 6). The section is
// wrapped in ReportErrorBoundary at the page level, and getPaidMediaOverview
// uses Promise.allSettled, so one failed channel never crashes the page.

import { KpiCard } from '@/components/charts/kpi-card'
import { getPaidMediaOverview } from '@/lib/paid-media/overview'
import { getPaidMediaTrend } from '@/lib/paid-media/trend'
import { money } from '@/lib/paid-media/format'
import { num } from '@/lib/supermetrics/format'
import { PaidMediaTrendChart } from './trend'
import { DataDelayedNotice } from '../data-delayed-notice'
import { googleAdsWindow, type AdsNotice } from '@/lib/bq/googleads-window'
import { metaWindow } from '@/lib/bq/meta-window'
import { linkedinWindow } from '@/lib/bq/linkedin-window'
import { bqEnabled } from '@/lib/bq/backend'
import { AW_OVERVIEW_TABLES } from '@/lib/bq/googleads'
import { META_OVERVIEW_TABLES } from '@/lib/bq/meta'
import { overviewWindow, type OverviewWindow } from '@/lib/paid-media/overview-window'
import { format } from 'date-fns'

const dash = '—'
const asMoney = (n: number | null) => (n == null ? dash : money(n))
const asNum = (n: number | null) => (n == null ? dash : num(n))
// Local midnight, as the delayed notice does, so the label can't drift a day west of UTC.
const day = (iso: string) => format(new Date(`${iso}T00:00:00`), 'MMM d, yyyy')

/** Says which days the Overview shows when they are fewer than the page's: every channel is cut to them. */
function SharedWindowNote({ window: w }: { window: OverviewWindow }) {
  if (!w.shared) return null
  const text = w.dateRange
    ? `Every channel is shown for ${day(w.shared.start)} to ${day(w.shared.end)}, the days all of them have data for, so the totals add up.`
    : 'The channels have no days in common in this range, so the Overview shows none of them. Each channel’s own page shows what it has.'
  return (
    <p role="note" data-export-block="" className="rounded-lg border border-white/10 bg-bg-surface px-4 py-3 text-sm text-text-muted">
      {text}
    </p>
  )
}

export async function PaidMediaOverviewReport({
  clientSlug,
  dateRange = 'last_30_days',
  compareRange = null,
}: {
  clientSlug: string
  dateRange?: string
  compareRange?: string | null
}) {
  // On BigQuery, Paid Search (C3), Meta (C2) and LinkedIn (C10) show only what the warehouse holds, never live,
  // checked on the marts the Overview reads. Then every channel is cut to the days they all cover, so the blend
  // never adds channels over different dates (#461 finding 1). Off BigQuery this is the page range.
  const [ads, meta, li] = await Promise.all([
    googleAdsWindow(clientSlug, dateRange, AW_OVERVIEW_TABLES),
    metaWindow(clientSlug, dateRange, META_OVERVIEW_TABLES),
    linkedinWindow(clientSlug, dateRange),
  ])
  const shared = overviewWindow(dateRange, [ads.dateRange, meta.dateRange, li.dateRange])
  // A channel's own notice names its own newest day. Once the shared window stops earlier, that sentence is not
  // true of what is shown here (#643 review).
  const onOverview = (n: AdsNotice | null) => {
    if (n?.kind !== 'clipped' || !n.through || !shared.shared || n.through <= shared.shared.end) return n
    return n.from ? { ...n, through: null, late: false } : null
  }
  const psRange = ads.dateRange && shared.dateRange
  const metaRange = meta.dateRange && shared.dateRange
  const liRange = li.dateRange && shared.dateRange
  const [o, trend] = await Promise.all([
    getPaidMediaOverview(clientSlug, shared.dateRange ?? dateRange, compareRange, psRange, metaRange, liRange),
    getPaidMediaTrend(clientSlug, shared.dateRange ?? dateRange, psRange, metaRange, liRange),
  ])
  const ps = o.channels.find((c) => c.key === 'paid-search')
  const psFailedOnBq = !!psRange && ps?.configured && !ps.ok && bqEnabled('googleads', clientSlug)
  const mc = o.channels.find((c) => c.key === 'meta')
  const metaFailedOnBq = !!metaRange && mc?.configured && !mc.ok && bqEnabled('meta', clientSlug)
  const lc = o.channels.find((c) => c.key === 'linkedin')
  const liFailedOnBq = !!liRange && lc?.configured && !lc.ok && bqEnabled('linkedin', clientSlug)

  return (
    <div className="space-y-8">
      {ps?.configured && (
        <>
          <DataDelayedNotice notice={onOverview(ads.notice)} channel="Paid Search" />
          <DataDelayedNotice notice={psFailedOnBq ? { kind: 'unavailable' } : null} />
        </>
      )}
      {mc?.configured && (
        <>
          <DataDelayedNotice notice={onOverview(meta.notice)} channel="Meta" source="Meta" />
          <DataDelayedNotice notice={metaFailedOnBq ? { kind: 'unavailable' } : null} source="Meta" />
        </>
      )}
      {lc?.configured && (
        <>
          <DataDelayedNotice notice={onOverview(li.notice)} channel="LinkedIn" source="LinkedIn" />
          <DataDelayedNotice notice={liFailedOnBq ? { kind: 'unavailable' } : null} source="LinkedIn" />
        </>
      )}
      <SharedWindowNote window={shared} />
      {/* Combined top line — Spend + Clicks (item 11a). Blended Leads / Cost per Lead were
          scrapped: Meta has no lead data and LinkedIn reports 0 leads today, so a blended lead
          figure would mislead. Per-channel Leads stay in the breakdown below. */}
      <div className="grid grid-cols-2 gap-3" data-export-block="">
        <KpiCard title="Spend" value={asMoney(o.blendedSpend)} delta={o.blendedSpendDelta} comparisonExpected />
        <KpiCard
          title="Clicks"
          value={asNum(o.blendedClicks)}
          delta={o.blendedClicksDelta}
          comparisonExpected
          tooltip="Blended across every channel this client runs. Meta contributes link clicks; Paid Search and LinkedIn contribute all clicks."
        />
      </div>

      <p className="text-xs text-text-muted">
        Blended Spend and Clicks cover every paid channel this client runs, and are shown only
        when all of them report for the period.
      </p>

      <PaidMediaTrendChart trend={trend} />

      {/* Per-channel breakdown (item 11b). */}
      <div className="space-y-6">
        <p className="text-xs font-extrabold uppercase tracking-widest text-text-muted" data-export-keep-with-next="">By Channel</p>
        {o.channels.map((c) => (
          <section key={c.key} className="space-y-3" data-export-block="">
            <h3 className="text-sm font-extrabold uppercase tracking-widest text-text-muted">{c.label}</h3>
            <div className="grid grid-cols-3 gap-3">
              <KpiCard title="Spend" value={asMoney(c.spend)} delta={c.spendDelta} comparisonExpected />
              <KpiCard title="Clicks" value={asNum(c.clicks)} delta={c.clicksDelta} comparisonExpected />
              <KpiCard title="Leads" value={asNum(c.leads)} delta={c.leadsDelta} comparisonExpected />
            </div>
          </section>
        ))}
        <p className="text-xs text-text-muted">
          Clicks are link clicks for Meta and all clicks for Paid Search and LinkedIn. Leads are shown
          per channel where available. Meta lead conversions are not available, so Meta shows &lsquo;—&rsquo;.
        </p>
      </div>
    </div>
  )
}
