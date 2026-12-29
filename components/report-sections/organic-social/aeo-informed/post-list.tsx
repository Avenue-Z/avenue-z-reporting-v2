// A closed list of up to 20 post cards: the client's cited posts, and the competitors' (spec 2026-12-28-aeo-tab-concept-rebuild.md, P1 to
// P10 and E1 to E9). A plain <details>, so it opens by keyboard and with no script. `open`: the PDF, which can't be clicked.
import type { PostRow } from '@/lib/organic-social/aeo-informed/lists'
import { LIST_MAX } from './copy'
import { PostCards } from './aeo-post-card'
import kit from '../design/kit.module.css'
import a from './aeo.module.css'

export function PostList({ title, line, posts, open }: { title: string; line: string; posts: PostRow[]; open: boolean }) {
  if (posts.length === 0) return null
  return (
    <details className={`${kit.card} ${a.details}`} open={open}>
      <summary data-export-keep-with-next="">{title}<span>{LIST_MAX}</span></summary>
      <div className={a.inside}>
        <div className={a.above} data-export-keep-with-next=""><p className={a.line}>{line}</p></div>
        <PostCards posts={posts} />
      </div>
    </details>
  )
}
