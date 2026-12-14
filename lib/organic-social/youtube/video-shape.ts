// lib/organic-social/youtube/video-shape.ts
// The YouTube video as the getter (videos.ts) builds it, and the pure helpers both the server and the client list component
// (youtube-videos.tsx) use. No server imports here: everything in this file ships to the browser.
// youtube-videos.client-safe.test.ts fails if that ever changes.
import type { TopContentPost } from '../content-types'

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

/** How many videos each list shows, the number Dash's dashboard shows. */
export const YOUTUBE_LIST_SIZE = 6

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
