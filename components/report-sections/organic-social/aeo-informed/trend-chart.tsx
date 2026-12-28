'use client'
// The chart against competitors (spec 2026-12-28-aeo-tab-concept-rebuild.md, C1 to C7): per week and brand, the share of AI answers that used one
// of its social posts or pages as a source. Styled as the shared line chart's kit look is (components/charts/line-chart.tsx, `shaded`: grid,
// axes, tooltip, fill, no animation in the export), with the kit's pills over it, as on every Organic Social graph. That chart has no percent
// format and is every report's, so it is not changed for this.
import { useId, useState, type ReactNode } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CHART_COLORS } from '@/lib/constants'
import { HoverHint } from '@/components/charts/hover-hint'
import { formatMonthDay } from '@/components/charts/line-chart'
import { useExportMode } from '@/components/export/export-mode'
// Types only: the adapter and the notes module reach the server and must never be bundled for the browser.
import type { Trend } from '@/lib/organic-social/aeo-informed/trend'
import type { AeoMark } from '@/lib/organic-social/aeo-tab/notes'
import { NoData } from '../no-data'
import { NO_SOURCE_DATA, PARTIAL_WEEK, TREND, sharePct, shortDay, zoomText } from './copy'
import kit from '../design/kit.module.css'
import f from '../design/frames.module.css'

/** One color per line, in the trend's order: the client in the cyan every Organic Social graph leads with, then up to five competitors. Of our
 *  own chart colors, the five whose closest pair, cyan included, is furthest apart on the kit's card (measured 2026-12-28: 17.8 in full color
 *  vision, 13.0 with a color vision deficiency; 15 and 8 are the floors). Changing one means measuring again. */
export const LINE_COLORS: readonly string[] = [
  CHART_COLORS.primary, CHART_COLORS.email, CHART_COLORS.organicSocial, CHART_COLORS.ga4, CHART_COLORS.neutral, CHART_COLORS.metaAds,
]

type Row = { week: string } & Record<`s${number}`, number | null>
/** One row per week, keyed by its first day, with a column per line (never the brand's name: two brands may share one). */
export const trendRows = (t: Trend): Row[] =>
  t.weeks.map((w, i) => ({ week: w.start, ...Object.fromEntries(t.series.map((s, k) => [`s${k}`, s.values[i]])) }) as Row)

export function weekLabel(t: Trend, start: string): string {
  const partial = t.weeks.find((w) => w.start === start)?.partial
  return `Week of ${shortDay(start)}${partial ? ` ${PARTIAL_WEEK}` : ''}`
}

/** The chart in words, for a screen reader: each brand's first and last week with a value. */
export function trendSummary(t: Trend): string {
  return t.series.map((s) => {
    const at = s.values.flatMap((v, i) => (v === null ? [] : [`${sharePct(v)} in the week of ${shortDay(t.weeks[i].start)}`]))
    if (at.length === 0) return `${s.name}: ${NO_SOURCE_DATA}.`
    return `${s.name}: ${at.length === 1 ? at[0] : `${at[0]}, ${at[at.length - 1]}`}.`
  }).join(' ')
}

/** The marks on a week the chart draws; any other is dropped. */
export function drawnMarks(marks: readonly AeoMark[] | undefined, rows: readonly { week: string }[]): AeoMark[] {
  const weeks = new Set(rows.map((r) => r.week))
  return (marks ?? []).filter((m) => weeks.has(m.week))
}

/** A mark's number on a dot at the top of its dashed line, the note as its hover text, in the frames note classes the Social Listening
 *  marks use (design/charts.tsx NoteMarks). Recharts hands the label the line's viewBox. */
export function MarkLabel({ viewBox, mark }: { viewBox?: { x?: number; y?: number }; mark: AeoMark }) {
  const x = viewBox?.x ?? 0, y = (viewBox?.y ?? 0) + 9
  const r = mark.label.length > 2 ? 14 : 9
  return (
    <g data-note-mark="">
      <title>{`${mark.label}. ${mark.text}`}</title>
      <circle className={f.noteDot} cx={x} cy={y} r={r} />
      <text className={f.noteNum} x={x} y={y + 4} fontSize={11} textAnchor="middle">{mark.label}</text>
    </g>
  )
}

/** A brand's latest week with a value, or null when it has none. */
const latest = (values: readonly (number | null)[]): number | null => values.findLast((v) => v !== null) ?? null

/** The kit's pills, as over every Organic Social graph (trends.tsx): each names a brand and its latest week, and takes its line off or puts it
 *  back. The scale follows the lines left, so with the client off, competitors near 0% can be read. In the PDF, the kit's color key. */
function Brands({ trend, hidden, onToggle }: { trend: Trend; hidden: ReadonlySet<string>; onToggle: (brandId: string) => void }) {
  const exportMode = useExportMode()
  const text = (s: Trend['series'][number]) => { const v = latest(s.values); return v === null ? s.name : `${s.name} ${sharePct(v)}` }
  if (exportMode) {
    return <div className={`${kit.key} mb-3`}>{trend.series.map((s, i) => <span key={s.brandId}><i style={{ background: LINE_COLORS[i] }} />{text(s)}</span>)}</div>
  }
  return (
    <div role="group" aria-label="Brands in the chart" className="mb-4 flex flex-wrap gap-2">
      {trend.series.map((s, i) => {
        const on = !hidden.has(s.brandId)
        return (
          <button key={s.brandId} type="button" aria-pressed={on} className={kit.pill} onClick={() => onToggle(s.brandId)}>
            <span className={kit.dot} style={{ background: on ? LINE_COLORS[i] : 'transparent', border: `1px solid ${LINE_COLORS[i]}` }} />
            {text(s)}
          </button>
        )
      })}
    </div>
  )
}

/** The scale's percents, with the decimals a small scale needs: 2%, 0.1%, 0.05%. */
export const axisPct = (v: number) => `${Number((v * 100).toFixed(3))}%`

/** The scale's marks for a highest value: round steps (1, 2, 2.5 or 5 times a power of ten), three or four of them; 0% and 1% with nothing over 0. */
export function axisTicks(max: number): number[] {
  if (!(max > 0)) return [0, 0.01]
  const raw = max / 4, power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw * (1 - 1e-9))!
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => Number((i * step).toPrecision(6)))
}

/** Under this share of the scale, a line can't be told from the ones beside it. */
const TOO_LOW = 0.2

/** Where a value sits on the graph, 0 to 1 from the bottom. Plain, unless the competitors' highest (`low`) is too low to read beside the
 *  client's: then the lower half runs from 0 to just over them and the upper half from there up, each half even within itself. `split` is the
 *  value the halves meet at. `low` 0: nothing to zoom in on. */
export function trendScale(max: number, low: number): { ticks: number[]; split: number | null; place: (v: number) => number; value: (at: number) => number } {
  const upper = axisTicks(max), top = upper[upper.length - 1]
  if (!(low > 0) || low >= TOO_LOW * top) return { ticks: upper, split: null, place: (v) => v / top, value: (at) => at * top }
  const lower = axisTicks(low), split = lower[lower.length - 1]
  const place = (v: number) => (v <= split ? v / split / 2 : 0.5 + (v - split) / (top - split) / 2)
  return {
    ticks: [...lower, ...upper.filter((t) => place(t) > 0.56)], split, place,
    value: (at) => (at <= 0.5 ? at * 2 * split : split + (at - 0.5) * 2 * (top - split)),
  }
}

type Shown = { at: number; series: Trend['series'][number] }
/** The highest value among some lines, 0 with none. */
const highest = (lines: readonly Shown[]) => Math.max(0, ...lines.flatMap((l) => l.series.values.map((v) => v ?? 0)))

/** The graph of the lines switched on, scaled to them. A line keeps its color: `at` is its place in the trend. */
function Plot({ trend, lines, marks }: { trend: Trend; lines: readonly Shown[]; marks: readonly AeoMark[] }) {
  const exportMode = useExportMode()
  const fillId = useId()
  const own = lines.find((l) => l.series.isOwn)
  const { ticks, split, place, value } = trendScale(highest(lines), own ? highest(lines.filter((l) => l !== own)) : 0)
  const y = (at: number) => (row: Row) => { const v = row[`s${at}`]; return v === null ? null : place(v) }
  const still = exportMode ? { isAnimationActive: false } : {}
  // A line needs two weeks side by side; a week alone (the first of a new month, or one between empty weeks) is drawn as a dot.
  const alone = (values: (number | null)[], i: number) => values[i] !== null && (values[i - 1] ?? null) === null && (values[i + 1] ?? null) === null
  return (
    <ResponsiveContainer width="100%" height={split === null ? 260 : 340}>
      <ComposedChart data={trendRows(trend)} margin={{ top: marks.length ? 24 : 8, right: 12, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={LINE_COLORS[0]} stopOpacity={0.35} /><stop offset="1" stopColor={LINE_COLORS[0]} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="4 4" stroke="rgba(255,255,255,0.08)" />
        <XAxis dataKey="week" tick={{ fill: '#8A8A8A', fontSize: 12 }} axisLine={{ stroke: 'rgba(255,255,255,0.06)' }} tickLine={false} tickFormatter={(v) => formatMonthDay(v)} />
        {/* Room under 0%, so a line at zero is not drawn on the axis itself. */}
        <YAxis domain={[0, 1]} ticks={ticks.map(place)} interval={0} padding={{ bottom: 10 }} tick={{ fill: '#8A8A8A', fontSize: 12 }} axisLine={false} tickLine={false} tickFormatter={(at) => axisPct(value(at))} />
        {split !== null && (
          <ReferenceArea y1={0} y2={place(split)} fill="#FFFFFF" fillOpacity={0.035} stroke="none"
            label={{ value: zoomText(axisPct(split)), position: 'insideTopLeft', fill: '#FFFFFF', fillOpacity: 0.75, fontSize: 11 }} />
        )}
        {split !== null && <ReferenceLine y={place(split)} stroke="rgba(255,255,255,0.35)" />}
        <Tooltip
          formatter={(v, name) => [typeof v === 'number' ? sharePct(value(v)) : '', name]}
          labelFormatter={(label) => weekLabel(trend, String(label))}
          itemStyle={{ color: '#FFFFFF' }}
          contentStyle={{ background: '#272727', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', color: '#FFFFFF', fontSize: '13px' }}
        />
        {own && <Area type="monotone" dataKey={y(own.at)} fill={`url(#${fillId})`} stroke="none" activeDot={false} tooltipType="none" legendType="none" connectNulls={false} {...still} />}
        {lines.map(({ at, series: s }) => (
          <Line key={s.brandId} name={s.name} type="monotone" dataKey={y(at)} stroke={LINE_COLORS[at]} strokeWidth={2} connectNulls={false} {...still}
            dot={(p: { cx?: number; cy?: number; index?: number }) => (alone(s.values, p.index ?? -1)
              ? <circle key={`${s.brandId}-${p.index}`} data-lone-week="" cx={p.cx} cy={p.cy} r={4} fill={LINE_COLORS[at]} />
              : <g key={`${s.brandId}-${p.index}`} />)} />
        ))}
        {marks.map((m) => (
          <ReferenceLine key={`note-${m.week}`} x={m.week} stroke="rgba(255,255,255,0.55)" strokeWidth={1.5} strokeDasharray="3 3" ifOverflow="extendDomain"
            label={(p: { viewBox?: { x?: number; y?: number } }) => <MarkLabel viewBox={p.viewBox} mark={m} />} />
        ))}
      </ComposedChart>
    </ResponsiveContainer>
  )
}

/** `marks`: approved notes. `below`: what sits under the chart (its notes and analysis box), one PDF block with it. */
export function AeoTrendChart({ trend, marks, below }: { trend: Trend; marks?: readonly AeoMark[]; below?: ReactNode }) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) => setHidden((prev) => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next })
  const empty = trend.series.every((s) => s.values.every((v) => v === null))
  const lines = trend.series.map((series, at) => ({ series, at })).filter((l) => !hidden.has(l.series.brandId))
  return (
    <div className={f.item} data-export-block="">
      {/* `relative` holds the spoken summary (sr-only is absolute) inside the page's scroll area. */}
      <div className={`${kit.card} relative`}>
        <div className={kit.cardHead}><h3 className={f.titleTip}>{TREND.title}<HoverHint text={TREND.tooltip} /></h3></div>
        <p className="mb-4 mt-1 text-sm text-text-muted">{TREND.line}</p>
        {empty ? <NoData message={NO_SOURCE_DATA} /> : (
          <>
            <p className="sr-only">{trendSummary(trend)}</p>
            <Brands trend={trend} hidden={hidden} onToggle={toggle} />
            <Plot trend={trend} lines={lines} marks={drawnMarks(marks, trendRows(trend))} />
          </>
        )}
        <p className={kit.note}>{TREND.note}</p>
      </div>
      {below}
    </div>
  )
}
