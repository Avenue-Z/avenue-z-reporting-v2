// The trend graphs' design kit part versions (plan docs/superpowers/plans/2026-11-23-os-design-phase1.md, Tasks 3 and 4):
// follower-graph@3 (from @2), engagement-trend@3 (from @2) and engagement-trend@4 (from @1, Overview's template part).
//
// Each one is the old version's own `render` with one thing changed: the section inside its Suspense is wrapped so the
// graph it returns is drawn in a kit card, the line shaded and frameless (asKitChart). The section itself runs as it is,
// so the requests, the annotations, the chart notes, the hides and the fallback cards are the old code, not a copy of it.
// The channel toggles, the callout cards and the note editors are ChannelTrendChart's own and work as before. All
// unpublished: pinned per client, never promoted into the shared template or frozen into a snapshot.
import { Fragment, isValidElement, type ComponentProps, type ReactNode } from 'react'
import { isClientVisible, type ChartAnnotation } from '@/lib/organic-social/annotations'
import { isEmptyTrend } from '@/lib/organic-social/trend-series'
import type { TrendSeries } from '@/lib/organic-social/types'
import kit from '../design/kit.module.css'
import { ChartItem } from '../design/chart-box'
import { FollowerGraph, GraphStack } from '../follower-graph'
import { EngagementTrend } from '../trends'
import type { OrganicSocialCtx } from '../ctx'
import { FollowerSectionV2, followerGraphV2 } from './follower-graph'
import { engagementTrendV1, engagementTrendV2 } from './engagement-trend'
import { kitOf } from './kit-swap'
import { redrawnSectionsWithBoxes } from './kit-boxes'
import type { ChartBox, ChartBoxes } from './chart-box'
import { EXTRA_DAILY_GRAPHS } from '@/lib/organic-social/youtube/graphs'

/** A graph a trend section returned, in a kit card with the kit's line, and its analysis box under the card when it has
 *  one (#539, spec 2026-11-30 section 4.4). A fallback card, or nothing (the follower graph on Overview), passes through
 *  as it is, with no box. Without a box the markup is exactly the kit card. */
export function asKitChart(node: ReactNode, boxes: ChartBoxes = {}): ReactNode {
  if (!isValidElement(node)) return node
  if (node.type === FollowerGraph) {
    const props = node.props as ComponentProps<typeof FollowerGraph>
    return withBox(<div className={`${kit.root} ${kit.tight} ${kit.card}`}><FollowerGraph {...props} shaded frameless /></div>, boxes.followers, props)
  }
  if (node.type === GraphStack) {
    // YouTube's follower part (spec 2026-12-14-youtube-tab-design.md 4.3): each graph in its own kit card with its own box;
    // a failed graph's fallback card passes through as it is, with no box.
    const { graphs, charts } = node.props as ComponentProps<typeof GraphStack>
    return (
      <div className="flex flex-col gap-10">
        {graphs.map((g, i) => {
          if (!isValidElement(g) || g.type !== FollowerGraph) return <Fragment key={i}>{g}</Fragment>
          const props = g.props as ComponentProps<typeof FollowerGraph>
          return <Fragment key={i}>{withBox(<div className={`${kit.root} ${kit.tight} ${kit.card}`}><FollowerGraph {...props} shaded frameless /></div>, boxes[charts[i]], props)}</Fragment>
        })}
      </div>
    )
  }
  if (node.type === EngagementTrend) {
    const props = node.props as ComponentProps<typeof EngagementTrend>
    return withBox(<div className={`${kit.root} ${kit.tight} ${kit.card}`}><EngagementTrend {...props} shaded frameless /></div>, boxes.engagements, props)
  }
  return node
}

/** The card alone, or the card and its box. Decision D2: the PDF form pages the chart, then each annotation it prints
 *  (trends.tsx ExportChannelTrendChart), so the two are one block only when it prints no annotation list (the same test
 *  it uses: no annotation a client sees, or an empty series); otherwise the box prints after the list as its own block. */
function withBox(card: ReactNode, box: ChartBox | undefined, graph: { series: TrendSeries; annotations?: ChartAnnotation[] }): ReactNode {
  if (!box) return card
  const printsList = !isEmptyTrend(graph.series) && (graph.annotations ?? []).some(isClientVisible)
  return <ChartItem card={card} box={box} block={!printsList} />
}

/** The kit form of a section: the same section and its own trend box (the follower section the followers box, every other
 *  trend section the engagements box), awaited together; its graph drawn by asKitChart, made once per section
 *  (kit-boxes.tsx). Works on the section the old render holds, so engagement-trend@1's unexported section needs no change
 *  to its file. A trend section takes the ctx itself as its props. */
export const { kitSectionFor, kitFor } = redrawnSectionsWithBoxes(
  (section) => (section === (FollowerSectionV2 as unknown) ? ['followers'] : ['engagements']), (p: OrganicSocialCtx) => p, asKitChart,
  // The follower section's extra graphs on a channel that has them (YouTube); none anywhere else, so every other read is as before.
  (ctx, section) => (section === (FollowerSectionV2 as unknown) && ctx.channel ? (EXTRA_DAILY_GRAPHS[ctx.channel] ?? []).map((g) => g.chart) : []),
)

/** The Follower Growth Graph (followers gained per day, annotated) in a kit card. */
export const followerGraphV3 = kitOf(followerGraphV2, 3, kitFor)
/** The Engagement Graph (daily engagements, annotated on a platform tab) in a kit card. */
export const engagementTrendV3 = kitOf(engagementTrendV2, 3, kitFor)
/** Overview's Engagement Over Time (the template's part) in a kit card. */
export const engagementTrendV4 = kitOf(engagementTrendV1, 4, kitFor)
