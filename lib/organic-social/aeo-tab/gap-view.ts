// lib/organic-social/aeo-tab/gap-view.ts
// What the URL gap list shows for a platform filter, closed or open (spec 2026-12-28-aeo-tab-concept-rebuild.md, R7). Pure: the list runs in
// the browser.
import { LIST_CAP } from '@/lib/organic-social/aeo-informed/list-cap'
import type { Lists, PostRow } from '@/lib/organic-social/aeo-informed/lists'
import type { PeecPlatform } from '@/lib/organic-social/aeo-informed/platform'

/** 'web' is the gaps on none of Peec's platforms (platform null). */
export type GapFilter = 'all' | PeecPlatform | 'web'
export const GAPS_CLOSED = 3

export const filterOf = (platform: PeecPlatform | null): GapFilter => platform ?? 'web'

/** The rows sent hold the first 20 overall and the first 20 of each platform, so "all" goes by rank, never by what was sent. A row keeps
 *  its overall rank under a filter. */
export function gapView(l: Pick<Lists, 'gaps' | 'gapsTotal' | 'gapsByPlatform'>, filter: GapFilter, open: boolean): { rows: PostRow[]; label: string; canToggle: boolean } {
  const listed = filter === 'all' ? l.gaps.filter((r) => r.rank <= LIST_CAP) : l.gaps.filter((r) => filterOf(r.platform) === filter)
  const total = filter === 'all' ? l.gapsTotal : (l.gapsByPlatform.find((g) => filterOf(g.platform) === filter)?.total ?? 0)
  const rows = open ? listed : listed.slice(0, GAPS_CLOSED)
  const more = total > listed.length ? ` (top ${listed.length} of ${total.toLocaleString('en-US')})` : ''
  return { rows, label: `Showing ${rows.length} of ${listed.length}${more}`, canToggle: listed.length > GAPS_CLOSED }
}
