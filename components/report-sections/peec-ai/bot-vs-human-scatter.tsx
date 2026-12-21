'use client'

// FB-037: Recharts ScatterChart for §D "AI Bot Traffic vs. Human Traffic".
//
// X-axis = AI crawler visits per page (selected range, Profound bots report).
// Y-axis = Human GA4 sessions per page (selected range, sessionSource not in
//          the AI referrer list).
// 4 quadrants via median-split reference lines + corner labels.

import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts'
import {
  type BotVsHumanScatterView,
  type BotVsHumanState,
  type CrawlerChartState,
  botVsHumanState,
  formatLogTick,
  fromLogAxis,
  logAxis,
  toLogAxis,
} from '@/lib/peec/bot-vs-human-scatter'
import { useExportMode } from '@/components/export/export-mode'
import { cn } from '@/lib/utils'
import { EMPTY_FRAME, type AeoLook } from './content-impact-sections/look'

function formatDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

function crawlerMessage(state: Exclude<CrawlerChartState, 'ok'>, from: string | null, to: string | null): string {
  switch (state) {
    case 'not-connected':
      return "AI crawler data isn't set up for this site yet, so this chart can't be shown."
    case 'no-data':
      return "Profound hasn't recorded any AI crawler visits for this site yet, so this chart can't be shown. Check that the site's log integration is sending data."
    case 'not-tracked-yet':
      return from
        ? `AI crawler tracking for this site starts on ${formatDay(from)}, after the selected period.`
        : 'AI crawler tracking for this site starts after the selected period.'
    case 'stopped':
      return to
        ? `AI crawler data for this site stops on ${formatDay(to)}, before the selected period. The site's log integration may have stopped sending data.`
        : 'AI crawler data for this site stops before the selected period.'
    case 'error':
      return "AI crawler data couldn't be loaded right now. Try again later."
  }
}

/** Says when the crawler data covers less than the selected range; both axes follow it. */
function coverageNote(from: string | null, to: string | null): string | null {
  if (from && to) return `AI crawler data for this site covers ${formatDay(from)} to ${formatDay(to)}, so both axes cover those days only.`
  if (from) return `AI crawler tracking for this site starts on ${formatDay(from)}, so both axes cover ${formatDay(from)} onward.`
  if (to) return `AI crawler data for this site stops on ${formatDay(to)}, so both axes stop there. The site's log integration may have stopped sending data.`
  return null
}

// Message per non-renderable state. Distinguishes "no bot data" from a fully
// empty chart, so the reader isn't shown a degenerate strip of points at x=0.
const EMPTY_MESSAGE: Record<Exclude<BotVsHumanState, 'ok'>, string> = {
  'no-bots':
    "No AI crawler visits in the selected period, so the bot axis can't be plotted.",
  'no-humans': 'No human GA4 sessions in the selected period for these pages.',
  'empty':
    'No page-level crawler or human traffic in the selected period.',
}

// Per-quadrant fill so the four buckets are visually distinct without a legend.
const QUADRANT_FILL: Record<string, string> = {
  'high-bot-high-human': '#60FF80', // green: both high (winners)
  'low-bot-high-human':  '#39A0FF', // blue: human-popular, AI-quiet
  'high-bot-low-human':  '#FFC857', // yellow: AI is crawling, humans aren't visiting
  'low-bot-low-human':   '#888888', // gray: both low (background)
}

// CI-3b: resolve a scatter point's URL for click-to-open. `p.path` is a
// urlJoinKey() output (lib/url.ts): a lowercased path with no host. The link is
// always built on `clientDomain`, the site the crawler data was read for, so a
// crawled path like `//evil.example/login` (anyone can request one with a bot
// user agent) can't send the reader to another site. Leading slashes and
// backslashes are stripped; no domain means the click is a no-op.
export function resolvePointUrl(path: string | undefined, clientDomain: string): string | null {
  if (!path || !clientDomain) return null
  return `https://${clientDomain}/${path.replace(/^[/\\]+/, '')}`
}

export default function BotVsHumanScatter({ data, crawlerState, crawlerFrom, crawlerTo, humansError, clientDomain, look = 'classic' }: BotVsHumanScatterView & { look?: AeoLook }) {
  // In the PDF export the points are drawn complete on first paint (no animation to catch half way).
  const exportMode = useExportMode()
  const state = botVsHumanState(data)
  if (crawlerState !== 'ok' || humansError || state !== 'ok') {
    return (
      <div className={cn('flex h-64 items-center justify-center', EMPTY_FRAME[look])}>
        <p className="max-w-md text-center text-xs text-text-muted">
          {crawlerState !== 'ok' ? crawlerMessage(crawlerState, crawlerFrom, crawlerTo)
            : humansError ? "Human visit data (GA4) couldn't be loaded right now. Try again later."
            : EMPTY_MESSAGE[state as Exclude<BotVsHumanState, 'ok'>]}
        </p>
      </div>
    )
  }

  // Readable foreground (matches the tooltip's white/70 label color, not the
  // low-contrast text-text-muted) plus a semi-opaque chip so the label stays
  // legible sitting on top of chart points.
  const cornerLabel = 'rounded bg-black/40 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white/70'

  // CI-3b: click a point to open its page in a new tab. Recharts passes the
  // point datum as the first (untyped) arg; narrow it to the same payload
  // shape the tooltip already reads (path/bots/humans) instead of using any.
  const handlePointClick = (point: { payload?: { path?: string } }) => {
    const url = resolvePointUrl(point?.payload?.path, clientDomain)
    if (!url) return
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  // Render four overlay labels in a 2x2 CSS grid so each label sits in its
  // true quadrant cell (top-left = Low Bot/High Human, etc.). The top-left
  // cell gets extra left/top offset (pl-10 pt-8 vs. the p-4 used elsewhere)
  // so it clears the rotated Y-axis title ("Human Sessions...", angle -90,
  // position insideLeft) and the densest cluster of high-human points that
  // otherwise sit right under a p-4 corner label. The overlay and the chart share
  // their own relative box, so the labels never sit on the captions below.
  const note = coverageNote(crawlerFrom, crawlerTo)
  // Log axes (see toLogAxis): points carry log positions (x, y) for drawing and
  // the raw counts (bots, humans) for the tooltip.
  const xAxis = logAxis(Math.max(0, ...data.points.map((p) => p.bots)))
  const yAxis = logAxis(Math.max(0, ...data.points.map((p) => p.humans)))
  const tickLabel = (position: number) => formatLogTick(fromLogAxis(position))
  return (
    <div className="w-full">
      <div className="relative">
      <div className="pointer-events-none absolute inset-0 z-10 grid grid-cols-2 grid-rows-2">
        <div className="flex items-start justify-start pl-10 pt-8 pr-4 pb-4"><span className={cornerLabel}>Low Bot, High Human</span></div>
        <div className="flex items-start justify-end p-4"><span className={cornerLabel}>High Bot, High Human</span></div>
        <div className="flex items-end justify-start p-4"><span className={cornerLabel}>Low Bot, Low Human</span></div>
        <div className="flex items-end justify-end p-4"><span className={cornerLabel}>High Bot, Low Human</span></div>
      </div>
      <ResponsiveContainer width="100%" height={420}>
        <ScatterChart margin={{ top: 24, right: 24, bottom: 40, left: 24 }}>
          {/* Solid in the kit look too, unlike its other grids: the caption below calls the medians "the dashed lines". */}
          <CartesianGrid stroke="#FFFFFF14" />
          <XAxis
            type="number"
            dataKey="x"
            name="AI Bot Visits"
            domain={[0, xAxis.top]}
            ticks={xAxis.ticks}
            tickFormatter={tickLabel}
            tick={{ fill: '#9CA3AF', fontSize: 11 }}
            label={{ value: 'AI crawler visits (log scale)', position: 'insideBottom', offset: -10, fill: '#9CA3AF', fontSize: 11 }}
          />
          <YAxis
            type="number"
            dataKey="y"
            name="Human Sessions"
            domain={[0, yAxis.top]}
            ticks={yAxis.ticks}
            tickFormatter={tickLabel}
            tick={{ fill: '#9CA3AF', fontSize: 11 }}
            label={{ value: 'Human sessions (GA4, log scale)', angle: -90, position: 'insideLeft', fill: '#9CA3AF', fontSize: 11 }}
          />
          <Tooltip
            cursor={{ strokeDasharray: '3 3' }}
            content={({ active, payload }) => {
              if (!active || !payload || payload.length === 0) return null
              const p = payload[0]?.payload as { path?: string; bots?: number; humans?: number } | undefined
              if (!p) return null
              return (
                <div className="rounded-md border border-white/[0.08] bg-[#272727] p-3 text-xs">
                  <div className="mb-2 font-semibold text-white">{p.path ?? '(unknown)'}</div>
                  <div className="text-white/70">AI Bot Visits: <span className="tabular-nums text-white">{(p.bots ?? 0).toLocaleString()}</span></div>
                  <div className="text-white/70">Human Sessions: <span className="tabular-nums text-white">{(p.humans ?? 0).toLocaleString()}</span></div>
                </div>
              )
            }}
          />
          <ReferenceLine x={toLogAxis(data.medianBot)} stroke="#FFFFFF80" strokeDasharray="4 4" strokeWidth={1.5} />
          <ReferenceLine y={toLogAxis(data.medianHuman)} stroke="#FFFFFF80" strokeDasharray="4 4" strokeWidth={1.5} />
          <Scatter
            data={data.points.map((p) => ({
              ...p,
              x: toLogAxis(p.bots),
              y: toLogAxis(p.humans),
              fill: QUADRANT_FILL[p.quadrant],
            }))}
            cursor="pointer"
            onClick={handlePointClick}
            {...(exportMode ? { isAnimationActive: false } : {})}
          />
        </ScatterChart>
      </ResponsiveContainer>
      </div>
      {data.totalPages > data.points.length && (
        <p className="mt-2 text-xs text-text-muted">
          Showing {data.points.length.toLocaleString()} of {data.totalPages.toLocaleString()} pages, the busiest in each quadrant in proportion to its size. The dashed lines are the medians of all {data.totalPages.toLocaleString()}.
        </p>
      )}
      {note && <p className="mt-2 text-xs text-text-muted">{note}</p>}
      {/* Draft wording, to be confirmed with Tina at staging QA. */}
      <p className="mt-2 text-xs text-text-muted">
        How to read it: both axes use a log scale (0, 1, 10, 100, …) so quiet and very busy pages fit on one chart. Top right is crawled a lot and visited a lot; top left is visited by people but rarely crawled; bottom right is crawled a lot but few people arrive (AI is reading it, not sending traffic); bottom left gets little of either.
      </p>
    </div>
  )
}
