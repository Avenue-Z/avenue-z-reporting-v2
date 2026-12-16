import { ChannelTrendChart } from './trends'
import { lookOf, type ChartLook } from './chart-look'
import type { TrendSeries } from '@/lib/organic-social/types'
import { Fragment, type ReactNode } from 'react'
import type { AnnotationChart, AnnotationControls, ChartAnnotation, NoteControls } from '@/lib/organic-social/annotations'

/** Daily followers over time. On a platform subpage `series` has one channel.
 *  `annotations`, `noteControls` and `title` are optional: v1 of this part passes none of them and
 *  renders exactly as before, titled "Followers" over total followers. `shaded` and `frameless` are the design kit's
 *  look (follower-graph@3); absent, the chart is as before. */
export function FollowerGraph({
  series, annotations, annotationControls, noteControls, title = 'Followers', shaded, frameless, valueFormat,
}: { series: TrendSeries; annotations?: ChartAnnotation[]; annotationControls?: AnnotationControls; noteControls?: NoteControls; title?: string; valueFormat?: 'number' | 'duration' } & ChartLook) {
  return <ChannelTrendChart series={series} title={title} annotations={annotations} annotationControls={annotationControls} noteControls={noteControls} {...(valueFormat ? { valueFormat } : {})} {...lookOf({ shaded, frameless })} />
}

/** A channel's follower part drawing more than one daily graph (YouTube: net new, avg view duration, video views; spec
 *  2026-12-14-youtube-tab-design.md 4.3), one after another. `charts[i]` names `graphs[i]`'s chart, so the kit draws each
 *  in its own card with its own analysis box (trends-kit.tsx). A graph whose request failed is its fallback card. */
export function GraphStack({ graphs }: { graphs: ReactNode[]; charts: AnnotationChart[] }) {
  return <div className="flex flex-col gap-10">{graphs.map((g, i) => <Fragment key={i}>{g}</Fragment>)}</div>
}
