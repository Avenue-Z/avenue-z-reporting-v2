// lib/organic-social/aeo-informed/titles.ts
// A post's title as a person should read it (spec 2026-12-28-aeo-tab-concept-rebuild.md, R8 and 4.4). Peec titles most posts well, but some
// only with their hashtags. For those, and only those that will be shown, Peec's stored copy of the page is read: its own title, else the
// post's opening line. A lookup never fails the view, and a page's text is untrusted: it comes out as short plain text, and is never logged.
import { PeecHttpError, type PeecReader } from './peec-read'
import { PeecShapeError, parseUrlContent } from './shape'
import { normalizeName } from './ownership'
import type { PostRow, TitleAsk } from './lists'

export const MAX_LOOKUPS = 24
export const LOOKUP_BUDGET_MS = 20_000
const MAX_TITLE = 200
/** What is read of a title before it is worked on, and of a page: more is never needed, and it bounds the patterns below. */
const MAX_RAW_TITLE = 2_000
const MAX_CONTENT = 60_000
const MIN_OPENING = 25
const HEADING_LINES = 4

const TAG = /#\s?[\p{L}\p{N}_&]+/gu
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Plain text at most 200 characters long, a longer one ending on a whole word and an ellipsis: no control character, and none that flips
 *  the reading direction. */
function tidy(s: string): string {
  const text = oneLine(s.slice(0, MAX_RAW_TITLE)).replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '')
  const chars = Array.from(text.trim())
  if (chars.length <= MAX_TITLE) return chars.join('')
  const cut = chars.slice(0, MAX_TITLE - 1).join('')
  // One very long word has no space near the end: it is cut where the limit falls.
  const word = cut.replace(/\s+\S{0,40}$/u, '')
  return `${(chars[MAX_TITLE - 1].trim() === '' ? cut : word).trim()}…`
}

/** Step 1: drops what a site adds to the end of a title ("| Acme | LinkedIn", "| 12 comments", "posted on the topic"), over and over. A part
 *  goes only when text remains before it, so a title that is just the channel's name keeps it. */
export function cleanTitle(raw: string, channelTitle: string | null): string {
  let s = oneLine(raw.slice(0, MAX_RAW_TITLE))
  for (;;) {
    const before = s
    const unposted = s.replace(/ ?posted on the topic$/i, '')
    if (unposted) s = unposted
    const bar = s.lastIndexOf('|')
    const head = s.slice(0, Math.max(bar, 0)).trim()
    if (bar > 0 && head) {
      const last = s.slice(bar + 1).trim()
      if (/^linkedin$/i.test(last) || /^[\d,]+ comments?$/i.test(last) || (channelTitle && normalizeName(last) === normalizeName(channelTitle))) s = head
    }
    if (s === before) return s
  }
}

/** True when nothing but hashtags, punctuation and emoji is there. */
export const isOnlyHashtags = (s: string): boolean => !/[\p{L}\p{N}]/u.test(s.replace(TAG, ''))

/** Markdown to text: no image, a link's words without its target, no marks. The lengths are bounded so a hostile page stays cheap. */
const plainText = (markdown: string) => markdown
  .replace(/!\[[^\][]{0,300}\]\([^()]{0,2000}\)/g, '')
  .replace(/\[([^\][]{0,500})\]\([^()]{0,2000}\)/g, '$1')
  .replace(/\\([#_*\-.!()[\]])/g, '$1')
  .replace(/[*`>]+/g, '')
  .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '')

/** A line that is never a post's text: a bare link, a post's age, or the site's own furniture. */
const NOT_TEXT = /followers|^https?:|^\d+\s*(h|d|w|mo|yr)\b|report this|sign in|join now/i

/** Step 3: the post's opening line, found between the channel's own line and the post's first hashtag. Null when the page has no line that is
 *  just the channel's name: everything above the hashtag could then be cookie or sign-in text. */
export function openingLine(content: string, peecTitle: string, channelTitle: string | null): string | null {
  const tag = /#\s?([\p{L}\p{N}_&]+)/u.exec(peecTitle)?.[1]
  if (!tag || !channelTitle || !normalizeName(channelTitle)) return null
  const lines = plainText(content.slice(0, MAX_CONTENT)).split('\n').map(oneLine).filter(Boolean)
  const hasTag = new RegExp(`#\\s?${tag}(?![\\p{L}\\p{N}_&])`, 'iu') // tag is letters, digits, _ and & only
  // A page can open with a heading that repeats the hashtag title; that is not the post.
  const isHeading = (l: string, i: number) => i < HEADING_LINES && isOnlyHashtags(cleanTitle(l.replace(/^#+ (?=\S)/, ''), channelTitle))
  const at = lines.findIndex((l, i) => hasTag.test(l) && !isHeading(l, i))
  if (at < 0) return null
  const name = normalizeName(channelTitle)
  const from = lines.slice(0, at).findLastIndex((l) => normalizeName(l) === name)
  if (from < 0) return null
  const sameLine = lines[at].slice(0, lines[at].search(TAG)).trim()
  return [...lines.slice(from + 1, at), sameLine].find((l) => l.length >= MIN_OPENING && !NOT_TEXT.test(l)) ?? null
}

/** The title without a lookup: Peec's, cleaned; the link when Peec has none; and Peec's as it came, waiting for a lookup, when it is only hashtags. */
export function baseTitle(a: TitleAsk): { title: string; titleSource: 'peec' | 'link'; needsLookup: boolean } {
  const raw = tidy(a.title ?? '')
  if (!raw) return { title: tidy(a.url.replace(/^https?:\/\//, '')), titleSource: 'link', needsLookup: false }
  const cleaned = tidy(cleanTitle(a.title!, a.channelTitle))
  return isOnlyHashtags(cleaned) ? { title: raw, titleSource: 'peec', needsLookup: true } : { title: cleaned, titleSource: 'peec', needsLookup: false }
}

export type TitleCounts = {
  /** Links looked up. asked = resolved + unresolved + failed. */
  asked: number
  resolved: number
  /** Peec answered, but with no usable title: none on the page, no such page (404), or an answer that will repeat (refusalOf). */
  unresolved: number
  /** A failure that can pass: a timeout, a 408, 425 or 429, a 5xx, a body that is not JSON or the time limit. A locked month with one of
   *  these is not stored (aeo-tab/data.ts), so nothing that repeats may count here: that month would never lock. */
  failed: number
}
type Found = { title: string; titleSource: Extract<PostRow['titleSource'], 'page' | 'opening'> }

/** What to call an answer that asking again would only repeat: a 4xx other than "try later", or a page of the wrong shape. Else null. */
function refusalOf(e: unknown): string | null {
  if (e instanceof PeecShapeError) return 'wrong shape'
  return e instanceof PeecHttpError && e.status >= 400 && e.status < 500 && ![408, 425, 429].includes(e.status) ? `HTTP ${e.status}` : null
}

async function lookUp(a: TitleAsk, reader: PeecReader): Promise<Found | 'unresolved' | 'failed' | { refused: string }> {
  try {
    const page = parseUrlContent(await reader.post('/sources/urls/content', { url: a.url, max_length: MAX_CONTENT }, 'title-lookup'))
    const channel = a.channelTitle ?? page.channelTitle
    const own = page.title ? tidy(cleanTitle(page.title, page.channelTitle ?? a.channelTitle)) : ''
    if (!isOnlyHashtags(own)) return { title: own, titleSource: 'page' }
    const opening = tidy(openingLine(page.content ?? '', a.title ?? '', channel) ?? '')
    return opening ? { title: opening, titleSource: 'opening' } : 'unresolved'
  } catch (e) {
    const refused = refusalOf(e)
    return refused === null ? 'failed' : refused === 'HTTP 404' ? 'unresolved' : { refused }
  }
}

/** Looks up the listed posts Peec titles only with hashtags: the first 24, each link once, all within the budget. The reader's own gate paces
 *  the calls (24 start within about 11 s), so none needs cancelling; one that answers after the budget is ignored. */
export async function resolveTitles(asks: readonly TitleAsk[], reader: PeecReader, budgetMs = LOOKUP_BUDGET_MS): Promise<{ titles: Map<string, Found>; counts: TitleCounts }> {
  const todo = [...new Map(asks.filter((a) => baseTitle(a).needsLookup).map((a) => [a.url, a])).values()].slice(0, MAX_LOOKUPS)
  const titles = new Map<string, Found>()
  const counts: TitleCounts = { asked: todo.length, resolved: 0, unresolved: 0, failed: 0 }
  if (todo.length === 0) return { titles, counts }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'failed'>((resolve) => { timer = setTimeout(() => resolve('failed'), budgetMs) })
  const answers = await Promise.all(todo.map((a) => Promise.race([lookUp(a, reader), late]))).finally(() => clearTimeout(timer))
  const refused = new Map<string, number>()
  answers.forEach((r, i) => {
    if (typeof r === 'string') counts[r]++
    else if ('refused' in r) { counts.unresolved++; refused.set(r.refused, (refused.get(r.refused) ?? 0) + 1) }
    else { counts.resolved++; titles.set(todo[i].url, r) }
  })
  // These no longer hold a month's lock, so this line is how to see them. Kinds and counts only: never a link or what Peec sent.
  if (refused.size > 0) {
    const kinds = [...refused].sort(([x], [y]) => (x < y ? -1 : 1))
    console.warn(`[aeo-informed] title lookups refused count=${kinds.reduce((n, [, c]) => n + c, 0)} kinds=${kinds.map(([k, c]) => `${k} x${c}`).join(', ')}`)
  }
  return { titles, counts }
}
