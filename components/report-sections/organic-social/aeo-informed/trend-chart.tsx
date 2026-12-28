'use client'
// The chart against competitors (spec 2026-12-28-aeo-tab-concept-rebuild.md, C1 to C7): per week and brand, the share of AI answers that used one
// of its social posts or pages as a source. Styled as the shared line chart is (components/charts/line-chart.tsx: grid, axes, tooltip, no
// animation in the export), which has no percent format and is every report's, so it is not changed for this.
import type { ReactNode } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CHART_COLORS } from '@/lib/constants'
import { HoverHint } from '@/components/charts/hover-hint'
import { formatMonthDay } from '@/components/charts/line-chart'
import { useExportMode } from '@/components/export/export-mode'
// Types only: the adapter and the notes module reach the server and must never be bundled for the browser.
import type { Trend } from '@/lib/organic-social/aeo-informed/trend'
import type { AeoMark } from '@/lib/organic-social/aeo-tab/notes'
import { NoData } from '../no-data'
import { NO_SOURCE_DATA, PARTIAL_WEEK, TREND, sharePct, shortDay } from './copy'
import kit from '../design/kit.module.css'
import f from '../design/frames.module.css'

/** One look per line, in the trend's order: the client (brand green, solid, thicker), then up to five competitors. Each also has its own
 *  dashes, so color is never the only cue. The five are the set of our own chart colors whose closest pair, the client's green included, is
 *  furthest apart on the kit's black card (measured 2026-12-28: 17.8 in full color vision, 13.0 with a color vision deficiency; 15 and 8 are
 *  the floors). Changing one means measuring again. */
export const LINE_STYLE: readonly { color: string; width: number; dash: string | undefined }[] = [
  { color: 'var(--color-brand-green)', width: 3, dash: undefined },
  { color: CHART_COLORS.ga4, width: 2, dash: '8 4' },
  { color: CHART_COLORS.organicSocial, width: 2, dash: '2 3' },
  { color: CHART_COLORS.blended, width: 2, dash: '12 4 2 4' },
  { color: CHART_COLORS.metaAds, width: 2, dash: '5 5' },
  { color: CHART_COLORS.neutral, width: 2, dash: '16 6' },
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

function Legend({ trend }: { trend: Trend }) {
  return (
    <ul aria-label="Brands in the chart" className="mb-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {trend.series.map((s, i) => (
        <li key={s.brandId} className={`flex items-center gap-2 ${s.isOwn ? 'font-bold text-white' : 'text-text-muted'}`}>
          <svg width="28" height="8" aria-hidden="true" style={{ width: 28, height: 8, flex: 'none' }}>
            <line x1="0" x2="28" y1="4" y2="4" stroke={LINE_STYLE[i].color} strokeWidth={LINE_STYLE[i].width} strokeDasharray={LINE_STYLE[i].dash} />
          </svg>
          {s.name}
        </li>
      ))}
    </ul>
  )
}

const axisPct = (v: number) => sharePct(v).replace('.0%', '%')

/** `marks`: approved notes. `below`: what sits under the chart (its notes and analysis box), one PDF block with it. */
export function AeoTrendChart({ trend, marks, below }: { trend: Trend; marks?: readonly AeoMark[]; below?: ReactNode }) {
  const exportMode = useExportMode()
  const rows = trendRows(trend)
  const shown = drawnMarks(marks, rows)
  const empty = trend.series.every((s) => s.values.every((v) => v === null))
  // A line needs two weeks side by side; a week alone (the first of a new month, or one between empty weeks) is drawn as a dot.
  const alone = (values: (number | null)[], i: number) => values[i] !== null && (values[i - 1] ?? null) === null && (values[i + 1] ?? null) === null
  return (
    <div className={f.item} data-export-block="">
      <div className={kit.card}>
        <div className={kit.cardHead}><h3 className={f.titleTip}>{TREND.title}<HoverHint text={TREND.tooltip} /></h3></div>
        <p className="mb-4 mt-1 text-sm text-text-muted">{TREND.line}</p>
        {empty ? <NoData message={NO_SOURCE_DATA} /> : (
          <>
            <p className="sr-only">{trendSummary(trend)}</p>
            <Legend trend={trend} />
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={rows} margin={{ top: shown.length ? 24 : 8, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="week" tick={{ fill: '#8A8A8A', fontSize: 12 }} axisLine={{ stroke: 'rgba(255,255,255,0.06)' }} tickLine={false} tickFormatter={(v) => formatMonthDay(v)} />
                <YAxis domain={[0, 'auto']} tick={{ fill: '#8A8A8A', fontSize: 12 }} axisLine={false} tickLine={false} tickFormatter={axisPct} />
                <Tooltip
                  formatter={(v, name) => [typeof v === 'number' ? sharePct(v) : '', name]}
                  labelFormatter={(label) => weekLabel(trend, String(label))}
                  itemStyle={{ color: '#FFFFFF' }}
                  contentStyle={{ background: '#272727', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', color: '#FFFFFF', fontSize: '13px' }}
                />
                {trend.series.map((s, i) => (
                  <Line key={s.brandId} name={s.name} type="monotone" dataKey={`s${i}`} stroke={LINE_STYLE[i].color} strokeWidth={LINE_STYLE[i].width} strokeDasharray={LINE_STYLE[i].dash}
                    connectNulls={false} {...(exportMode ? { isAnimationActive: false } : {})}
                    dot={(p: { cx?: number; cy?: number; index?: number }) => (alone(s.values, p.index ?? -1)
                      ? <circle key={`${s.brandId}-${p.index}`} data-lone-week="" cx={p.cx} cy={p.cy} r={4} fill={LINE_STYLE[i].color} />
                      : <g key={`${s.brandId}-${p.index}`} />)} />
                ))}
                {shown.map((m) => (
                  <ReferenceLine key={`note-${m.week}`} x={m.week} stroke="rgba(255,255,255,0.55)" strokeWidth={1.5} strokeDasharray="3 3" ifOverflow="extendDomain"
                    label={(p: { viewBox?: { x?: number; y?: number } }) => <MarkLabel viewBox={p.viewBox} mark={m} />} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </>
        )}
        <p className={kit.note}>{TREND.note}</p>
      </div>
      {below}
    </div>
  )
}
