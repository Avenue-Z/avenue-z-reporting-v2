import { cache } from 'react'
import { fetchTopContentFrozen } from './frozen'
import type { DashChannel } from './metrics'
import type { TopContentPost } from './content-types'
import { getYoutubeVideoAnswer, toTopContentPost } from './youtube/videos'

/** The posts behind a tab's graph annotations. React-cached on its three arguments, so the
 *  follower graph and the engagement graph of one tab share a single fetch per render.
 *
 *  It reads a frozen Top Content window when one exists and fetches live otherwise, but it
 *  NEVER writes the snapshot: only Top Content freezes a window. If a graph froze one first,
 *  that window would be captured without post authors, which silently disables the collab
 *  rule top-content@3 depends on. */
export const graphPosts = cache(async (slug: string, dateRange: string, channel: DashChannel | null): Promise<TopContentPost[]> => {
  // YouTube (spec 2026-12-14-youtube-tab-design.md 4.5): every video of the month from the one YouTube answer the lists also
  // read, so a peak can show any video and the tab makes one CONTENT request in all.
  if (channel === 'YOUTUBE') return (await getYoutubeVideoAnswer(slug, dateRange)).map(toTopContentPost)
  return fetchTopContentFrozen(slug, dateRange, channel, { writeSnapshot: async () => {} })
})
