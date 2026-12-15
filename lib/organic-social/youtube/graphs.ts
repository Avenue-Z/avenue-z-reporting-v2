// lib/organic-social/youtube/graphs.ts
// YouTube's two extra daily graphs and every YouTube graph title (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md
// 4.3 and 4.4), all read from the contract. The follower graph part draws a channel's extra graphs after its own, so the
// outline's order (net new, avg view duration, video views, engagements) needs no layout change.
import { assertYoutubeAnswer, assertYoutubeOutput, youtubeGuarded } from './gate'
import { cache } from 'react'
import { buildTrendSeries } from '../trend-series'
import { dashClientFor, isoRange } from '../base'
import { CHANNEL_LABEL, resolveTargets, type DashChannel } from '../metrics'
import { getGraphData } from '../graph-guard'
import type { AnnotationChart } from '../annotations'
import type { GraphMetric, ReportsDataParams } from '@/lib/dash-social/types'
import type { TrendSeries } from '../types'
import { graphs } from './contract'

export type ExtraDailyGraph = { chart: AnnotationChart; metric: string; title: string; format: 'number' | 'duration' }

/** The graphs a channel draws in its follower part after its own (YouTube: avg view duration, video views). Every other
 *  channel has none, so its follower part is unchanged. */
export const EXTRA_DAILY_GRAPHS: Partial<Record<DashChannel, ExtraDailyGraph[]>> = {
  YOUTUBE: graphs()
    .filter((g) => g.key !== 'followers' && g.key !== 'engagements')
    .map((g) => ({ chart: g.key as AnnotationChart, metric: g.source.metric!, title: g.label, format: g.format as 'number' | 'duration' })),
}

/** A graph's title on a channel whose outline names its graphs (YouTube: the channel, then the outline's title), or null,
 *  which keeps the title every other channel has today. */
export function channelGraphTitle(channel: DashChannel, chart: AnnotationChart): string | null {
  if (channel !== 'YOUTUBE') return null
  const g = graphs().find((x) => x.key === chart)
  return g ? `${CHANNEL_LABEL[channel]} ${g.label}` : null
}

type GraphData = { metrics?: Record<string, GraphMetric> }

/** One DAILY GRAPH request for one metric on one channel over the UTC month (the follower graph's window), unreported days
 *  left as gaps. A channel outside the allowlist, or a failed request, throws: the part shows its fallback card. */
export const getChannelDailyGraph = cache(async (slug: string, dateRange: string, channel: DashChannel, metric: string): Promise<TrendSeries> => {
  const part = EXTRA_DAILY_GRAPHS[channel]?.find((g) => g.metric === metric)?.chart ?? metric
  return youtubeGuarded({ slug, part }, async () => {
    const series = await dailyGraph(slug, dateRange, channel, metric, part)
    for (const p of series.points) assertYoutubeOutput('graphs', p, { slug, part })
    return series
  })
})

async function dailyGraph(slug: string, dateRange: string, channel: DashChannel, metric: string, part: string): Promise<TrendSeries> {
  const { client, brandId, channels } = await dashClientFor(slug)
  resolveTargets(channels, channel)
  const { start, end } = isoRange(dateRange)
  const request: ReportsDataParams = {
    brandId,
    channels: [channel],
    reportType: 'GRAPH',
    timeScale: 'DAILY',
    metrics: [metric],
    startDate: start,
    endDate: end,
  }
  const res = await getGraphData<GraphMetric>(client, request)
  assertYoutubeAnswer('graph', res, request, { slug, part })
  const daily = (res.data as GraphData).metrics?.[metric]?.ALL_CHANNELS
  return buildTrendSeries([{ label: CHANNEL_LABEL[channel], daily: daily ?? null }], { gapFill: 'skip' })
}
