import { Suspense, use } from 'react'
import type { PartImpl } from '@/lib/report-sections/types'
import type { PeecCtx, TrackedState } from '../ctx'
import { KPI_CATALOG, effectiveKpis, unavailableReason } from '../v2/kpi-catalog'
import { computeKpiTile, type KpiTileModel } from '../v2/kpi-values'
import { KpiTile } from '../v2/kpi-tile'
import { KpiEditor } from '../v2/kpi-editor'
import { AEO_KPI_IDS } from '@/lib/report-sections/aeo-kpis'

// Static so Tailwind sees every class; index = tile count, so fewer tiles stretch.
const LG_COLS = ['', 'lg:grid-cols-1', 'lg:grid-cols-2', 'lg:grid-cols-3', 'lg:grid-cols-4', 'lg:grid-cols-5']

/** The rank tile while its tracked-brand fetch is pending (#652): it waits behind its own Suspense boundary. */
type PendingRank = { id: 'visibility-rank'; pending: Promise<TrackedState> }
type Slot = KpiTileModel | PendingRank

function tilesFor(ctx: PeecCtx): Slot[] {
  const availability = { ga4Connected: ctx.kpi.ga4Connected, provider: ctx.provider }
  const t = ctx.kpi.tracked
  const tiles = effectiveKpis(ctx.kpi.saved, availability).map((id): Slot =>
    id === 'visibility-rank' && t instanceof Promise && !ctx.modelActive ? { id, pending: t } : computeKpiTile(id, ctx),
  )
  // A pending rank tile is not known to fail yet, so it counts as shown; a client sees nothing if it then fails (RankKpiTile).
  return ctx.audience === 'client' ? tiles.filter((s) => 'pending' in s || s.state === 'ok') : tiles
}

/** The rank tile once the tracked brands are in; same rules as every tile, so a client never sees it unavailable. */
function RankKpiTile({ pending, ctx }: { pending: Promise<TrackedState>; ctx: PeecCtx }) {
  const tracked = use(pending)
  const tile = computeKpiTile('visibility-rank', { ...ctx, kpi: { ...ctx.kpi, tracked } })
  if (ctx.audience === 'client' && tile.state !== 'ok') return null
  return <KpiTile tile={tile} showDeltas={ctx.showDeltas && !ctx.modelActive} compare={ctx.compare} />
}

function RankKpiSkeleton() {
  return (
    <div className="rounded-lg border border-white/[0.08] bg-bg-surface px-6 py-5" aria-busy="true" data-kpi-pending="visibility-rank">
      <p className="text-xs font-extrabold uppercase tracking-widest text-text-muted">{KPI_CATALOG['visibility-rank'].label}</p>
      <div className="mt-3 h-8 w-24 animate-pulse rounded bg-white/[0.06]" />
      <div className="mt-2 h-3 w-40 animate-pulse rounded bg-white/[0.06]" />
    </div>
  )
}

/** True when a client would see no tile, so the whole section (and its nav entry) is dropped. */
export function kpiStripHidden(ctx: PeecCtx): boolean {
  return ctx.audience === 'client' && tilesFor(ctx).length === 0
}

export const kpiCardsV2: PartImpl<PeecCtx> = {
  id: 'kpi-cards',
  version: 2,
  published: true,
  defaultLabel: 'Snapshot KPIs',
  render: (ctx) => {
    const tiles = tilesFor(ctx)
    const staff = ctx.audience === 'internal'
    const availability = { ga4Connected: ctx.kpi.ga4Connected, provider: ctx.provider }
    const options = AEO_KPI_IDS.map((id) => ({
      id,
      label: KPI_CATALOG[id].label,
      group: KPI_CATALOG[id].source === 'ga4' ? 'GA4' : ctx.provider === 'profound' ? 'Profound' : 'Peec',
      disabledReason: unavailableReason(id, availability),
    }))
    return (
      <div>
        {staff && ctx.clientSlug !== undefined && (
          <KpiEditor clientSlug={ctx.clientSlug} selected={tiles.map((t) => t.id)} options={options} />
        )}
        {tiles.length === 0 ? (
          staff && <p className="text-sm text-text-muted">No KPIs selected. Use Edit KPIs to choose up to five.</p>
        ) : (
          <div className={`grid grid-cols-1 gap-5 ${tiles.length >= 2 ? 'sm:grid-cols-2' : ''} ${LG_COLS[tiles.length]}`}>
            {tiles.map((t) =>
              'pending' in t ? (
                <Suspense key={t.id} fallback={<RankKpiSkeleton />}>
                  <RankKpiTile pending={t.pending} ctx={ctx} />
                </Suspense>
              ) : (
                // A model filter hides every change line (spec 5.2/10: deltas are not split by model).
                <KpiTile key={t.id} tile={t} showDeltas={ctx.showDeltas && !ctx.modelActive} compare={ctx.compare} />
              ),
            )}
          </div>
        )}
      </div>
    )
  },
}
