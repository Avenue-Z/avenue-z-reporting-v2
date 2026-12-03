// lib/organic-social/paid-sentiment/jobs.ts
// Each model job's request and the code checks on its answer (spec 2026-12-02-paid-ads-sentiment-design.md, 7.1, 7.3 to
// 7.5, D9, D14, D16). Pure: the same comments always give the same request. The model only ever returns ids, labels, theme
// keys and titles, and takeaway sentences; comment text shown to anyone is copied from the run by code.
import { createHash } from 'node:crypto'
import { MAX_TEXT } from './comments'
import { examplesSystem, labelSystem, proposeSystem, tagSystem, takeawaysSystem } from './prompts'
import type { PaidComment, PaidSentiment } from './types'

export const LABEL_BATCH = 100
export const TAG_BATCH = 150
export const SPREAD_MAX = 200
export const THEME_CUT = 300
export const SHORTLIST_PER_THEME = 40
export const EXAMPLE_MIN = 40
export const EXAMPLE_MAX = 400
export const MAX_PICKS = 5

export type JobRequest = { name: string; system: string; user: unknown; schema: object; maxCompletionTokens: number }
export type ThemeList = { themes: { key: string; title: string }[]; hash: string }
export type LabelOut = { labels: { id: string; sentiment: PaidSentiment; ambiguous: boolean }[] }
export type ThemesOut = { themes: { key: string; title: string }[] }
export type TagsOut = { tags: { id: string; theme: string | null }[] }
export type PicksOut = { picks: { id: string; theme: string }[] }
export type TakeawaysOut = { insights: string[]; strategy: string[] }
export type Shortlist = { theme: string; comments: PaidComment[] }[]
export type TakeawaysInput = { shares: Record<PaidSentiment, number>; changes: Record<PaidSentiment, number | null>; themes: Record<PaidSentiment, string[]> }

const DASHES = /[\u2013\u2014]/
const id = (cid: number) => `c${cid}`
const cidOf = (s: string): number | null => (/^c\d+$/.test(s) ? Number(s.slice(1)) : null)
const obj = (properties: Record<string, object>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const str = { type: 'string' }

/** Every id sent appears exactly once and nothing else does. */
function sameIds(sent: number[], got: string[]): boolean {
  if (got.length !== sent.length) return false
  const want = new Set(sent)
  const seen = new Set<number>()
  for (const g of got) {
    const n = cidOf(g)
    if (n === null || !want.has(n) || seen.has(n)) return false
    seen.add(n)
  }
  return true
}

export function labelRequest(cs: PaidComment[], brand: string): JobRequest {
  return {
    name: 'labels', system: labelSystem(brand), maxCompletionTokens: 8000,
    user: { comments: cs.map((c) => ({ id: id(c.cid), text: c.text.slice(0, MAX_TEXT) })) },
    schema: obj({ labels: { type: 'array', items: obj({ id: str, sentiment: { type: 'string', enum: ['positive', 'neutral', 'negative'] }, ambiguous: { type: 'boolean' } }) } }),
  }
}

export function checkLabels(sent: number[], out: LabelOut): boolean {
  return Array.isArray(out?.labels) && sameIds(sent, out.labels.map((l) => l.id))
    && out.labels.every((l) => ['positive', 'neutral', 'negative'].includes(l.sentiment) && typeof l.ambiguous === 'boolean')
}

/** At most `max` comments spread evenly across the list (cid order kept); all of them when there are no more than `max`. */
export function spreadSample(cs: PaidComment[], max: number): PaidComment[] {
  if (cs.length <= max) return cs
  return Array.from({ length: max }, (_, i) => cs[Math.floor((i * cs.length) / max)])
}

const short = (cs: PaidComment[]) => cs.map((c) => ({ id: id(c.cid), text: c.text.slice(0, THEME_CUT) }))

export function proposeRequest(sample: PaidComment[], sentiment: PaidSentiment, brand: string): JobRequest {
  return {
    name: 'themes', system: proposeSystem(brand), maxCompletionTokens: 2000, user: { sentiment, comments: short(sample) },
    schema: obj({ themes: { type: 'array', items: obj({ key: str, title: str }) } }),
  }
}

export function checkThemes(out: ThemesOut): boolean {
  const t = out?.themes
  // Zero themes is a valid answer: a sentiment of only generic reactions has none (D9, E7).
  if (!Array.isArray(t) || t.length > 8) return false
  const keys = new Set(t.map((x) => x.key))
  return keys.size === t.length && t.every((x) => /^[a-z0-9-]{1,40}$/.test(x.key) && x.title.trim().length >= 3 && x.title.trim().length <= 90 && !DASHES.test(x.title))
}

export function themeList(themes: { key: string; title: string }[]): ThemeList {
  const clean = themes.map((t) => ({ key: t.key, title: t.title.trim() }))
  return { themes: clean, hash: createHash('sha256').update(JSON.stringify(clean), 'utf8').digest('hex') }
}

export function tagRequest(cs: PaidComment[], sentiment: PaidSentiment, list: ThemeList, brand: string): JobRequest {
  return {
    name: 'tags', system: tagSystem(brand), maxCompletionTokens: 8000, user: { sentiment, themes: list.themes, comments: short(cs) },
    schema: obj({ tags: { type: 'array', items: obj({ id: str, theme: { type: ['string', 'null'], enum: [...list.themes.map((t) => t.key), null] } }) } }),
  }
}

export function checkTags(sent: number[], list: ThemeList, out: TagsOut): boolean {
  const keys = new Set(list.themes.map((t) => t.key))
  return Array.isArray(out?.tags) && sameIds(sent, out.tags.map((t) => t.id)) && out.tags.every((t) => t.theme === null || keys.has(t.theme))
}

const STARTERS = new Set(['my', 'the', 'this', 'that', 'our', 'we', 'i', 'a', 'an', 'your', 'you', 'thank', 'thanks', 'love', 'great', 'best',
  'good', 'so', 'what', 'how', 'why', 'when', 'where', 'who', 'do', 'does', 'is', 'are', 'can', 'please', 'yes', 'no', 'god', 'hi', 'hello',
  'mom', 'dad', 'they', 'she', 'he', 'it', 'if', 'not', 'never', 'all', 'just', 'amen', 'bless', 'wow'])

/** A comment that opens with a tagged person's name: two to four capitalised words before any other word, the first not a
 *  common sentence opener, and not the brand. A tested pattern; the reviewer is the backstop (spec 7.4, section 9). */
export function startsWithTaggedName(text: string, brand: string): boolean {
  const t = text.trim()
  if (brand && t.toLowerCase().startsWith(brand.toLowerCase())) return false
  const m = /^((?:\p{Lu}[\p{Ll}'’.]+\s+){2,4})/u.exec(t)
  if (!m) return false
  const first = m[1].trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g, '')
  return !STARTERS.has(first)
}

/** Each top theme's eligible comments: 40 to 400 characters, not cut, no tagged name, in cid order, at most 40 a theme. */
export function shortlist(byTheme: { theme: string; comments: PaidComment[] }[], brand: string): Shortlist {
  return byTheme.map(({ theme, comments }) => ({
    theme,
    comments: [...comments]
      .filter((c) => !c.cut && c.text.length >= EXAMPLE_MIN && c.text.length <= EXAMPLE_MAX && !startsWithTaggedName(c.text, brand))
      .sort((a, b) => a.cid - b.cid)
      // A repeated text is shortlisted once, at its first cid, so it can never be two examples (spec D23).
      .filter((c, i, all) => all.findIndex((o) => o.textHash === c.textHash) === i)
      .slice(0, SHORTLIST_PER_THEME),
  }))
}

export function examplesRequest(list: Shortlist, sentiment: PaidSentiment): JobRequest {
  return {
    name: 'examples', system: examplesSystem(), maxCompletionTokens: 1000,
    user: { sentiment, themes: list.map((t) => ({ theme: t.theme, comments: t.comments.map((c) => ({ id: id(c.cid), text: c.text })) })) },
    schema: obj({ picks: { type: 'array', items: obj({ id: str, theme: str }) } }),
  }
}

/** The picks that are on the shortlist, once each, at most 5, as cids. A bad pick is dropped, never retried (7.3). */
export function keepPicks(list: Shortlist, out: PicksOut): number[] {
  const allowed = new Set(list.flatMap((t) => t.comments.map((c) => c.cid)))
  const kept: number[] = []
  for (const p of Array.isArray(out?.picks) ? out.picks : []) {
    const n = cidOf(p.id)
    if (n !== null && allowed.has(n) && !kept.includes(n)) kept.push(n)
    if (kept.length === MAX_PICKS) break
  }
  return kept
}

export function takeawaysRequest(input: TakeawaysInput, brand: string): JobRequest {
  return {
    name: 'takeaways', system: takeawaysSystem(brand), maxCompletionTokens: 3000, user: input,
    schema: obj({ insights: { type: 'array', items: str }, strategy: { type: 'array', items: str } }),
  }
}

/** Every whole number written in these texts (a theme title like "24/7 placement help" may hold one). */
export function numbersIn(texts: string[]): number[] {
  return texts.flatMap((t) => (t.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((x) => Math.round(Number(x.replace(/,/g, '')))))
}

/** 2 to 5 insights and 1 to 3 strategy points, each plain text with no dash, and every number in them one of the shares or
 *  changes given (as a whole number, sign dropped). */
export function checkTakeaways(out: TakeawaysOut, allowedNumbers: number[]): boolean {
  if (!Array.isArray(out?.insights) || !Array.isArray(out?.strategy)) return false
  if (out.insights.length < 2 || out.insights.length > 5 || out.strategy.length < 1 || out.strategy.length > 3) return false
  const allowed = new Set(allowedNumbers.map((n) => Math.abs(Math.round(n))))
  for (const s of [...out.insights, ...out.strategy]) {
    if (typeof s !== 'string' || !s.trim() || s.length > 600 || DASHES.test(s)) return false
    for (const tok of s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []) {
      if (!allowed.has(Math.round(Number(tok.replace(/,/g, ''))))) return false
    }
  }
  return true
}
