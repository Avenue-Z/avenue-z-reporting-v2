import { Suspense } from 'react'
import type { PartImpl } from '@/lib/report-sections/types'
import { getFollowerGraph } from '@/lib/organic-social/followers'
import { FollowerGraph, GraphStack } from '../follower-graph'
import { TrendSkeleton } from '../skeletons'
import type { OrganicSocialCtx } from '../ctx'
import { safe, Fallback } from './shared'
import { graphPosts } from '@/lib/organic-social/graph-posts'
import { isoRange } from '@/lib/organic-social/base'
import { CHANNEL_LABEL, type DashChannel } from '@/lib/organic-social/metrics'
import { pickPeaks, buildAnnotations, toChartAnnotations, ANNOTATION_LIMIT, type AnnotationChart } from '@/lib/organic-social/annotations'
import { EXTRA_DAILY_GRAPHS, channelGraphTitle, getChannelDailyGraph } from '@/lib/organic-social/youtube/graphs'
import type { TopContentPost } from '@/lib/organic-social/content-types'
import type { TrendSeries } from '@/lib/organic-social/types'
import { withHides } from './annotation-hides'
import { withNotes } from './chart-notes'
import { todayUtc } from '@/lib/organic-social/chart-notes/validate'

export async function FollowerSection({ clientSlug, dateRange, channel }: OrganicSocialCtx) {
  // Platform-only: never overlay every channel's follower count on one Overview chart.
  // validate.ts has no channel-scoping concept, so an admin extraParts override could
  // otherwise reach this part with channel=null (PR #174 review).
  if (!channel) return null
  const r = await safe(getFollowerGraph(clientSlug, dateRange, channel))
  return r.data ? <FollowerGraph series={r.data} /> : <Fallback kind={r.error!} />
}

export const followerGraphV1: PartImpl<OrganicSocialCtx> = {
  id: 'follower-graph',
  version: 1,
  published: true,
  defaultLabel: 'Followers',
  render: (ctx) => (
    <Suspense fallback={<TrendSkeleton />}>
      <FollowerSection {...ctx} />
    </Suspense>
  ),
}


/** v2 plots followers GAINED per day over the UTC month and annotates the top days, each
 *  with the post behind it, the way the team's Follower Growth slides do. Total followers
 *  is a near-flat line with nothing to annotate.
 *
 *  The posts come from `graphPosts`, the React-cached read both graphs of a tab share, so the
 *  two graphs cost one read between them and neither freezes a window itself. That is the only
 *  sharing claimed: Top Content calls `fetchTopContentFrozen` directly (top-content.tsx), a
 *  second call path in the same render, and the two cannot simply be merged because they pass
 *  different `writeSnapshot` behaviour on purpose (graph-posts.ts): only Top Content may freeze
 *  a window. Merging them would change when a window freezes, so it is not a comment fix.
 *  If that read fails the
 *  annotations still render, just without thumbnails: a missing picture is not a reason to
 *  lose the graph. Only the day, the value, the label and a thumbnail cross to the chart.
 *
 *  Registered alongside v1, never replacing it, and UNPUBLISHED: a client only sees this by
 *  pinning follower-graph@2 in its own report_section_config, and an unpublished version can
 *  never be promoted into the shared template or frozen into a composition. The
 *  section_templates rows and the code templates pin v1. */
export async function FollowerSectionV2(ctx: OrganicSocialCtx) {
  const { clientSlug, dateRange, channel, role, email } = ctx
  if (!channel) return null
  if (EXTRA_DAILY_GRAPHS[channel]) return YoutubeGraphStack({ ctx, channel })
  const [graph, posts] = await Promise.all([
    safe(getFollowerGraph(clientSlug, dateRange, channel, 'netNewFollowers', 'utc')),
    safe(graphPosts(clientSlug, dateRange, channel)),
  ])
  if (!graph.data) return <Fallback kind={graph.error!} />
  const { start, end } = isoRange(dateRange)
  const peaks = pickPeaks(graph.data, { limit: ANNOTATION_LIMIT.followers, from: start, to: end })
  const built = buildAnnotations(peaks, posts.data ?? null, 'followers')
  // Notes first, then hides over the merged list, so a hide still removes a day's note.
  const noted = await withNotes({
    clientSlug, channel, chart: 'followers', role, email: email ?? null, series: graph.data,
    from: start, to: end, today: todayUtc(), items: built, posts: posts.data ?? null,
  })
  const { items, controls } = await withHides({ clientSlug, channel, chart: 'followers', role, items: noted.items })
  // Jasmine's outline names this chart, word for word.
  return (
    <FollowerGraph
      series={graph.data}
      annotations={toChartAnnotations(items)}
      annotationControls={controls}
      noteControls={noted.controls}
      title={`${CHANNEL_LABEL[channel]} Follower Growth Graph`}
    />
  )
}

/** One annotated daily graph: peaks, notes, then hides over the merged list, on its own chart, exactly as the follower
 *  graph above does for its one chart. */
async function annotatedGraph({ ctx, channel, chart, series, posts, title, valueFormat }: {
  ctx: OrganicSocialCtx; channel: DashChannel; chart: AnnotationChart; series: TrendSeries; posts: TopContentPost[] | null
  title: string; valueFormat?: 'duration'
}) {
  const { clientSlug, dateRange, role, email } = ctx
  const { start, end } = isoRange(dateRange)
  const peaks = pickPeaks(series, { limit: ANNOTATION_LIMIT[chart], from: start, to: end })
  const built = buildAnnotations(peaks, posts, chart, channel)
  const noted = await withNotes({
    clientSlug, channel, chart, role, email: email ?? null, series,
    from: start, to: end, today: todayUtc(), items: built, posts,
  })
  const { items, controls } = await withHides({ clientSlug, channel, chart, role, items: noted.items })
  return (
    <FollowerGraph
      series={series}
      annotations={toChartAnnotations(items)}
      annotationControls={controls}
      noteControls={noted.controls}
      title={title}
      {...(valueFormat ? { valueFormat } : {})}
    />
  )
}

/** A channel with extra daily graphs (YouTube, spec 2026-12-14-youtube-tab-design.md 4.3): its net new graph, then each extra
 *  graph, every one annotated on its own chart under the outline's title. All requests run together; a failed one is its
 *  own fallback card and the rest still draw. */
async function YoutubeGraphStack({ ctx, channel }: { ctx: OrganicSocialCtx; channel: DashChannel }) {
  const extras = EXTRA_DAILY_GRAPHS[channel] ?? []
  const { clientSlug, dateRange } = ctx
  const [graph, posts, ...more] = await Promise.all([
    safe(getFollowerGraph(clientSlug, dateRange, channel, 'netNewFollowers', 'utc')),
    safe(graphPosts(clientSlug, dateRange, channel)),
    ...extras.map((g) => safe(getChannelDailyGraph(clientSlug, dateRange, channel, g.metric))),
  ])
  const p = (posts.data as TopContentPost[] | undefined) ?? null
  const graphs = await Promise.all([
    graph.data
      ? annotatedGraph({ ctx, channel, chart: 'followers', series: graph.data as TrendSeries, posts: p, title: channelGraphTitle(channel, 'followers') ?? `${CHANNEL_LABEL[channel]} Follower Growth Graph` })
      : <Fallback kind={graph.error!} />,
    ...extras.map((g, i) => {
      const r = more[i]
      return r.data
        ? annotatedGraph({ ctx, channel, chart: g.chart, series: r.data as TrendSeries, posts: p, title: `${CHANNEL_LABEL[channel]} ${g.title}`, ...(g.format === 'duration' ? { valueFormat: 'duration' as const } : {}) })
        : <Fallback kind={r.error!} />
    }),
  ])
  return <GraphStack graphs={graphs} charts={['followers', ...extras.map((g) => g.chart)]} />
}

export const followerGraphV2: PartImpl<OrganicSocialCtx> = {
  id: 'follower-graph',
  version: 2,
  published: false,
  defaultLabel: 'Follower Growth Graph',
  render: (ctx) => (
    <Suspense fallback={<TrendSkeleton />}>
      <FollowerSectionV2 {...ctx} />
    </Suspense>
  ),
}
