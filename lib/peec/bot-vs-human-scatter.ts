// lib/peec/bot-vs-human-scatter.ts
//
// FB-037: Pure derivation for the Content Impact section D scatter chart
// "AI Bot Traffic vs. Human Traffic".
//
// Input: per-path AI crawler visits (Profound, lib/profound/crawler-visits.ts)
// and per-path human session counts (GA4, excluding AI-referred sessions). Both
// maps keyed by the canonical urlJoinKey of the path.
//
// Output: one scatter point per page that has any bot OR human traffic. Each
// point carries its quadrant assignment, derived from a median split on each
// axis over every page. Boundary ties go to "low" (strict greater-than
// comparison). With `maxPoints`, only the busiest pages (bots + humans) are
// returned for drawing; the medians still cover every page.
//
// Pages with zero bot AND zero human traffic are dropped (not displayed).
import { AI_REFERRER_DOMAINS } from '@/lib/constants'
import type { GA4DimensionFilter } from '@/lib/ga4/types'
import type { ProfoundCrawlerVisits } from '@/lib/profound/crawler-visits'

export type CrawlerChartState = 'ok' | 'not-connected' | 'not-tracked-yet' | 'stopped' | 'no-data' | 'error'

/**
 * How the page feeds the Profound result (null = the fetch failed) into the chart.
 * - `humanRange`: the GA4 range for the human axis. It covers exactly the days the
 *   crawler data covers, so both axes match. Null = no human query (the chart
 *   shows the crawler message instead).
 * - `from` / `to`: the crawler data's first / last day when that trims the range
 *   (the chart notes it), else null. For 'not-tracked-yet' `from` is the day
 *   tracking starts; for 'stopped' `to` is the last day there is data.
 */
export function crawlerChartInputs(crawler: ProfoundCrawlerVisits | null, startDate: string, endDate: string): {
  state: CrawlerChartState
  from: string | null
  to: string | null
  humanRange: string | null
  domain: string
} {
  const none = { from: null, to: null, humanRange: null, domain: '' }
  if (crawler === null) return { ...none, state: 'error' }
  if (crawler.status === 'not-connected' || crawler.status === 'no-data') return { ...none, state: crawler.status }
  if (crawler.status === 'not-tracked-yet') return { ...none, state: 'not-tracked-yet', from: crawler.trackedFrom }
  if (crawler.status === 'stopped') return { ...none, state: 'stopped', to: crawler.trackedTo }
  return {
    state: 'ok',
    from: crawler.from > startDate ? crawler.from : null,
    to: crawler.to < endDate ? crawler.to : null,
    humanRange: `${crawler.from},${crawler.to}`,
    domain: crawler.domain,
  }
}

/** GA4 filter for the human axis: sessions whose source isn't an AI referrer (same rule as `isAiSource`). */
export function humanSessionsFilter(): GA4DimensionFilter {
  return {
    notExpression: {
      orGroup: {
        expressions: AI_REFERRER_DOMAINS.map((d) => ({
          filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'CONTAINS', value: d, caseSensitive: false } },
        })),
      },
    },
  }
}

export type BotVsHumanQuadrant =
  | 'high-bot-high-human'
  | 'low-bot-high-human'
  | 'high-bot-low-human'
  | 'low-bot-low-human'

export interface BotVsHumanScatterPoint {
  path: string
  bots: number
  humans: number
  quadrant: BotVsHumanQuadrant
}

export interface BotVsHumanScatterResult {
  /** The pages drawn: every page, or a `maxPoints` sample of them. */
  points: BotVsHumanScatterPoint[]
  medianBot: number
  medianHuman: number
  /** Every page with any traffic; the medians and quadrants cover all of them. */
  totalPages: number
  /** Whether any page (drawn or not) has crawler visits / human sessions. */
  anyBots: boolean
  anyHumans: boolean
}

export interface BotVsHumanScatterInput {
  pathBots: Map<string, number>
  pathHumans: Map<string, number>
  /** Draw at most this many points. Each quadrant gets a share in proportion to its
   *  page count, busiest pages first; medians and quadrants use every page. */
  maxPoints?: number
}

/** Everything the chart component needs; built server-side by loadBotVsHumanScatter. */
export interface BotVsHumanScatterView {
  data: BotVsHumanScatterResult
  crawlerState: CrawlerChartState
  /** See crawlerChartInputs: the crawler data's first / last day when it trims the range. */
  crawlerFrom: string | null
  crawlerTo: string | null
  /** The GA4 human-sessions query failed: say so rather than "no human sessions". */
  humansError: boolean
  /** Site the crawler data was read for; point links open pages on it. */
  clientDomain: string
}

// ── Log axes ─────────────────────────────────────────────────────────────────
// Page traffic is heavily skewed: on avenuez.com the median page has 2 crawler
// visits and 3 sessions while the busiest has thousands, so linear axes crush
// almost every point into one corner. The chart plots log10(value + 1): pages
// with 0 visits stay on the axis (a plain log can't show 0), and ticks and the
// tooltip keep the real counts.

/** Position on a log axis for a raw count. */
export function toLogAxis(value: number): number {
  return Math.log10(Math.max(0, value) + 1)
}

/** Raw count at a log-axis position (inverse of toLogAxis). */
export function fromLogAxis(position: number): number {
  return Math.round(10 ** position - 1)
}

/** Raw tick values 0, 1, 10, 100, … up to the first power of ten at or above `max`. */
export function logTicks(max: number): number[] {
  const ticks = [0, 1]
  while (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] * 10)
  return ticks
}

/**
 * Log-axis end and ticks for counts up to `max`. The axis ends 5% past the
 * busiest page rather than at the next power of ten (which could leave most of a
 * decade empty: a max of 1,001 would run to 10k); the ticks are the powers of
 * ten inside it. It always runs at least to 10, so a near-empty chart still gets
 * 0, 1 and 10 rather than just 0 and 1.
 */
export function logAxis(max: number): { top: number; ticks: number[] } {
  const end = Math.max(10, max)
  const top = toLogAxis(end) * 1.05
  return { top, ticks: logTicks(end).map(toLogAxis).filter((t) => t <= top) }
}

/** Tick label: 0, 1, 10, 100, 1k, 10k, 100k, 1M. */
export function formatLogTick(value: number): string {
  if (value >= 1_000_000) return `${value / 1_000_000}M`
  if (value >= 1_000) return `${value / 1_000}k`
  return String(value)
}

/**
 * Renderability of the scatter:
 *   'ok'        — both axes have data; plot the chart.
 *   'no-bots'   — pages exist but zero AI crawler visits in the range (Profound
 *                 tracks the site, no AI bots came). Plotting would pin every point at
 *                 x=0, so the caller should show an explanatory empty state.
 *   'no-humans' — bot crawls exist but no GA4 human sessions for those pages.
 *   'empty'     — no page-level data on either axis.
 */
export type BotVsHumanState = 'ok' | 'no-bots' | 'no-humans' | 'empty'

/** Judged on every page, not just the drawn sample. */
export function botVsHumanState(result: BotVsHumanScatterResult): BotVsHumanState {
  if (result.totalPages === 0 || (!result.anyBots && !result.anyHumans)) return 'empty'
  if (!result.anyBots) return 'no-bots'
  if (!result.anyHumans) return 'no-humans'
  return 'ok'
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0
  const sorted = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function classifyQuadrant(bots: number, humans: number, medianBot: number, medianHuman: number): BotVsHumanQuadrant {
  const high_b = bots > medianBot
  const high_h = humans > medianHuman
  if (high_b && high_h) return 'high-bot-high-human'
  if (high_b && !high_h) return 'high-bot-low-human'
  if (!high_b && high_h) return 'low-bot-high-human'
  return 'low-bot-low-human'
}

const busiestFirst = (a: BotVsHumanScatterPoint, b: BotVsHumanScatterPoint) =>
  b.bots + b.humans - (a.bots + a.humans) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)

/** `max` points, each quadrant's share in proportion to its size (largest remainder), busiest first within it. */
function sampleByQuadrant(points: BotVsHumanScatterPoint[], max: number): BotVsHumanScatterPoint[] {
  const groups = new Map<BotVsHumanQuadrant, BotVsHumanScatterPoint[]>()
  for (const p of points) groups.set(p.quadrant, [...(groups.get(p.quadrant) ?? []), p])
  const shares = [...groups].map(([q, ps]) => {
    const exact = (ps.length / points.length) * max
    return { q, ps, take: Math.floor(exact), rest: exact - Math.floor(exact) }
  })
  let left = max - shares.reduce((n, s) => n + s.take, 0)
  for (const s of [...shares].sort((a, b) => b.rest - a.rest || (a.q < b.q ? -1 : 1))) {
    if (left === 0) break
    s.take++
    left--
  }
  return shares.flatMap((s) => [...s.ps].sort(busiestFirst).slice(0, s.take))
}

export function computeBotVsHumanScatter(input: BotVsHumanScatterInput): BotVsHumanScatterResult {
  const allPaths = new Set<string>([...input.pathBots.keys(), ...input.pathHumans.keys()])
  const raw: { path: string; bots: number; humans: number }[] = []
  for (const path of allPaths) {
    const bots = input.pathBots.get(path) ?? 0
    const humans = input.pathHumans.get(path) ?? 0
    if (bots === 0 && humans === 0) continue
    raw.push({ path, bots, humans })
  }
  if (raw.length === 0) {
    return { points: [], medianBot: 0, medianHuman: 0, totalPages: 0, anyBots: false, anyHumans: false }
  }
  const medianBot = median(raw.map((r) => r.bots))
  const medianHuman = median(raw.map((r) => r.humans))
  const all: BotVsHumanScatterPoint[] = raw.map((r) => ({
    ...r,
    quadrant: classifyQuadrant(r.bots, r.humans, medianBot, medianHuman),
  }))
  const points = input.maxPoints != null && all.length > input.maxPoints ? sampleByQuadrant(all, input.maxPoints) : all
  return {
    points,
    medianBot,
    medianHuman,
    totalPages: all.length,
    anyBots: raw.some((r) => r.bots > 0),
    anyHumans: raw.some((r) => r.humans > 0),
  }
}
