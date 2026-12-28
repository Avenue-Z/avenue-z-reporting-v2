// One post, as a card: an illustrative cover (the platform's color and an icon for the kind of post; Peec has no post images), its title as
// a link, whose it is, and its numbers (spec 2026-12-28-aeo-tab-concept-rebuild.md, O11 to O15, P5 to P10, T3 to T9). Server-safe. Titles
// and links come from outside: a title is drawn as text only, and a link is one only when it is http or https (httpHref).
import type { CSSProperties } from 'react'
import { CirclePlay, FileText, Globe, MessageSquareText, MessagesSquare, type LucideIcon } from 'lucide-react'
import type { PostRow } from '@/lib/organic-social/aeo-informed/lists'
import { httpHref, platformLabel } from '@/lib/organic-social/aeo-informed/post-link'
import { countText, rateText, VIEW } from './copy'
import { platformColor } from './platform-color'
import a from './aeo.module.css'

/** By the last word of the format (post-link.ts); any other is a page. */
const ICON: Record<string, LucideIcon> = {
  article: FileText, post: MessageSquareText, video: CirclePlay, reel: CirclePlay, short: CirclePlay, thread: MessagesSquare, question: MessagesSquare,
}

/** "Acme · YouTube", or the platform alone when Peec names no channel. */
export const ownerLine = (p: Pick<PostRow, 'owner' | 'platform'>) => [p.owner, platformLabel(p.platform)].filter(Boolean).join(' \u00b7 ')

export function PostTitle({ post, clamp }: { post: Pick<PostRow, 'url' | 'title'>; clamp?: boolean }) {
  const href = httpHref(post.url)
  return (
    <span className={clamp ? `${a.title} ${a.clamp}` : a.title} title={post.title}>
      {href ? <a href={href} target="_blank" rel="noopener noreferrer">{post.title}</a> : post.title}
    </span>
  )
}

/** The cyan link the other tabs' cards end with. The title beside it is the same link, so this one is for the eye and the mouse only: a
 *  keyboard or a screen reader meets each post once. */
export function ViewLink({ url, text }: { url: string; text: string }) {
  const href = httpHref(url)
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" aria-hidden="true" tabIndex={-1} className={a.view}>{text}</a> : null
}

export function PostNumbers({ post }: { post: Pick<PostRow, 'citations' | 'retrievals' | 'citationRate'> }) {
  return (
    <>
      <span className={a.cites}>{countText(post.citations, 'citation')}</span>
      <span className={a.sub}><span>{countText(post.retrievals, 'retrieval')}</span><span>{rateText(post.citationRate)}</span></span>
    </>
  )
}

export function AeoPostCard({ post }: { post: PostRow }) {
  const Icon = ICON[post.format.split(' ').at(-1)!.toLowerCase()] ?? Globe
  return (
    <div className={a.card} data-aeo-card="" data-export-block="">
      <div className={a.cover} data-cover="" style={{ '--platform': platformColor(post.platform) } as CSSProperties}>
        <span>{post.format}</span>
        <Icon size={24} strokeWidth={1.5} aria-hidden="true" />
      </div>
      <div className={a.body}>
        <span className={a.owner}>{ownerLine(post)}</span>
        <PostTitle post={post} clamp />
        <PostNumbers post={post} />
        <ViewLink url={post.url} text={VIEW.post} />
      </div>
    </div>
  )
}

/** Cards in the order given: four across on a desktop (five for the top five), two on a tablet, one on a phone. */
export function PostCards({ posts, five }: { posts: PostRow[]; five?: boolean }) {
  return <div className={five ? `${a.cards} ${a.five}` : a.cards}>{posts.map((p) => <AeoPostCard key={p.url} post={p} />)}</div>
}
