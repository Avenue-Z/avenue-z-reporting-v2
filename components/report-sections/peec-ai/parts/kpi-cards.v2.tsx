import { Suspense, use } from 'react'
import type { PartImpl, ResolvedPart } from '@/lib/report-sections/types'
import type { PeecCtx, TrackedState } from '../ctx'
import { KPI_CATALOG, effectiveKpis, unavailableReason } from '../v2/kpi-catalog'
import { computeKpiTile, type KpiTileModel } from '../v2/kpi-values'
import { KpiTile, KpiTileSkeleton } from '../v2/kpi-tile'
import { KpiEditor } from '../v2/kpi-editor'
import { AEO_KPI_IDS } from '@/lib/report-sections/aeo-kpis'

// Static so Tailwind sees every class; index = tile count, so fewer tiles stretch. As many columns as a 30px value fits in (a
// two-digit rank, "#12 of 14", is wider and takes two lines in the narrowest ones):
// "100.0%" is 108px wide and "123,456" 116px, and a tile holds its column less 50px. Five columns leave 87 to 90px on a
// 1280px screen (256px sidebar, 64px page padding, 212px section nav, 12px gaps), and 119px from 1440px (90rem).
const COLS = [
  '',
  'grid-cols-1',
  'grid-cols-1 md:grid-cols-2',
  'grid-cols-1 md:grid-cols-2 xl:grid-cols-3',
  'grid-cols-1 md:grid-cols-2 xl:grid-cols-4',
  'grid-cols-1 md:grid-cols-2 xl:grid-cols-3 min-[90rem]:grid-cols-5',
]
const gridOf = (count: number) => `grid gap-3 ${COLS[count]}`

/** The rank tile while its tracked-brand fetch is pending (#652): it waits behind its own Suspense boundary. */
type PendingRank = { id: 'visibility-rank'; pending: Promise<TrackedState> }
type Slot = KpiTileModel | PendingRank

function tilesFor(ctx: PeecCtx): Slot[] {
  const availability = { ga4Connected: ctx.kpi.ga4Connected, provider: ctx.provider }
  const t = ctx.kpi.tracked
  const tiles = effectiveKpis(ctx.kpi.saved, availability).map((id): Slot =>
    id === 'visibility-rank' && t instanceof Promise && !ctx.modelActive ? { id, pending: t } : computeKpiTile(id, ctx),
  )
  // A client never sees a tile that is not ok. A pending rank is kept here; the client strip waits for it (render, below).
  return ctx.audience === 'client' ? tiles.filter((s) => 'pending' in s || s.state === 'ok') : tiles
}

/** The pending tracked-brand fetch, when the rank tile is waiting on one. */
function pendingRank(ctx: PeecCtx): Promise<TrackedState> | null {
  return tilesFor(ctx).find((s): s is PendingRank => 'pending' in s)?.pending ?? null
}

/** The same ctx with the tracked brands settled. */
export function withTracked(ctx: PeecCtx, tracked: TrackedState): PeecCtx {
  return { ...ctx, kpi: { ...ctx.kpi, tracked } }
}

/** Staff: the rank tile once the tracked brands are in. Staff see every state, so its slot is always filled. */
function RankKpiTile({ pending, ctx }: { pending: Promise<TrackedState>; ctx: PeecCtx }) {
  const tile = computeKpiTile('visibility-rank', withTracked(ctx, use(pending)))
  return <KpiTile tile={tile} showDeltas={ctx.showDeltas && !ctx.modelActive} compare={ctx.compare} />
}

/** Client: the whole strip once the tracked brands are in, laid out from the tiles a client actually sees, so a rank that
 *  fails leaves no empty column (#656 review). The rest of the report still streams. */
function SettledClientStrip({ pending, ctx, part }: { pending: Promise<TrackedState>; ctx: PeecCtx; part: ResolvedPart }) {
  return kpiCardsV2.render(withTracked(ctx, use(pending)), part)
}

// Every fallback carries data-export-pending, so the PDF export waits for it rather than printing it (lib/export/readiness.ts).
function RankKpiSkeleton({ showDeltas }: { showDeltas: boolean }) {
  return (
    <KpiTileSkeleton label={KPI_CATALOG['visibility-rank'].label} showDeltas={showDeltas} aria-busy="true" data-export-pending="" data-kpi-pending="visibility-rank" />
  )
}

function ClientStripSkeleton({ count, showDeltas }: { count: number; showDeltas: boolean }) {
  return (
    <div className={gridOf(count)} aria-busy="true" data-export-pending="" data-kpi-pending="strip">
      {Array.from({ length: count }, (_, i) => <KpiTileSkeleton key={i} showDeltas={showDeltas} />)}
    </div>
  )
}

/** True when a client would see no tile, so the whole section (and its nav entry) is dropped. A pending rank counts as a
 *  tile here; when it is the client's only one, kpiStripWaitsOnRank says so and the section waits for it. */
export function kpiStripHidden(ctx: PeecCtx): boolean {
  return ctx.audience === 'client' && tilesFor(ctx).length === 0
}

/** For a client, the pending rank fetch when it is the only tile left: whether the strip shows at all depends on it, so the
 *  provider section waits for it before laying out (index.tsx). Null otherwise. */
export function kpiStripWaitsOnRank(ctx: PeecCtx): Promise<TrackedState> | null {
  if (ctx.audience !== 'client') return null
  const tiles = tilesFor(ctx)
  return tiles.length === 1 && 'pending' in tiles[0] ? tiles[0].pending : null
}

export const kpiCardsV2: PartImpl<PeecCtx> = {
  id: 'kpi-cards',
  version: 2,
  published: true,
  defaultLabel: 'Snapshot KPIs',
  render: (ctx, part) => {
    const pending = ctx.audience === 'client' ? pendingRank(ctx) : null
    if (pending) {
      return (
        <Suspense fallback={<ClientStripSkeleton count={tilesFor(ctx).length} showDeltas={ctx.showDeltas && !ctx.modelActive} />}>
          <SettledClientStrip pending={pending} ctx={ctx} part={part} />
        </Suspense>
      )
    }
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
          <div className={gridOf(tiles.length)}>
            {tiles.map((t) =>
              'pending' in t ? (
                <Suspense key={t.id} fallback={<RankKpiSkeleton showDeltas={ctx.showDeltas} />}>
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
