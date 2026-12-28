// lib/organic-social/aeo-informed/post-link.ts
// What a social link is, read from the link alone: its platform, whether it is a profile (not a post), and a format to show ("LinkedIn
// article"). Peec has no such field. The table is spec 2026-12-28-aeo-tab-concept-rebuild.md, R3 and R6; the TikTok, Medium and Quora
// shapes are unverified, no measured period had one. Pure: the browser loads it too.
import { peecPlatformOf, type PeecPlatform } from './platform'

export const PLATFORM_LABEL: Record<PeecPlatform, string> = {
  linkedin: 'LinkedIn', youtube: 'YouTube', reddit: 'Reddit', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', medium: 'Medium', quora: 'Quora',
}

/** A platform's display name. A link on none of Peec's eight platforms is "Web". */
export const platformLabel = (p: PeecPlatform | null): string => (p === null ? 'Web' : PLATFORM_LABEL[p])

export type PostLink = { platform: PeecPlatform | null; isProfile: boolean; format: string }

type Shape = { format: (parts: string[], host: string) => string | null; isProfile: (parts: string[]) => boolean }
const first = (parts: string[], ...names: string[]) => parts.length > 0 && names.includes(parts[0])
const has = (parts: string[], ...names: string[]) => parts.some((p) => names.includes(p))

/** Every platform but Medium, whose rule depends on the host (below). */
const SHAPES: Record<Exclude<PeecPlatform, 'medium'>, Shape> = {
  linkedin: {
    format: (p) => (first(p, 'pulse') ? 'LinkedIn article' : first(p, 'posts', 'feed') ? 'LinkedIn post' : null),
    isProfile: (p) => first(p, 'company', 'in', 'school', 'showcase', 'pub'),
  },
  youtube: {
    format: (p, host) => (first(p, 'shorts') ? 'YouTube Short' : host === 'youtu.be' || first(p, 'watch', 'live') ? 'YouTube video' : null),
    isProfile: (p) => (p[0] ?? '').startsWith('@') || first(p, 'channel', 'c', 'user'),
  },
  reddit: { format: (p) => (has(p, 'comments') ? 'Reddit thread' : null), isProfile: (p) => p.length <= 2 },
  instagram: { format: (p) => (has(p, 'p') ? 'Instagram post' : has(p, 'reel', 'reels', 'tv') ? 'Instagram reel' : null), isProfile: () => true },
  facebook: {
    format: (p) => (has(p, 'posts', 'groups', 'permalink.php', 'photo.php', 'photo', 'story.php') ? 'Facebook post'
      : first(p, 'watch', 'reel') || has(p, 'videos') ? 'Facebook video' : null),
    isProfile: (p) => p.length <= 1,
  },
  tiktok: { format: (p) => (has(p, 'video', 'photo') ? 'TikTok post' : null), isProfile: (p) => (p[0] ?? '').startsWith('@') },
  quora: { format: (p) => (p.length > 0 && !first(p, 'profile', 'topic') ? 'Quora question' : null), isProfile: (p) => first(p, 'profile', 'topic') },
}

/** Reads one link. A format is tried before the profile rule, so a link that has one is never a profile. A path no shape matches is
 *  "<Platform> page" and not a profile; a link on no known platform, or one that does not parse, is a "Web page". */
export function postLinkOf(url: string): PostLink {
  const platform = peecPlatformOf(url)
  if (platform === null) return { platform, isProfile: false, format: 'Web page' }
  const u = new URL(url) // peecPlatformOf parsed it
  const host = u.hostname.toLowerCase()
  const parts = u.pathname.toLowerCase().split('/').filter(Boolean)
  const page = `${PLATFORM_LABEL[platform]} page`
  if (platform === 'medium') {
    // A publication on its own subdomain (acme.medium.com) has the article one part deep; on medium.com the first part is the writer.
    const article = parts.length >= (host === 'medium.com' || host === 'www.medium.com' ? 2 : 1)
    return { platform, isProfile: !article, format: article ? 'Medium article' : page }
  }
  const shape = SHAPES[platform]
  const format = shape.format(parts, host)
  return format !== null ? { platform, isProfile: false, format } : { platform, isProfile: shape.isProfile(parts), format: page }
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
