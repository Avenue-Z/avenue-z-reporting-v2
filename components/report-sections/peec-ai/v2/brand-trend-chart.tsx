'use client'

import { useId, useMemo, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { cn } from '@/lib/utils'
import { bucketDaily } from '@/lib/aeo/bucket'
import type { BucketGranularity, ChartBucket, DailyPoint } from '@/lib/aeo/types'
import { useExportMode } from '@/components/export/export-mode'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import { SwitchPill } from './switch-pill'
import {
  MAX_COMPETITOR_LINES, TREND_PARAM, defaultTrendSelection, parseTrendParam, serializeTrend, type TrendSelection,
} from './trend-selection'
import { shadeRange } from './trend-shading'

export type TrendSeries = { key: string; name: string; color: string; isYou: boolean; points: DailyPoint[] }
type DateWindow = { start: string; end: string }
type Line = { s: TrendSeries; buckets: ChartBucket[] }

const GRANULARITIES: { id: BucketGranularity; label: string }[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly' },
]

const CAP_LINE = `Up to ${MAX_COMPETITOR_LINES + 1} lines at once. Uncheck a brand to add another.`

function summaryLine(clientName: string | null, competitors: number, g: BucketGranularity): string {
  const others = competitors > 0 ? `${competitors} ${competitors === 1 ? 'competitor' : 'competitors'}` : null
  const drawn = [clientName, others].filter(Boolean).join(' and ')
  return `${drawn} · ${g}`
}

/**
 * Section 02's year-to-date visibility trend, one line per brand. The competitor selection lives in the URL
 * (`aeoTrend`, ./trend-selection.ts) so the PDF export draws the same lines; the granularity is local, weekly by default.
 * Competitors off draws the client's line alone with the selected period shaded, and its comparison period in a lighter
 * tone when deltas show. With no client line (no brand identified, or a resolved brand with no year-to-date points) the
 * switch is hidden, a muted line says which, and `aeoTrend=off` reads as the default: the competitor lines always draw.
 * Only the client's line is filled underneath: eight fills would hide each other.
 */
export function BrandTrendChart({
  series,
  clientName,
  competitorKeysByVisibility,
  period,
  comparePeriod,
  showDeltas,
  lastYear,
  note,
}: {
  series: TrendSeries[]
  /** The resolved client brand (`VisibilityV2.you`), or null when none is identified. Not derived from `series`: a resolved client can have no points. */
  clientName: string | null
  competitorKeysByVisibility: string[]
  period: DateWindow
  comparePeriod: DateWindow | null
  showDeltas: boolean
  /** Set early in a year, while the series are all of last year: that year. */
  lastYear?: number | null
  note: string | null
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const exporting = useExportMode()
  const fillId = useId()
  const [granularity, setGranularity] = useState<BucketGranularity>('weekly')
  const [hovered, setHovered] = useState<number | null>(null)

  const bucketed = useMemo(
    () => series.map((s) => ({ s, buckets: bucketDaily(s.points, granularity) })),
    [series, granularity],
  )
  // The client's line, when it has a point to plot (unreadable dates bucket to nothing at every granularity). The switch, the
  // `off` fallback, the legend entry and the export summary follow this; the status copy follows `clientName`.
  const client = bucketed.find((b) => b.s.isYou && b.buckets.length > 0)?.s ?? null
  const clientNoData = clientName !== null && client === null
  const parsed = parseTrendParam(searchParams.get(TREND_PARAM), competitorKeysByVisibility)
  // Without a client line, competitors off would draw nothing and the switch is hidden: read `off` as the default instead.
  const selection = client !== null || parsed.competitors ? parsed : defaultTrendSelection(competitorKeysByVisibility)
  // One x axis for every brand, drawn or not, so ticking a box never shifts it.
  const { keys, labels } = useMemo(() => {
    const byKey = new Map<string, string>()
    for (const { buckets } of bucketed) for (const b of buckets) byKey.set(b.key, b.label)
    const sorted = [...byKey.keys()].sort()
    return { keys: sorted, labels: sorted.map((k) => byKey.get(k)!) }
  }, [bucketed])

  const seriesByKey = new Map(series.map((s) => [s.key, s]))
  const legendCompetitors = competitorKeysByVisibility
    .map((key) => seriesByKey.get(key))
    .filter((s): s is TrendSeries => s !== undefined && !s.isYou)
  const selectedKeys = selection.competitors ? selection.selected : []
  const bucketedByKey = new Map(bucketed.map((b) => [b.s.key, b]))
  // Competitors in selection order first, the client last so its line sits on top.
  const drawn: Line[] = [
    ...selectedKeys.map((key) => bucketedByKey.get(key)).filter((b): b is Line => b !== undefined && !b.s.isYou),
    ...bucketed.filter((b) => b.s.isYou),
  ].filter((b) => b.buckets.length > 0)
  // The line the shaded area sits under. A single bucket is a dot, with nothing under it to fill.
  const filled = drawn.find((d) => d.s.isYou && d.buckets.length > 1)
  const drawnCompetitors = drawn.filter((d) => !d.s.isYou).length
  const atCap = selection.competitors && selection.selected.length >= MAX_COMPETITOR_LINES

  if (keys.length === 0) return null

  const n = keys.length
  const index = new Map(keys.map((k, i) => [k, i]))
  const chartMax = Math.max(1, ...drawn.flatMap((d) => d.buckets.map((b) => b.visibility)))
  const x = (i: number) => ((i + 0.5) / n) * 100
  const y = (v: number) => 100 - (v / chartMax) * 100
  const pointsOf = (buckets: ChartBucket[]) => {
    const pts = buckets.map((b) => `${x(index.get(b.key)!).toFixed(2)},${y(b.visibility).toFixed(2)}`)
    // A lone bucket (Q1 at quarterly) still shows: a zero-length segment with round caps is a dot.
    return (pts.length === 1 ? [pts[0], pts[0]] : pts).join(' ')
  }
  /** The line closed down to the axis at both ends. */
  const areaOf = (buckets: ChartBucket[]) => {
    const pts = pointsOf(buckets).split(' ')
    const xOf = (pt: string) => pt.split(',')[0]
    return `M${xOf(pts[0])},100 L${pts.join(' L')} L${xOf(pts[pts.length - 1])},100 Z`
  }

  const periodBand = selection.competitors ? null : shadeRange(keys, granularity, period)
  const comparisonBand =
    selection.competitors || !showDeltas || !comparePeriod ? null : shadeRange(keys, granularity, comparePeriod)
  const bandStyle = (r: { left: number; width: number }) => ({ left: `${r.left}%`, width: `${r.width}%` })

  function write(next: TrendSelection) {
    const params = new URLSearchParams(searchParams.toString())
    const value = serializeTrend(next, competitorKeysByVisibility)
    if (value === null) params.delete(TREND_PARAM)
    else params.set(TREND_PARAM, value)
    const qs = params.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }
  function toggleCompetitors() {
    write(selection.competitors ? { competitors: false, selected: [] } : defaultTrendSelection(competitorKeysByVisibility))
  }
  function toggleBrand(key: string) {
    const selected = selection.selected.includes(key)
      ? selection.selected.filter((k) => k !== key)
      : [...selection.selected, key]
    write({ competitors: true, selected })
  }

  const labelEvery = Math.max(1, Math.ceil(n / 16))
  const dot = (color: string) => <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
  const bandKey = !selection.competitors && (periodBand || comparisonBand) && (
    <div className="flex items-center gap-4 text-[11px] text-text-muted">
      {periodBand && (
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-sm border border-white/[0.12] bg-white/[0.08]" />
          Selected period
        </span>
      )}
      {comparisonBand && (
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-sm border border-white/[0.08] bg-white/[0.04]" />
          Comparison period
        </span>
      )}
    </div>
  )

  return (
    <div className={kit.card} data-export-block="">
      <div className={kit.cardHead}>
        <p className={kit.meta}>
          {exporting
            ? `${summaryLine(client?.name ?? null, drawnCompetitors, granularity)}${lastYear ? ` · ${lastYear}` : ''}`
            : lastYear ? `All of ${lastYear}` : 'Year to date'}
        </p>
        {!exporting && (
          <div className={kit.topics} data-export-hide="">
            {GRANULARITIES.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={granularity === id} onClick={() => setGranularity(id)} className={kit.pill}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={kit.cardBody}>
        {clientName === null && <p className="mb-3 text-xs text-text-muted">Client brand not identified for this project.</p>}
        {clientNoData && <p className="mb-3 text-xs text-text-muted">{lastYear ? `No ${lastYear} data for ${clientName}.` : `No year-to-date data for ${clientName} yet.`}</p>}

        <div className="flex gap-2">
          <div className="flex h-40 w-9 shrink-0 flex-col justify-between text-right">
            {[chartMax, chartMax * 0.75, chartMax * 0.5, chartMax * 0.25, 0].map((v, i) => (
              <span key={i} className="text-[10px] leading-none tabular-nums text-text-muted">{Math.round(v)}%</span>
            ))}
          </div>
          <div className="relative h-40 flex-1">
            {comparisonBand && <div data-band="comparison" className="absolute inset-y-0 bg-white/[0.04]" style={bandStyle(comparisonBand)} />}
            {periodBand && <div data-band="period" className="absolute inset-y-0 bg-white/[0.08]" style={bandStyle(periodBand)} />}
            <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
              {[0, 25, 50, 75, 100].map((at) => (
                <line key={at} className={kit.gridLine} x1={0} x2={100} y1={at} y2={at} vectorEffect="non-scaling-stroke" />
              ))}
              {filled && (
                <>
                  <defs>
                    <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0" stopColor={filled.s.color} stopOpacity={0.35} />
                      <stop offset="1" stopColor={filled.s.color} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <path data-area="" d={areaOf(filled.buckets)} fill={`url(#${fillId})`} />
                </>
              )}
              {drawn.map(({ s, buckets }) => (
                <polyline
                  key={s.key}
                  data-brand={s.key}
                  points={pointsOf(buckets)}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={s.isYou ? 2.5 : 1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
            {!exporting && (
              <div className="absolute inset-0 flex">
                {keys.map((key, i) => (
                  <div key={key} className="relative h-full flex-1" onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)}>
                    {hovered === i && (
                      <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md border border-white/[0.08] bg-bg-surface px-2.5 py-1.5 text-xs shadow-xl">
                        <p className="mb-1 text-text-muted">{labels[i]}</p>
                        {[...drawn].reverse().map(({ s, buckets }) => {
                          const b = buckets.find((bk) => bk.key === key)
                          return b ? (
                            <p key={s.key} className="flex items-center gap-1.5 text-white">
                              {dot(s.color)}
                              {s.name}: <span className="font-bold tabular-nums">{b.visibility.toFixed(1)}%</span>
                            </p>
                          ) : null
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="mt-2 flex gap-2">
          <div className="w-9 shrink-0" />
          <div className="flex flex-1">
            {keys.map((key, i) => (
              <div key={key} className="flex-1 overflow-hidden text-center">
                {i % labelEvery === 0 && <span className="text-[9px] tabular-nums text-text-muted">{labels[i]}</span>}
              </div>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3">
          {/* Without a client line, competitors off would draw nothing: no switch then. */}
          {!exporting && client !== null && (
            <div>
              <SwitchPill label="Show competitors" checked={selection.competitors} onClick={toggleCompetitors} />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-text-muted">
            {exporting
              ? drawn.slice().reverse().map(({ s }) => (
                  <span key={s.key} className="flex items-center gap-1.5">{dot(s.color)}{s.name}</span>
                ))
              : (
                <>
                  {client && (
                    <label className="flex items-center gap-1.5 font-semibold text-white">
                      <input type="checkbox" aria-label={client.name} checked disabled readOnly className="accent-[#60FDFF]" />
                      {dot(client.color)}
                      {client.name}
                    </label>
                  )}
                  {selection.competitors && legendCompetitors.map((s) => {
                    const checked = selection.selected.includes(s.key)
                    return (
                      <label key={s.key} className={cn('flex items-center gap-1.5', !checked && atCap && 'opacity-50')}>
                        <input
                          type="checkbox"
                          aria-label={s.name}
                          checked={checked}
                          disabled={!checked && atCap}
                          onChange={() => toggleBrand(s.key)}
                        />
                        {dot(s.color)}
                        {s.name}
                      </label>
                    )
                  })}
                </>
              )}
          </div>
          {!exporting && atCap && <p className="text-xs text-text-muted">{CAP_LINE}</p>}
          {bandKey}
          {note && <p className="text-xs text-text-muted">{note}</p>}
        </div>
      </div>
    </div>
  )
}
