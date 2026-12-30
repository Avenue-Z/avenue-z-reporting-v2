import { getVisibilityV2 } from '@/lib/aeo/v2/visibility'
import type { PeecCtx } from '../ctx'
import { FALLBACK_COLOR, brandColors, brandKey } from './brand-colors'
import { fetchCompareMode, periodWindows } from './compare'
import { BrandTrendChart, type TrendSeries } from './brand-trend-chart'

/** Two decimals is far finer than the chart draws or the tooltip prints (one decimal); it keeps float noise out of the payload. */
const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Section 02's trend chart, fetched server-side. The chart is year to date, so its series come from the trend (every brand with
 * a year-to-date point), never from the selected window's rows: brands ranked in the window follow the brand table's order
 * (visibility desc), then the rest by name, so the legend and the default selection follow the table. The client is the
 * fetcher's `you` (roster and configured name), and colors depend on the roster only, never on rank.
 */
export async function VisibilityV2Section({
  ctx,
}: {
  ctx: Pick<PeecCtx, 'provider' | 'clientSlug' | 'dateRange' | 'compare' | 'showDeltas' | 'modelActive'>
}) {
  if (!ctx.clientSlug) return null
  const range = ctx.dateRange ?? 'last_30_days'
  const v = await getVisibilityV2(ctx.provider, ctx.clientSlug, range, fetchCompareMode(ctx.compare))

  const colors = brandColors(v.roster, v.you)
  const rankByName = new Map(v.brands.map((b) => [b.name, b.rank]))
  const unranked = Number.MAX_SAFE_INTEGER
  const ordered = [...v.trend].sort(
    (a, b) =>
      (rankByName.get(a.name) ?? unranked) - (rankByName.get(b.name) ?? unranked) ||
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
  )
  const series: TrendSeries[] = ordered.map((t) => ({
    key: brandKey(t.name),
    name: t.name,
    color: colors.get(t.name) ?? FALLBACK_COLOR,
    isYou: t.name === v.you,
    points: t.points.map((p) => ({ ...p, visibility: round2(p.visibility) })),
  }))
  if (!series.some((s) => s.points.length > 0)) return null

  const { period, comparePeriod } = periodWindows(range, ctx.compare)
  return (
    <BrandTrendChart
      series={series}
      clientName={v.you}
      competitorKeysByVisibility={series.filter((s) => !s.isYou).map((s) => s.key)}
      period={period}
      comparePeriod={comparePeriod}
      showDeltas={ctx.showDeltas}
      lastYear={v.trendLastYear}
      note={ctx.modelActive ? 'Model filter not applied here: all models.' : null}
    />
  )
}
