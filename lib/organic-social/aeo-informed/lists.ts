// lib/organic-social/aeo-informed/lists.ts
// The three post lists the tab shows, built from the checked tables (spec 2026-12-28-aeo-tab-concept-rebuild.md, 4.2 and 4.3): the
// client's cited posts, the competitors' posts, and the sources that name competitors and not the client. Pure. The gate recounts every
// list from the tables without this file (gate.ts, lists.*).
import type { PeecPlatform } from './platform'
import type { GapRow, SocialsRow } from './tables'
import { competitorName, type BrandChannels } from './ownership'
import { platformLabel, postLinkOf } from './post-link'
import { baseTitle } from './titles'
import { LIST_CAP } from './list-cap'

export type PostRow = {
  /** The position in the full ordered list, from 1. A platform filter never renumbers it. */
  rank: number
  url: string
  /** Plain text, never empty. */
  title: string
  /** Where the title came from: Peec, the stored page's own title, the post's opening line, or the link when Peec has none. */
  titleSource: 'peec' | 'page' | 'opening' | 'link'
  platform: PeecPlatform | null
  format: string
  /** The brand (or a competitor's channel) for own and competitor posts; Peec's channel title for gaps, null when it has none. */
  owner: string | null
  citations: number
  retrievals: number
  citationRate: number | null
}

export type Lists = {
  /** Cited posts of the client: the first 20, and how many there are. */
  own: PostRow[]; ownTotal: number
  /** Competitor posts, cited or not: the first 20, and how many there are. */
  competitor: PostRow[]; competitorTotal: number
  /** The first 20 overall and the first 20 of each platform (the filter needs them), in rank order. */
  gaps: PostRow[]; gapsTotal: number
  gapsByPlatform: { platform: PeecPlatform | null; total: number }[]
}

export { LIST_CAP }

/** What a title is worked out from (titles.ts). */
export type TitleAsk = { url: string; title: string | null; channelTitle: string | null }

type Row = { url: string; title: string | null; channelTitle: string | null; retrievals: number; totalCitations: number; citationRate: number | null }

/** R2: citations, then retrievals, highest first, then the link in plain character order. */
const inOrder = <T extends Row>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => b.totalCitations - a.totalCitations || b.retrievals - a.retrievals || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0))

const isPost = (r: Row) => !postLinkOf(r.url).isProfile

function toPost(r: Row, rank: number, owner: string | null): PostRow {
  const { platform, format } = postLinkOf(r.url)
  const { title, titleSource } = baseTitle(r)
  return {
    rank, url: r.url, title, titleSource, platform, format, owner,
    citations: r.totalCitations, retrievals: r.retrievals, citationRate: r.citationRate,
  }
}

/** `own`, `competitor` and `gaps` are the adapter's tables, whole. `asks` is every listed post, own then competitor then gaps in rank order,
 *  each link once although a competitor's post can also be a gap. */
export function buildLists(i: { own: SocialsRow[]; competitor: SocialsRow[]; gaps: GapRow[]; brands: BrandChannels[] }): { lists: Lists; asks: TitleAsk[] } {
  const nameOf = new Map(i.brands.map((b) => [b.id, b.name]))
  const own = inOrder(i.own.filter((r) => r.totalCitations > 0 && isPost(r)))
  const competitor = inOrder(i.competitor.filter(isPost))
  // R5: Peec sometimes lists one link twice (different competitors named). The first row in order stands; rows are never added up.
  const seen = new Set<string>()
  const gaps = inOrder(i.gaps).filter((r) => !seen.has(r.url) && seen.add(r.url))

  const perPlatform = new Map<PeecPlatform | null, number>()
  const shownGaps = gaps.map((r, idx) => ({ r, post: toPost(r, idx + 1, r.channelTitle) })).filter(({ post }) => {
    const n = (perPlatform.get(post.platform) ?? 0) + 1
    perPlatform.set(post.platform, n)
    // The first 20 overall are each among the first 20 of their own platform.
    return n <= LIST_CAP
  })
  const ownShown = own.slice(0, LIST_CAP), competitorShown = competitor.slice(0, LIST_CAP)

  const lists: Lists = {
    own: ownShown.map((r, idx) => toPost(r, idx + 1, nameOf.get(r.ownerBrandId!) ?? null)), ownTotal: own.length,
    competitor: competitorShown.map((r, idx) => toPost(r, idx + 1, competitorName(r.channelTitle, nameOf.get(r.ownerBrandId!) ?? ''))), competitorTotal: competitor.length,
    gaps: shownGaps.map((g) => g.post), gapsTotal: gaps.length,
    gapsByPlatform: [...perPlatform].map(([platform, total]) => ({ platform, total }))
      .sort((a, b) => b.total - a.total || Number(a.platform === null) - Number(b.platform === null) || platformLabel(a.platform).localeCompare(platformLabel(b.platform), 'en')),
  }
  const asks = new Map<string, TitleAsk>()
  for (const r of [...ownShown, ...competitorShown, ...shownGaps.map((g) => g.r)]) if (!asks.has(r.url)) asks.set(r.url, { url: r.url, title: r.title, channelTitle: r.channelTitle })
  return { lists, asks: [...asks.values()] }
}

/** The lists with the titles that were found (titles.ts), in every list that holds the link. */
export function withTitles(lists: Lists, titles: ReadonlyMap<string, Pick<PostRow, 'title' | 'titleSource'>>): Lists {
  const put = (rows: PostRow[]) => rows.map((r) => { const t = titles.get(r.url); return t ? { ...r, title: t.title, titleSource: t.titleSource } : r })
  return { ...lists, own: put(lists.own), competitor: put(lists.competitor), gaps: put(lists.gaps) }
}
