// components/report-sections/organic-social/aeo-informed/copy.ts
// Every word the AEO Informed Social tab shows, in one place (spec 2026-12-28-aeo-tab-concept-rebuild.md, section 6). No dash characters in
// any of it but EMPTY_MARK.
import { AEO_RANGE_LABEL, type AeoRange } from '@/lib/organic-social/aeo-tab/params'
import { LIST_CAP } from '@/lib/organic-social/aeo-informed/list-cap'
import { pctCompact } from '@/lib/organic-social/format'

export const RANGE_LABEL: Record<AeoRange, string> = AEO_RANGE_LABEL

export const NO_SOURCE_DATA = 'No source data'
export const PARTIAL_WEEK = '(partial week)'

/** The three tiles, over the client's own channels (spec 2026-12-28-aeo-tab-concept-rebuild.md, K0 to K8), in page order. */
export const TILE = {
  urlsCited: { title: 'URLs cited', tooltip: "Your channels' URLs that AI answer engines cited at least once in this window." },
  citations: { title: 'Total citations', tooltip: "How many times AI answer engines cited your channels' URLs in their answers in this window." },
  retrievals: { title: 'Total retrievals', tooltip: "How many times AI answer engines retrieved your channels' URLs as sources in this window." },
} as const
/** The change basis (Peec's default indicator: the same number of days just before), said on every tile (review-log minor 10). */
export const deltaLabel = (days: number) => `vs. prior ${days} days`

export const notStartedText = (monthLabel: string) => `No data for ${monthLabel} yet.`
export const NO_DATA_FOR_WINDOW = 'No data for this window.'
export const TIMEOUT_TEXT = 'Peec is taking longer than usual. Try again in a minute.'

/** The dashboard's empty-cell mark, the one the Organic Social post cards use (post-card.tsx). */
export const EMPTY_MARK = '\u2014'

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "Nov 1", from the string, so no time zone can move it. */
export const shortDay = (d: string) => `${MONTH[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`
/** The window under the range control, "Oct 1 to Oct 31, 2026", and for Month what it is compared with. Built from the strings, never a Date,
 *  so no time zone can move a day. */
export function periodLine(window: { start: string; end: string }, previousDays: number | null): string {
  const sameYear = window.start.slice(0, 4) === window.end.slice(0, 4)
  const range = `${shortDay(window.start)}${sameYear ? '' : `, ${window.start.slice(0, 4)}`} to ${shortDay(window.end)}, ${window.end.slice(0, 4)}`
  return previousDays === null ? range : `${range}, compared with the ${previousDays} days before`
}

/** Zero reads "0%", and a share above zero never reads as zero. */
const share = (fraction: number, format: (percent: number) => string): string =>
  fraction === 0 ? '0%' : fraction > 0 && Number((fraction * 100).toFixed(1)) === 0 ? '<0.1%' : format(fraction * 100)
/** A percent from a fraction (0.12 is 12%): the Organic Social rates' format (pctCompact: whole from 1%, one decimal below). */
export const aeoPct = (fraction: number): string => share(fraction, pctCompact)
/** The chart's percent, to one decimal: brands a point apart must not read the same. */
export const sharePct = (fraction: number): string => share(fraction, (p) => `${p.toFixed(1)}%`)

// ---- the rebuilt tab (spec 2026-12-28-aeo-tab-concept-rebuild.md, section 6). `brand` is the client's own brand name in Peec. ----
const count = (n: number) => n.toLocaleString('en-US')
/** "1 citation", "1,204 citations". */
export const countText = (n: number, one: string): string => `${count(n)} ${one}${n === 1 ? '' : 's'}`
/** The link under a post card, and under a gap (which may be a page or a thread, not a post). */
export const VIEW = { post: 'View post', source: 'View source' } as const
export const rateText = (rate: number | null): string => `${rate === null ? EMPTY_MARK : aeoPct(rate)} citation rate`
export const quietDaysLine = (n: number): string => `Peec has no data for ${countText(n, 'day')} in this period.`

export const VISIBILITY = '01 / Visibility'
export const OPPORTUNITIES = '02 / Opportunities'
export const TREND = {
  title: 'AI source visibility vs. competitors',
  line: "How often each brand's social channels were used as a source in AI answers.",
  note: 'Reddit, YouTube, Instagram, TikTok and LinkedIn · Weekly · Each name shows its latest week',
  tooltip: "The share of AI answers each week that used at least one of the brand's social posts or pages as a source.",
} as const

/** On the chart, where its lower part is drawn larger. */
export const zoomText = (pct: string) => `Zoomed in below ${pct}`

export const ownedTitle = (brand: string) => `Top cited ${brand} posts`
/** The number of posts really shown: a thin month has fewer than four. */
export const ownedLine = (n: number) => `Top ${n === 1 ? 'post' : `${n} posts`} · Bars show citations`
export const ownedTooltip = (brand: string) => `The ${brand} posts AI answers cited most in this period. Profile pages are left out.`
export const OWNED_NOTE = 'Illustrative covers · Links open the original post'
export const TOP_COMPETITOR = {
  title: 'Top cited competitor posts',
  line: 'The competitor posts AI answers cited most in this period.',
  tooltip: 'The competitor posts AI answers cited most in this period. Profile pages are left out.',
} as const

export const CITED_POSTS_TITLE = 'Additional Cited Posts'
export const COMPETITOR_POSTS_TITLE = 'Explore competitor posts'
export const LIST_MAX = `Top ${LIST_CAP} max`
/** "Top 20 of 57 cited posts, ranked by citations." and, when all of them are listed, "12 cited posts, ranked by citations." */
export const listLine = (total: number, kind: 'cited posts' | 'competitor posts'): string =>
  `${total > LIST_CAP ? `Top ${LIST_CAP} of ` : ''}${countText(total, kind.slice(0, -1))}, ranked by citations.`

export const GAPS_TITLE = 'URL gaps to act on'
export const GAPS_RANKED = 'Ranked by total citations'
export const GAPS_FILTER = { label: 'Platform', all: 'All' } as const
export const GAPS_TOGGLE = { more: 'Show more gaps', fewer: 'Show fewer gaps' } as const
/** `withAction`: at least one recommended action is on show to this reader. */
export const gapsLine = (brand: string, withAction: boolean) =>
  `Sources that mention competitors but not ${brand}${withAction ? ', with a recommended organic social action' : ''}.`
export const gapsTooltip = (min: number, brand: string) => `Sources where AI answers name at least ${countText(min, 'competitor')} and not ${brand}.`

export const emptyOwned = (brand: string) => `No ${brand} posts were cited in this period.`
export const EMPTY_COMPETITOR = 'No competitor posts were cited in this period.'
export const EMPTY_GAPS = 'No URL gaps in this period.'

export const SOURCES_TITLE = 'Sources & methodology'
export const SOURCES_TEXT = 'All numbers come from Peec for the period shown. A citation is a recorded reference in an AI answer. A retrieval is a recorded instance of a source being pulled for an answer. Citation rate is citations divided by retrievals, and can pass 100% when a source is cited more than once per retrieval. Posts are ranked by citations, then retrievals. Posts may have been published before this period. Recommended actions are suggestions from our team, not tracked results.'
