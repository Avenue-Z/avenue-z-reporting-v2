// lib/organic-social/aeo-informed/post-link.ts
// What a social link is, read from the link alone: its platform, whether it is a post, and a format to show ("LinkedIn article"). Peec has
// no such field. The table is spec 2026-12-28-aeo-tab-concept-rebuild.md, R3 and R6; the TikTok, Medium, Quora and share link shapes are
// unverified, no measured period had one. Pure: the browser loads it too.
import { peecPlatformOf, type PeecPlatform } from './platform'

export const PLATFORM_LABEL: Record<PeecPlatform, string> = {
  linkedin: 'LinkedIn', youtube: 'YouTube', reddit: 'Reddit', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', medium: 'Medium', quora: 'Quora',
}

/** A platform's display name. A link on none of Peec's eight platforms is "Web". */
export const platformLabel = (p: PeecPlatform | null): string => (p === null ? 'Web' : PLATFORM_LABEL[p])

/** `isPost` is false for a profile, a tab, a playlist and any other page of a known platform that no post format matches. */
export type PostLink = { platform: PeecPlatform | null; isPost: boolean; format: string }

type Format = (parts: string[], host: string) => string | null
const first = (parts: string[], ...names: string[]) => parts.length > 0 && names.includes(parts[0])
/** One of the words with something after it: "/acme/videos/1" is a video, "/acme/videos" is the tab that lists them. */
const within = (parts: string[], ...names: string[]) => parts.some((p, i) => names.includes(p) && i < parts.length - 1)
const opens = (parts: string[], ...names: string[]) => first(parts, ...names) && parts.length > 1

/** Every platform but Medium, whose rule depends on the host (below). Null: not a post. */
const FORMATS: Record<Exclude<PeecPlatform, 'medium'>, Format> = {
  linkedin: (p) => (opens(p, 'pulse') ? 'LinkedIn article' : opens(p, 'posts', 'feed') ? 'LinkedIn post' : null),
  youtube: (p, host) => (opens(p, 'shorts') ? 'YouTube Short'
    : (host === 'youtu.be' && p.length > 0) || first(p, 'watch') || opens(p, 'live', 'embed') ? 'YouTube video' : null),
  // /r/<sub>/s/<id> is Reddit's own share link to a thread.
  reddit: (p) => (within(p, 'comments') || (p[2] === 's' && p.length > 3) ? 'Reddit thread' : null),
  instagram: (p) => (within(p, 'p') ? 'Instagram post' : within(p, 'reel', 'reels', 'tv') ? 'Instagram reel' : null),
  facebook: (p) => (first(p, 'watch') || within(p, 'videos', 'reel') || (opens(p, 'share') && ['v', 'r'].includes(p[1])) ? 'Facebook video'
    : within(p, 'posts', 'permalink', 'photos') || opens(p, 'share') || first(p, 'permalink.php', 'photo.php', 'photo', 'story.php') ? 'Facebook post' : null),
  tiktok: (p, host) => (within(p, 'video', 'photo') || opens(p, 't') || (['vm.tiktok.com', 'vt.tiktok.com'].includes(host) && p.length > 0) ? 'TikTok post' : null),
  quora: (p) => (p.length > 0 && !first(p, 'profile', 'topic') ? 'Quora question' : null),
}

/** Reads one link. A path no format matches is "<Platform> page" and not a post. A link on no known platform, or one that does not parse, is
 *  a "Web page", and stands as a post: nothing in the link says otherwise. */
export function postLinkOf(url: string): PostLink {
  const platform = peecPlatformOf(url)
  if (platform === null) return { platform, isPost: true, format: 'Web page' }
  const u = new URL(url) // peecPlatformOf parsed it
  const host = u.hostname.toLowerCase()
  const parts = u.pathname.toLowerCase().split('/').filter(Boolean)
  // A publication on its own subdomain (acme.medium.com) has the article one part deep; on medium.com the first part is the writer.
  const format = platform !== 'medium' ? FORMATS[platform](parts, host)
    : parts.length >= (host === 'medium.com' || host === 'www.medium.com' ? 2 : 1) ? 'Medium article' : null
  return { platform, isPost: format !== null, format: format ?? `${PLATFORM_LABEL[platform]} page` }
}

/** The link when a browser may open it (http or https), else null: a link from outside is never trusted to be one. */
export function httpHref(url: string): string | null {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:' ? url : null
  } catch {
    return null
  }
}
