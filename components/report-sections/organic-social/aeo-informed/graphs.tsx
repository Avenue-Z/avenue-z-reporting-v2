'use client'
// The four graphs, two across (spec section 3, item 2). Their own small line chart, styled exactly as the shared one
// (components/charts/line-chart.tsx: grid, axes, tooltip, 2 px line, no dots, no animation in the export), because the first graph is a
// percent and the shared chart has no percent format; changing it would touch every report that uses it.
// Colors (spec section 3, Avenue Z brand colors with continuity across the dashboard), read from the constants, never repeated:
// used as a source: brand green, a color no Organic Social line uses; all platforms: white, the dashboard's color for totals across
// channels (CHART_COLORS.blended); LinkedIn and the fourth graph: that platform's line color on the other Organic Social tabs (CHANNEL_COLOR).
import { useId, type ReactNode } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CHART_COLORS } from '@/lib/constants'
// The pure graph module only: the adapter's entry point (index.ts) reaches the Peec reader and must never be bundled for the browser.
import type { GraphId, GraphPoint } from '@/lib/organic-social/aeo-informed/graphs'
import { drawnGraphIds } from '@/lib/organic-social/aeo-tab/graph-titles'
import type { AeoMark } from '@/lib/organic-social/aeo-tab/notes'
import type { FourthGraph } from '@/lib/organic-social/aeo-informed/fourth-graph'
import { useExportMode } from '@/components/export/export-mode'
import { formatMonthDay } from '@/components/charts/line-chart'
import { CHANNEL_COLOR } from '../trends'
import { NoData } from '../no-data'
import { GRAPH_TITLE, NO_SOURCE_DATA, PARTIAL_WEEK, aeoPct } from './copy'
import kit from '../design/kit.module.css'
import f from '../design/frames.module.css'

export type GraphSpec = { id: GraphId; title: string; color: string; unit: 'percent' | 'citations' }

const COLOR: Record<GraphId, string> = {
  used_as_source_all: 'var(--color-brand-green)',
  citations_all: CHART_COLORS.blended,
  citations_linkedin: CHANNEL_COLOR.LinkedIn,
  citations_instagram: CHANNEL_COLOR.Instagram,
  citations_tiktok: CHANNEL_COLOR.TikTok,
}

/** The graphs drawn, in page order: four, or three when the client's setting hides the fourth (hideFourthGraph, feedback 2026-12-01). */
export function graphSpecs(fourth: FourthGraph, hideFourth = false): GraphSpec[] {
  return drawnGraphIds(fourth, hideFourth).map((id) => ({ id, title: GRAPH_TITLE[id], color: COLOR[id], unit: id === 'used_as_source_all' ? 'percent' : 'citations' }))
}

/** An approved note's mark (spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.3), built by lib/organic-social/aeo-tab/notes.ts. A type
 *  import only: that module reaches the database, and this one runs in the browser. */
export type { AeoMark }

/** The marks on a week the graph draws; any other is dropped. */
export function drawnMarks(marks: readonly AeoMark[] | undefined, rows: readonly { week: string }[]): AeoMark[] {
  const weeks = new Set(rows.map((r) => r.week))
  return (marks ?? []).filter((m) => weeks.has(m.week))
}

/** A mark's number on a dot at the top of its dashed line, the note as its hover text, in the frames note classes the Social Listening
 *  marks use (design/charts.tsx NoteMarks). Recharts hands the label the line's viewBox. */
function MarkLabel({ viewBox, mark }: { viewBox?: { x?: number; y?: number }; mark: AeoMark }) {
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

/** A percent graph's value is a fraction (0.12 is 12%), shown as every percent on the tab is (aeoPct); citations as whole numbers. */
export function formatGraphValue(unit: 'percent' | 'citations', v: number): string {
  return unit === 'percent' ? aeoPct(v) : v.toLocaleString('en-US')
}

/** One row per weekly bucket, keyed by its first day. A null value is a gap in the line (the adapter's "no source" state). */
export function chartRows(points: GraphPoint[]): { week: string; value: number | null; partial: boolean }[] {
  return points.map((p) => ({ week: p.weekStart, value: p.value, partial: p.partial }))
}

/** `look="kit"` (the tab's `design: "kit"` setting): the card is the design kit's card and the line gets the shaded fill the
 *  shared chart draws (components/charts/line-chart.tsx, `shaded`: a 0.35 to 0 gradient under the line, a Recharts
 *  ComposedChart because a LineChart draws no Area). Absent: exactly as before. */
function Graph({ spec, points, look, marks }: { spec: GraphSpec; points: GraphPoint[]; look?: 'kit'; marks?: readonly AeoMark[] }) {
  const exportMode = useExportMode()
  // One fill id per chart, only characters safe inside url(#...), as the shared chart does.
  const fillId = `aeo-fill-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`
  const shaded = look === 'kit'
  const Chart = shaded ? ComposedChart : LineChart
  const rows = chartRows(points)
  const shownMarks = drawnMarks(marks, rows)
  const empty = rows.length === 0 || rows.every((r) => r.value === null)
  const fmt = (v: unknown) => (typeof v === 'number' ? formatGraphValue(spec.unit, v) : '')
  return (
    <div className={shaded ? kit.card : 'rounded-lg border border-white/[0.08] bg-bg-surface p-5'}>
      <h3 className="mb-3 text-sm font-extrabold text-white">{spec.title}</h3>
      {empty ? <NoData message={NO_SOURCE_DATA} /> : (
        <ResponsiveContainer width="100%" height={220}>
          <Chart data={rows} margin={{ top: shownMarks.length ? 24 : 8, right: 8, bottom: 0, left: 0 }}>
            {shaded && (
              <defs>
                <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor={spec.color} stopOpacity={0.35} />
                  <stop offset="1" stopColor={spec.color} stopOpacity={0} />
                </linearGradient>
              </defs>
            )}
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
            <XAxis dataKey="week" tick={{ fill: '#8A8A8A', fontSize: 12 }} axisLine={{ stroke: 'rgba(255,255,255,0.06)' }} tickLine={false} tickFormatter={(v) => formatMonthDay(v)} />
            <YAxis domain={[0, 'auto']} allowDecimals={spec.unit === 'percent'} tick={{ fill: '#8A8A8A', fontSize: 12 }} axisLine={false} tickLine={false} tickFormatter={fmt} />
            <Tooltip
              formatter={(v) => [fmt(v), spec.unit === 'percent' ? 'Used as a source' : 'Citations']}
              labelFormatter={(label) => {
                const row = rows.find((r) => r.week === label)
                return `Week of ${formatMonthDay(String(label))}${row?.partial ? ` ${PARTIAL_WEEK}` : ''}`
              }}
              contentStyle={{ background: '#272727', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', color: '#FFFFFF', fontSize: '13px' }}
            />
            {shaded && (
              <Area type="monotone" dataKey="value" fill={`url(#${fillId})`} stroke="none" activeDot={false} tooltipType="none" legendType="none"
                connectNulls={false} {...(exportMode ? { isAnimationActive: false } : {})} />
            )}
            <Line type="monotone" dataKey="value" stroke={spec.color} strokeWidth={2} dot={false} connectNulls={false} {...(exportMode ? { isAnimationActive: false } : {})} />
            {shownMarks.map((m) => (
              <ReferenceLine key={`note-${m.week}`} x={m.week} stroke="rgba(255,255,255,0.55)" strokeWidth={1.5} strokeDasharray="3 3" ifOverflow="extendDomain"
                label={(p: { viewBox?: { x?: number; y?: number } }) => <MarkLabel viewBox={p.viewBox} mark={m} />} />
            ))}
          </Chart>
        </ResponsiveContainer>
      )}
    </div>
  )
}

/**
 * The graphs. `hideFourth` (the client's hideFourthGraph): three graphs, one per row (feedback 2026-12-01: "stack these one by one").
 * `marks`: approved notes per graph. `below`: what sits under each graph (its notes list and analysis box, section.tsx), each graph then
 * a frames item (card, then its node). `blocks`: each graph, with what sits under it, is its own PDF block, so a stack taller than a page
 * breaks between graphs, never through one (issue #576; section.tsx then drops the section's own block). With none of these the markup is
 * exactly as before.
 */
export function AeoGraphs({ graphs, fourthGraph, look, hideFourth, marks, below, blocks }: {
  graphs: GraphPoint[]; fourthGraph: FourthGraph; look?: 'kit'; hideFourth?: boolean
  marks?: Partial<Record<GraphId, readonly AeoMark[]>>; below?: Partial<Record<GraphId, ReactNode>>; blocks?: boolean
}) {
  return (
    <div className={hideFourth ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-4 md:grid-cols-2'}>
      {graphSpecs(fourthGraph, hideFourth).map((spec) => {
        const card = <Graph key={spec.id} spec={spec} points={graphs.filter((p) => p.graphId === spec.id)} {...(look ? { look } : {})} {...(marks?.[spec.id] ? { marks: marks[spec.id] } : {})} />
        const under = below?.[spec.id]
        const block = blocks ? { 'data-export-block': '' } : {}
        if (under) return <div key={spec.id} className={f.item} {...block}>{card}{under}</div>
        return blocks ? <div key={spec.id} {...block}>{card}</div> : card
      })}
    </div>
  )
}
