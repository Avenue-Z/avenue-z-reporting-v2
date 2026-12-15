'use client'
// The YouTube tab's video lists (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.5, elements V1, V2, C1 to
// C11, M1 to M17): Top Performing Posts and Lowest Performing Posts from the one YouTube answer, each card the shared post
// card with YouTube's own metrics, badges, account, New York time and More stats. No organic or influencer toggle: every
// video is the client's own.
import { Film, Smartphone } from 'lucide-react'
import { num } from '@/lib/supermetrics/format'
import { pctTwo } from '@/lib/organic-social/format'
import { formatDuration } from '@/lib/organic-social/duration'
import { cardFields, elementById, moreStats, type OutlineElement } from '@/lib/organic-social/youtube/contract'
import { toTopContentPost, youtubeLists, type YoutubeVideo } from '@/lib/organic-social/youtube/video-shape'
import { useExportMode } from '@/components/export/export-mode'
import { PostCard, type CardMetric } from './post-card'
import { NoData } from './no-data'

const BLANK = '—'

/** Publish time in New York to the minute, `Nov 3, 2026 9:05 AM`. Built from parts with plain spaces, so the server and the
 *  browser print the same text (some engines put a narrow space before AM). An unreadable time prints nothing. */
export function publishedLabel(iso: string): string {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return ''
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(d).map((p) => [p.type, p.value]))
  return `${parts.month} ${parts.day}, ${parts.year} ${parts.hour}:${parts.minute} ${parts.dayPeriod}`
}

/** A video's length as a player prints it: `12:34`, `0:31`, `1:02:05`. Null when Dash sent none. */
export function lengthLabel(seconds: number | null): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return null
  const t = Math.round(seconds)
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** One value in its element's format: a percent from the fraction Dash sends, a duration from seconds, else a count. */
function valueText(e: OutlineElement, v: number | null): string {
  if (v == null) return BLANK
  if (e.format === 'percent') return pctTwo(v * 100)
  if (e.format === 'duration') return formatDuration(v)
  return num(v)
}

const labelOf = (id: string) => cardFields().find((e) => e.id === id)!.label
const element = (id: string) => cardFields().find((e) => e.id === id)!

/** The card's three metrics, in the outline's order (C8, C9, C10). */
function metricsOf(v: YoutubeVideo): CardMetric[] {
  return [
    { key: 'avgViewDuration', label: labelOf('C8'), value: valueText(element('C8'), v.avgViewDuration) },
    { key: 'engagements', label: labelOf('C9'), value: valueText(element('C9'), v.engagements) },
    { key: 'views', label: labelOf('C10'), value: valueText(element('C10'), v.views) },
  ]
}

/** Inline, because the kit sizes every svg under it to its box (design/kit.module.css `.root svg`), which outranks h-3 w-3. */
const ICON = { width: 12, height: 12, flexShrink: 0 }

function Badges({ v }: { v: YoutubeVideo }) {
  const length = lengthLabel(v.length)
  const chip = 'flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white'
  return (
    <span className={chip}>
      {v.isShort
        ? <Smartphone aria-label="Short" role="img" style={ICON} />
        : <Film aria-label="Video" role="img" style={ICON} />}
      {length && <span className="tabular-nums">{length}</span>}
    </span>
  )
}

function VideoCard({ v, look }: { v: YoutubeVideo; look?: 'kit' }) {
  return (
    <div data-post-id={v.id} className="contents">
      <PostCard
        post={toTopContentPost(v)}
        clientSlug=""
        canEdit={false}
        {...(look ? { look } : {})}
        metrics={metricsOf(v)}
        badges={<Badges v={v} />}
        byline={v.account}
        dateLabel={publishedLabel(v.publishedAt)}
        wideInExport
        more={moreStats().map((e) => ({ id: e.id, label: e.label, value: valueText(e, v.more[e.id] ?? null) }))}
      />
    </div>
  )
}

const ROW = 3
const chunk = <T,>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n))
const headingCls = 'text-sm font-extrabold uppercase tracking-widest text-text-muted'

function VideoList({ title, videos, look }: { title: string; videos: YoutubeVideo[]; look?: 'kit' }) {
  const exportMode = useExportMode()
  const heading = <h2 className={headingCls}>{title}</h2>
  if (videos.length === 0) return <div data-yt-list="" data-export-block="" className="space-y-3">{heading}<NoData /></div>
  if (exportMode) {
    // The PDF: rows of three cards (More stats print open, so a card is tall), each row unbreakable, the title in the first.
    return (
      <div data-yt-list="" className="space-y-3">
        {chunk(videos, ROW).map((row, i) => (
          <div key={i} data-export-block="" className="space-y-3">
            {i === 0 && heading}
            <div className="grid grid-cols-3 gap-3">{row.map((v) => <VideoCard key={v.id} v={v} {...(look ? { look } : {})} />)}</div>
          </div>
        ))}
      </div>
    )
  }
  return (
    <div data-yt-list="" className="space-y-3">
      {heading}
      <div className="flex flex-wrap items-start gap-3">{videos.map((v) => <VideoCard key={v.id} v={v} {...(look ? { look } : {})} />)}</div>
    </div>
  )
}

/** Both lists from one answer in Dash's DESC order. `look="kit"` draws the cards in the kit's frame (posts-kit.tsx sets it). */
export function YoutubeVideoLists({ videos, look }: { videos: YoutubeVideo[]; look?: 'kit' }) {
  const { top, lowest } = youtubeLists(videos)
  return (
    <div className="space-y-8">
      <VideoList title={elementById('V1').label} videos={top} {...(look ? { look } : {})} />
      <VideoList title={elementById('V2').label} videos={lowest} {...(look ? { look } : {})} />
    </div>
  )
}
