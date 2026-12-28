// The client's most cited posts: up to four bars (citations over the first post's), then a card each (spec
// 2026-12-28-aeo-tab-concept-rebuild.md, O1 to O15). Server-safe. The whole card is taller than what may be left of a PDF page, so its head
// with the bars is one block and each post card another.
import { HoverHint } from '@/components/charts/hover-hint'
import type { Lists } from '@/lib/organic-social/aeo-informed/lists'
import { NoData } from '../no-data'
import { countText, emptyOwned, OWNED_NOTE, ownedLine, ownedTitle, ownedTooltip, rateText } from './copy'
import { PostCards } from './aeo-post-card'
import kit from '../design/kit.module.css'
import f from '../design/frames.module.css'
import a from './aeo.module.css'

const TOP = 4

export function OwnedPosts({ lists, brand }: { lists: Lists; brand: string }) {
  const top = lists.own.slice(0, TOP)
  return (
    <div className={kit.card}>
      <div data-export-block="">
        <div className={kit.cardHead}>
          <h3 className={f.titleTip}>{ownedTitle(brand)}<HoverHint text={ownedTooltip(brand)} /></h3>
          {top.length > 0 && <span className={kit.meta}>{ownedLine(top.length)}</span>}
        </div>
        {top.length === 0 ? <NoData message={emptyOwned(brand)} /> : (
          <div className={`${kit.cardBody} ${a.bars}`}>
            {top.map((p) => (
              <div key={p.url}>
                <div className={a.barHead}><span title={p.title}>{p.title}</span><b>{p.citations.toLocaleString('en-US')}</b></div>
                {/* Only cited posts are listed, so the first always has at least one citation. */}
                <div className={a.track} aria-hidden="true"><div className={a.fill} data-bar="" style={{ width: `${(100 * p.citations) / top[0].citations}%` }} /></div>
                <div className={a.sub}><span>{countText(p.retrievals, 'retrieval')}</span><span>{rateText(p.citationRate)}</span></div>
              </div>
            ))}
          </div>
        )}
      </div>
      {top.length > 0 && (
        <>
          <div className={a.above} data-export-keep-with-next=""><p className={kit.note}>{OWNED_NOTE}</p></div>
          <PostCards posts={top} />
        </>
      )}
    </div>
  )
}
