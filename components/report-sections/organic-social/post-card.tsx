'use client'

import { useState, type ReactNode } from 'react'
import { num } from '@/lib/supermetrics/format'
import { pctCompact } from '@/lib/organic-social/format'
import { DesignationToggle } from './designation-toggle'
import { safeHref } from './annotation-callouts'
import { useExportMode } from '@/components/export/export-mode'
import { printImageUrl } from '@/lib/export/print-image'
import type { TopContentPost } from '@/lib/organic-social/content-types'
import pk from './posts-kit.module.css'

export interface CardMetric { key: string; label: string; value: string; emphasised?: boolean }

export function cardMetrics(post: TopContentPost, sortKey: string): CardMetric[] {
  const m = post.metrics
  return [
    // effectiveness + engagementRate are both fractions (×100 for %).
    { key: 'effectiveness', label: 'Effectiveness', value: m.effectiveness != null ? pctCompact(m.effectiveness * 100) : '—' },
    { key: 'engagementRate', label: 'Engagement Rate', value: m.engagementRate != null ? pctCompact(m.engagementRate * 100) : '—' },
    { key: 'engagements', label: 'Engagements', value: num(m.engagements) },
    { key: 'impressions', label: 'Views / Impr.', value: num(m.impressions) },
  ].map((x) => ({ ...x, emphasised: x.key === sortKey }))
}

/** Creative area with an onError placeholder — a purged/deleted asset shows a placeholder,
 *  the card is never hidden (snapshot §5). No video autoplay (play only on press). */
export function Media({ post }: { post: TopContentPost }) {
  const [broken, setBroken] = useState(false)
  const c = post.creative
  if (broken || !c) {
    return (
      <div className="flex aspect-square items-center justify-center bg-white/[0.04] text-center text-[11px] text-text-muted">
        creative no longer available
      </div>
    )
  }
  if (c.kind === 'video') {
    return (
      <video className="aspect-square w-full object-cover" controls preload="metadata" poster={c.poster ?? undefined} onError={() => setBroken(true)}>
        <source src={c.src} type="video/mp4" onError={() => setBroken(true)} />
      </video>
    )
  }
  return (
    <img
      className="aspect-square w-full object-cover"
      src={c.thumb}
      // Lazy: the Influencer tab draws every post of the period with no pager, so an eager image per card fired every
      // request on tab open, most of them below the fold.
      loading="lazy"
      alt={post.caption.slice(0, 80)}
      // onError catches failures AFTER hydration; the ref catches an <img> that already errored
      // BEFORE React hydrated (SSR sends the tag, the browser can fail the load before the
      // handler attaches — a complete image with zero natural width is a failed load).
      ref={(el) => { if (el && el.complete && el.naturalWidth === 0) setBroken(true) }}
      onError={() => setBroken(true)}
    />
  )
}

/** The creative as the PDF export prints it: a video's poster frame (a player cannot print), else a
 *  placeholder; an image as it is. 4:3, or 16:9 when `wide` (CardExtras.wideInExport). */
export function ExportMedia({ post, wide }: { post: TopContentPost; wide?: boolean }) {
  const [broken, setBroken] = useState(false)
  const c = post.creative
  const src = c?.kind === 'video' ? c.poster : c?.thumb
  const aspect = wide ? 'aspect-video' : 'aspect-[4/3]'
  if (broken || !src) {
    return (
      <div className={`flex ${aspect} items-center justify-center bg-white/[0.04] text-center text-[11px] text-text-muted`}>
        {c?.kind === 'video' ? 'video' : 'creative no longer available'}
      </div>
    )
  }
  // A print-sized JPEG: Chromium stores WebP losslessly, and full-size post images made a 31 MB PDF.
  // onError catches a load that fails after hydration; the ref catches one that failed before it, which in the
  // export is the usual case (images load while the HTML streams), as the live card's Media does.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className={`${aspect} w-full object-cover`} src={wide ? printImageUrl(src, 640) : printImageUrl(src, 360, 270)} alt={post.caption.slice(0, 80)}
      ref={(el) => { if (el && el.complete && el.naturalWidth === 0) setBroken(true) }}
      onError={() => setBroken(true)} />
  )
}

/** What a channel with its own card (YouTube, spec 2026-12-14-youtube-tab-design.md 4.5) adds to the shared card. Every
 *  key optional; all absent, the card is exactly as before. */
export interface CardExtras {
  /** Replaces the four shared metrics. */
  metrics?: CardMetric[]
  /** Drawn over the media's bottom left corner. */
  badges?: ReactNode
  /** The account above the date. */
  byline?: { name: string | null; avatar: string | null }
  /** Replaces the plain publish date. */
  dateLabel?: string
  /** A closed "More stats" list under the metrics, printed open in the PDF export. */
  more?: { id: string; label: string; value: string }[]
  /** The PDF export prints the media 16:9, not 4:3, so a card with its More stats open fits one page. */
  wideInExport?: boolean
}

function Byline({ byline }: { byline: NonNullable<CardExtras['byline']> }) {
  return (
    <div className="flex items-center gap-2">
      {byline.avatar && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={byline.avatar} alt="" className="h-5 w-5 shrink-0 rounded-full object-cover" />
      )}
      {byline.name && <span className="truncate text-[11px] font-bold text-white/90">{byline.name}</span>}
    </div>
  )
}

function MoreStats({ rows, open }: { rows: NonNullable<CardExtras['more']>; open: boolean }) {
  return (
    <details open={open} className="text-[11px]">
      <summary className="cursor-pointer font-bold text-text-muted hover:text-white">More stats</summary>
      {/* Printed open, the rows sit close: spaced, a row of cards is taller than a page (youtube-videos.test.tsx). */}
      <dl className={open ? 'mt-1' : 'mt-1 space-y-0.5'}>
        {rows.map((r) => (
          <div key={r.id} data-more={r.id} className="flex justify-between gap-2 text-text-muted">
            <dt>{r.label}</dt><dd className="tabular-nums">{r.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}

/** The card's metric list: the channel's own when given (each row carrying its key), else the shared four. */
function MetricList({ post, sortKey, metrics }: { post: TopContentPost; sortKey: string; metrics?: CardMetric[] }) {
  return (
    <ul className="space-y-0.5">
      {(metrics ?? cardMetrics(post, sortKey)).map((m) => (
        <li key={m.key} {...(metrics ? { 'data-metric': m.key } : {})} className={`flex justify-between text-[11px] ${m.emphasised ? 'font-bold text-white' : 'text-text-muted'}`}>
          <span>{m.label}</span><span>{m.value}</span>
        </li>
      ))}
    </ul>
  )
}

/** A card as the PDF export prints it: the whole card is one link to the post (http(s) only), "View post"
 *  reads as a link on paper, the card fills its grid cell, and staff controls are gone. */
function ExportPostCard({ post, sortKey, look, extras = {} }: { post: TopContentPost; sortKey: string; look?: 'kit'; extras?: CardExtras }) {
  const href = safeHref(post.url)
  const body = (
    <>
      <div className="relative">
        <ExportMedia post={post} {...(extras.wideInExport ? { wide: true } : {})} />
        {post.mediaType === 'CAROUSEL' && (
          <span className="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-white">◫ carousel</span>
        )}
        {extras.badges && <div className="absolute bottom-2 left-2 flex gap-1">{extras.badges}</div>}
      </div>
      <div className="space-y-2 p-3">
        {extras.byline && <Byline byline={extras.byline} />}
        <div className="text-[11px] text-text-muted">{extras.dateLabel ?? post.publishedAt}</div>
        {/* An unbroken web address in a YouTube caption wraps, instead of being cut at the card's edge. */}
        <p className={`line-clamp-3 text-xs text-white/90${extras.wideInExport ? ' break-words' : ''}`}>{post.caption}</p>
        <MetricList post={post} sortKey={sortKey} {...(extras.metrics ? { metrics: extras.metrics } : {})} />
        {extras.more && <MoreStats rows={extras.more} open />}
        {href && <span className="block text-[11px] text-brand-cyan underline">View post ↗</span>}
      </div>
    </>
  )
  const cls = look === 'kit' ? `block ${pk.frame}` : 'block overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.02]'
  return href
    ? <a href={href} target="_blank" rel="noopener noreferrer" data-export-link="" className={cls}>{body}</a>
    : <div className={cls}>{body}</div>
}

/** `look="kit"` draws the card in the design kit's frame (posts-kit.module.css) inside a kit part version's block; the
 *  content, the numbers and the staff toggle are the same. Absent: the card is exactly as before. */
export function PostCard({ post, clientSlug, canEdit, sortKey = 'engagements', look, metrics, badges, byline, dateLabel, more, wideInExport }: {
  post: TopContentPost; clientSlug: string; canEdit: boolean; sortKey?: string; look?: 'kit'
} & CardExtras) {
  const extras: CardExtras = { metrics, badges, byline, dateLabel, more, wideInExport }
  if (useExportMode()) return <ExportPostCard post={post} sortKey={sortKey} extras={extras} {...(look ? { look } : {})} />
  return (
    <div className={look === 'kit' ? `w-56 shrink-0 print:w-[calc(25%-9px)] ${pk.frame}` : 'w-56 shrink-0 overflow-hidden rounded-xl print:w-[calc(25%-9px)] border border-white/[0.08] bg-white/[0.02]'}>
      <div className="relative">
        <Media post={post} />
        {post.mediaType === 'CAROUSEL' && (
          <span className="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-white">◫ carousel</span>
        )}
        {badges && <div className="absolute bottom-2 left-2 flex gap-1">{badges}</div>}
      </div>
      <div className="space-y-2 p-3">
        {byline && <Byline byline={byline} />}
        <div className="text-[11px] text-text-muted">{dateLabel ?? post.publishedAt}</div>
        <p className="line-clamp-3 text-xs text-white/90">{post.caption}</p>
        <MetricList post={post} sortKey={sortKey} {...(metrics ? { metrics } : {})} />
        {more && <MoreStats rows={more} open={false} />}
        {post.url && (
          <a href={post.url} target="_blank" rel="noopener noreferrer" className="block text-[11px] text-brand-cyan hover:underline">
            View post
          </a>
        )}
        {canEdit && <DesignationToggle clientSlug={clientSlug} postId={post.id} value={post.sourceType} {...(look ? { look } : {})} />}
      </div>
    </div>
  )
}
