// lib/organic-social/social-listening/trends.ts
// Theme trends (emerging, decreasing, new themes). Talkwalker's export does not hold them, so staff type them per month
// (spec docs/superpowers/specs/2026-11-19-social-listening-tab-design.md, sections 7 and 8). Pure, safe in the browser.
import type { SlTrend, SlTrendLists, SlTrends } from './types'

/** At most 25 themes per list. */
export const MAX_TRENDS = 25
// My own bound, not the spec's: a keyword theme is a few words.
const MAX_THEME = 100

// A change as the deck writes it: an optional sign, a number, an optional K or M. The % is optional when typed and always
// stored. The editor gives each theme its own row with its change in its own box (Savannah's walkthrough, 2026-12-02),
// so a change is never read off the end of a line, and a theme whose name ends like a change stays whole.
const CHANGE = /^([+-]?\d+(?:\.\d+)?[KkMm]?)\s*%?$/
// The browser sends rows, blank ones included; past this many in one list the request is not the editor's.
const MAX_ROWS = 100

/** A typed change, stored with one trailing %: `12` and `12%` are `12%`, `+5.1K` is `+5.1K%`. Empty is no change. */
export function normalizeChange(raw: string): { ok: true; change: string | null } | { ok: false } {
  const t = raw.trim()
  if (!t) return { ok: true, change: null }
  const m = CHANGE.exec(t)
  return m ? { ok: true, change: `${m[1]}%` } : { ok: false }
}

const NAMES = { emerging: 'Emerging', decreasing: 'Decreasing', newThemes: 'New themes' } as const

/** One editor row as the browser sends it: the theme and the change as typed (blank is none). */
export type TrendRow = { theme: string; change: string | null }

/** The editor's three lists of rows, checked and bounded. A row with neither a theme nor a change is skipped; New themes
 *  carry no change. */
export function checkTrendRows(input: unknown): { ok: true; lists: SlTrendLists } | { ok: false; error: string } {
  if (typeof input !== 'object' || input === null) return { ok: false, error: 'invalid trends' }
  const i = input as Record<string, unknown>
  const lists = {} as SlTrendLists
  for (const key of ['emerging', 'decreasing', 'newThemes'] as const) {
    const raw = i[key]
    if (!Array.isArray(raw) || raw.length > MAX_ROWS) return { ok: false, error: 'invalid trends' }
    const list: SlTrend[] = []
    for (const r of raw as unknown[]) {
      if (typeof r !== 'object' || r === null) return { ok: false, error: 'invalid trends' }
      const { theme, change } = r as Record<string, unknown>
      if (typeof theme !== 'string' || !(change === null || change === undefined || typeof change === 'string')) return { ok: false, error: 'invalid trends' }
      const typed = typeof change === 'string' ? change : ''
      if (theme.includes('\u0000') || typed.includes('\u0000')) return { ok: false, error: `${NAMES[key]} holds a character that cannot be saved.` }
      const name = theme.trim()
      if (!name) {
        if (typed.trim()) return { ok: false, error: `A change in ${NAMES[key]} has no theme.` }
        continue
      }
      if (name.length > MAX_THEME) return { ok: false, error: `A theme in ${NAMES[key]} is over ${MAX_THEME} characters.` }
      if (list.some((t) => t.theme === name)) return { ok: false, error: `"${name}" is in ${NAMES[key]} twice.` }
      const c = key === 'newThemes' ? { ok: true as const, change: null } : normalizeChange(typed)
      if (!c.ok) return { ok: false, error: `The change for "${name}" in ${NAMES[key]} isn't a number. Type it like 12, -40 or 5.1K.` }
      list.push({ theme: name, change: c.change })
    }
    if (list.length > MAX_TRENDS) return { ok: false, error: `${NAMES[key]} has more than ${MAX_TRENDS} themes.` }
    lists[key] = list
  }
  return { ok: true, lists }
}

/** What a client sees: the approved lists, never a draft (R2-11), and nothing when all three are empty, so the
 *  section stays hidden ("only when staff entered them", section 9). */
export function clientTrends(t: SlTrends | null): SlTrendLists | null {
  const a = t?.approved
  if (!a) return null
  return a.emerging.length + a.decreasing.length + a.newThemes.length > 0 ? a : null
}
