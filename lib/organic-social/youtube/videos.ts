// lib/organic-social/youtube/videos.ts
// The YouTube posts getter (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.5). One CONTENT request ranked by
// TOTAL_VIDEO_VIEWS, sort_order DESC, limit 500, through the same client, cache and lock as every Dash read. The shared
// fetchTopContent is not used: it ranks by engagements and its post type carries no YouTube fields. Fields are read
// through the contract's `source.field` paths, so the contract stays the one list of what is read.
import { assertYoutubeAnswer, assertYoutubeOutput, youtubeGuarded } from './gate'
import { cache } from 'react'
import { dashClientFor, isoRangeTz } from '../base'
import type { TopContentPost } from '../content-types'
import { cardFields, moreStats } from './contract'

export type YoutubeVideo = {
  id: number
  views: number | null
  engagements: number | null
  avgViewDuration: number | null
  /** Video length in seconds. */
  length: number | null
  isShort: boolean
  title: string
  /** The title, a space, then the description (Dash's caption). */
  caption: string
  /** UTC ISO, as Dash sends it. Shown in New York; graph peaks use its UTC day. */
  publishedAt: string
  thumbnail: string | null
  url: string | null
  account: { name: string | null; avatar: string | null }
  /** Keyed by the More stats element id (M1 to M17). A missing field is null; a percent keeps the fraction. */
  more: Record<string, number | null>
}

export const YOUTUBE_VIDEO_LIMIT = 500
/** How many videos each list shows, the number Dash's dashboard shows. */
export const YOUTUBE_LIST_SIZE = 6

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const at = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((cur, k) => (isObj(cur) ? cur[k] : undefined), o)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)
const fieldOf = (id: string): string => cardFields().find((e) => e.id === id)!.source.field!

/** A thumbnail from `image.sizes`: the square the other channels' cards use, then the wide original. */
function thumbnailOf(post: unknown): string | null {
  const sizes = at(post, fieldOf('C1'))
  for (const k of ['medium_square', 'small_square', 'original', 'original_converted']) {
    const u = str(at(sizes, `${k}.url`))
    if (u) return u
  }
  return null
}

function toVideo(post: unknown, account: YoutubeVideo['account']): YoutubeVideo {
  const title = str(at(post, 'youtube.title')) ?? ''
  return {
    id: num(at(post, 'id')) ?? 0,
    views: num(at(post, fieldOf('C10'))),
    engagements: num(at(post, fieldOf('C9'))),
    avgViewDuration: num(at(post, fieldOf('C8'))),
    length: num(at(post, fieldOf('C2'))),
    isShort: at(post, fieldOf('C3')) === true,
    title,
    caption: str(at(post, fieldOf('C7'))) ?? '',
    publishedAt: asUtc(str(at(post, fieldOf('C4'))) ?? ''),
    thumbnail: thumbnailOf(post),
    url: str(at(post, fieldOf('C11'))),
    account,
    more: Object.fromEntries(moreStats().map((e) => [e.id, num(at(post, e.source.field!))])),
  }
}

/** Every video published in the window, in Dash's DESC order by TOTAL_VIDEO_VIEWS. React-cached, so the lists, the cards
 *  and the graph peaks of one render share the one request. A failed request throws. */
/** Dash's source_created_at is UTC but often carries no offset (`2026-12-10T14:00:14`), which a browser would read as its
 *  own local time. A date and time with no offset gets `Z`; anything else is kept as sent. */
export function asUtc(at: string): string {
  return /T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(at) ? `${at}Z` : at
}

export const getYoutubeVideoAnswer = cache((slug: string, dateRange: string): Promise<YoutubeVideo[]> =>
  youtubeGuarded({ slug, part: 'posts' }, () => videoAnswer(slug, dateRange)))

async function videoAnswer(slug: string, dateRange: string): Promise<YoutubeVideo[]> {
  const { client, brandId } = await dashClientFor(slug)
  const { start, end } = isoRangeTz(dateRange)
  const res = await client.getContent({
    brandId, channel: 'YOUTUBE', metric: 'TOTAL_VIDEO_VIEWS',
    startDate: start, endDate: end, limit: YOUTUBE_VIDEO_LIMIT, sortOrder: 'DESC',
  })
  assertYoutubeAnswer('content', res, { slug, part: 'posts' })
  const content = Array.isArray(res.data?.content) ? res.data.content : []
  if (content.length >= YOUTUBE_VIDEO_LIMIT) {
    console.warn(`[organic-social] youtube videos capped slug=${slug} month=${start.slice(0, 7)}`)
  }
  const brand = res.data?.[String(brandId)]
  const account = { name: str(at(brand, fieldOf('C6').replace('data[brandId].', ''))), avatar: str(at(brand, fieldOf('C5').replace('data[brandId].', ''))) }
  const videos = content.map((p) => toVideo(p, account))
  for (const v of videos) assertYoutubeOutput('videos', v, { slug, part: 'posts' })
  return videos
}

/** Top: the first six in Dash's order. Lowest: the last six, lowest first. No resort, so ties keep Dash's order; with
 *  six or fewer videos both lists hold every video, in opposite orders. */
export function youtubeLists(videos: YoutubeVideo[]): { top: YoutubeVideo[]; lowest: YoutubeVideo[] } {
  return { top: videos.slice(0, YOUTUBE_LIST_SIZE), lowest: videos.slice(-YOUTUBE_LIST_SIZE).reverse() }
}

/** A video as the shared post shape, for graph peaks (matched by UTC day, as `topPostByDate` expects) and the card's media.
 *  Engagements and views fill the shared metrics; a missing one is 0 there, as the shared normalizer does. */
export function toTopContentPost(v: YoutubeVideo): TopContentPost {
  return {
    id: v.id,
    channel: 'YOUTUBE',
    platform: 'YouTube',
    publishedAt: v.publishedAt.slice(0, 10),
    caption: v.caption,
    url: v.url,
    mediaType: 'VIDEO',
    mediaGroup: null,
    creative: v.thumbnail ? { kind: 'image', thumb: v.thumbnail, full: v.thumbnail } : null,
    metrics: { effectiveness: null, engagementRate: null, engagements: v.engagements ?? 0, impressions: v.views ?? 0 },
    sourceType: 'organic',
  }
}
