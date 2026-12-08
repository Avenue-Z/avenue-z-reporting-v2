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

export type CrawlerChartState = 'ok' | 'not-connected' | 'not-tracked-yet' | 'error'

/**
 * How the page feeds the Profound result (null = the fetch failed) into the chart.
 * - `humanRange`: the GA4 range for the human axis. It starts where the crawler
 *   data starts, so both axes cover the same days. Null = no human query (the
 *   chart shows the crawler message instead).
 * - `from`: the day the crawler data starts, when that is after the range start
 *   (the chart notes it), else null.
 */
export function crawlerChartInputs(crawler: ProfoundCrawlerVisits | null, startDate: string, endDate: string): {
  state: CrawlerChartState
  from: string | null
  humanRange: string | null
  domain: string
} {
  if (crawler === null) return { state: 'error', from: null, humanRange: null, domain: '' }
  if (crawler.status === 'not-connected') return { state: 'not-connected', from: null, humanRange: null, domain: '' }
  if (crawler.status === 'not-tracked-yet') return { state: 'not-tracked-yet', from: crawler.trackedFrom, humanRange: null, domain: '' }
  return {
    state: 'ok',
    from: crawler.from > startDate ? crawler.from : null,
    humanRange: `${crawler.from},${endDate}`,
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
  points: BotVsHumanScatterPoint[]
  medianBot: number
  medianHuman: number
}

export interface BotVsHumanScatterInput {
  pathBots: Map<string, number>
  pathHumans: Map<string, number>
  /** Draw at most this many points (the busiest by bots + humans); medians use every page. */
  maxPoints?: number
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

export function botVsHumanState(result: BotVsHumanScatterResult): BotVsHumanState {
  if (result.points.length === 0) return 'empty'
  const hasBots = result.points.some((p) => p.bots > 0)
  const hasHumans = result.points.some((p) => p.humans > 0)
  if (!hasBots && !hasHumans) return 'empty'
  if (!hasBots) return 'no-bots'
  if (!hasHumans) return 'no-humans'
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
    return { points: [], medianBot: 0, medianHuman: 0 }
  }
  const medianBot = median(raw.map((r) => r.bots))
  const medianHuman = median(raw.map((r) => r.humans))
  const drawn = input.maxPoints != null && raw.length > input.maxPoints
    ? [...raw].sort((a, b) => b.bots + b.humans - (a.bots + a.humans) || a.path.localeCompare(b.path)).slice(0, input.maxPoints)
    : raw
  const points: BotVsHumanScatterPoint[] = drawn.map((r) => ({
    ...r,
    quadrant: classifyQuadrant(r.bots, r.humans, medianBot, medianHuman),
  }))
  return { points, medianBot, medianHuman }
}
