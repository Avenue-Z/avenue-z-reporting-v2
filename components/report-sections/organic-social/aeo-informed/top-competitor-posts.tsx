// The competitors' most cited posts, up to five (spec 2026-12-28-aeo-tab-concept-rebuild.md, T1 to T9 and R4). The competitor list also holds
// posts used but never cited; those are not "top cited", so a month can have fewer than five, or none. Server-safe.
import { HoverHint } from '@/components/charts/hover-hint'
import type { Lists } from '@/lib/organic-social/aeo-informed/lists'
import { NoData } from '../no-data'
import { EMPTY_COMPETITOR, TOP_COMPETITOR } from './copy'
import { PostCards } from './aeo-post-card'
import kit from '../design/kit.module.css'
import f from '../design/frames.module.css'
import a from './aeo.module.css'

const TOP = 5

export function TopCompetitorPosts({ lists }: { lists: Lists }) {
  const top = lists.competitor.filter((p) => p.citations > 0).slice(0, TOP)
  return (
    <div className={kit.card}>
      <div className="mb-4" data-export-keep-with-next="">
        <h3 className={f.titleTip}>{TOP_COMPETITOR.title}<HoverHint text={TOP_COMPETITOR.tooltip} /></h3>
        {top.length > 0 && <p className={a.line}>{TOP_COMPETITOR.line}</p>}
      </div>
      {top.length === 0 ? <NoData message={EMPTY_COMPETITOR} /> : <PostCards posts={top} five />}
    </div>
  )
}
