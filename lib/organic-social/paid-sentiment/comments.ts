// lib/organic-social/paid-sentiment/comments.ts
// Which comments a month holds, in what order, and each one's fingerprint (spec 2026-12-02-paid-ads-sentiment-design.md,
// D5 to D7, 3.2, 7). Pure: the same rows always give the same comments, cids and hashes.
import { createHash } from 'node:crypto'
import type { PaidComment, PaidRow } from './types'

export const REQUIRED_HEADERS = ['What they said', 'comment_at', 'is_ad_comment', 'interaction_id'] as const
/** Text longer than this is cut when sent to the model, and the comment is never an example (spec 7). */
export const MAX_TEXT = 2000

const ISO_Z = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/
const cell = (row: unknown, i: number) => String((Array.isArray(row) ? row[i] : '') ?? '').trim()

/** A tab's rows by header name in row 1 (never by column letter), or the first required header it lacks. A row without an
 *  interaction id is counted as bad and dropped. Text and time are not judged here (selectMonth does). */
export function parsePaidTab(grid: unknown[][]): { rows: PaidRow[]; bad: number } | { missing: string } {
  const header = (grid[0] ?? []).map((h) => String(h ?? '').trim())
  const at: Record<string, number> = {}
  for (const h of REQUIRED_HEADERS) {
    const i = header.indexOf(h)
    if (i < 0) return { missing: h }
    at[h] = i
  }
  const rows: PaidRow[] = []
  let bad = 0
  for (const row of grid.slice(1)) {
    const interactionId = cell(row, at.interaction_id)
    if (!interactionId) { bad++; continue }
    rows.push({ interactionId, commentAt: cell(row, at.comment_at), text: cell(row, at['What they said']), isAd: cell(row, at.is_ad_comment) === 'Yes' })
  }
  return { rows, bad }
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const HEADING = /^needed approval below$/i
/** A cell Sheets shows as an error (a pasted comment starting with =, + or - becomes a formula): never a comment (#618 item 5). */
const SHEETS_ERROR = /^#(?:ERROR!|NAME\?|REF!|VALUE!|N\/A|DIV\/0!|NUM!|NULL!|SPILL!|CALC!)$/

/** A monthly-list comment's id (spec D23). The one rule for a list run, used by finish and the labels CSV. */
export const isListComment = (interactionId: string): boolean => interactionId.startsWith('list-')
/** A run whose every comment came from a monthly-list sheet. An empty run is not one. */
export const isListRun = (cs: readonly { interactionId: string }[]): boolean => cs.length > 0 && cs.every((c) => isListComment(c.interactionId))

/** The month's first and last day at 12:00 UTC: a list comment's date and a list run's bounds (the columns are timestamps,
 *  and noon UTC is the same day in every zone the sentence is shown in). */
export function monthBounds(month: string): { firstAt: string; lastAt: string } {
  const [y, m] = month.split('-').map(Number)
  return { firstAt: `${month}-01T12:00:00Z`, lastAt: `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}T12:00:00Z` }
}

/** A monthly-list sheet's tab for the month (spec D23): "<Month> <YYYY>" if there is one, else "<Month>", else none. */
export function listTabFor(titles: Set<string>, month: string): string | null {
  const [y, m] = month.split('-').map(Number)
  const name = MONTH_NAMES[m - 1]
  if (titles.has(`${name} ${y}`)) return `${name} ${y}`
  return titles.has(name) ? name : null
}

/** A monthly-list tab's comments (spec D23): column A under the first COMMENT row (any case); every non-empty cell counts,
 *  repeats included, except the "Needed Approval Below" heading. No dates, ids or ad flag, so D5 to D7 do not apply and
 *  `selectMonth` is never used: cids follow the sheet, an id is `list-<hash>-<n>` (the n-th time that text appears), and
 *  every comment and the month's bounds sit at 12:00 UTC on the month's first and last day. */
export function parseListTab(grid: unknown[][], month: string): { comments: PaidComment[]; bad: number; firstAt: string; lastAt: string } | { missing: 'COMMENT' } {
  const start = grid.findIndex((row) => cell(row, 0).toLowerCase() === 'comment')
  if (start < 0) return { missing: 'COMMENT' }
  const { firstAt, lastAt } = monthBounds(month)
  const seen = new Map<string, number>()
  const comments: PaidComment[] = []
  let bad = 0
  for (const row of grid.slice(start + 1)) {
    const text = cell(row, 0)
    if (!text || HEADING.test(text)) continue
    if (SHEETS_ERROR.test(text)) { bad++; continue }
    const hash = textHash(text)
    const n = (seen.get(hash) ?? 0) + 1
    seen.set(hash, n)
    comments.push({ cid: comments.length + 1, interactionId: `list-${hash}-${n}`, commentAt: firstAt, text, textHash: hash, cut: text.length > MAX_TEXT })
  }
  return { comments, bad, firstAt, lastAt }
}

/** SHA-256 hex of the trimmed, NFC-normalised text: the same words always give the same hash (D17). */
export function textHash(text: string): string {
  return createHash('sha256').update(text.trim().normalize('NFC'), 'utf8').digest('hex')
}

function monthIn(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).format(new Date(iso)).slice(0, 7)
}

/** The month's comments (D5 ad comments with text, D6 the month in `timeZone`, D7 the first row per id), ordered by time
 *  then id by code unit, numbered from 1. A time that is not ISO 8601 with Z is a bad row. */
export function selectMonth(rows: PaidRow[], month: string, timeZone: string): { comments: PaidComment[]; bad: number; firstAt: string | null; lastAt: string | null } {
  const seen = new Set<string>()
  const kept: Omit<PaidComment, 'cid'>[] = []
  let bad = 0
  for (const r of rows) {
    if (seen.has(r.interactionId)) continue
    seen.add(r.interactionId)
    if (!r.isAd) continue
    const text = r.text.trim()
    if (!text) continue
    if (!ISO_Z.test(r.commentAt) || Number.isNaN(Date.parse(r.commentAt))) { bad++; continue }
    if (monthIn(r.commentAt, timeZone) !== month) continue
    kept.push({ interactionId: r.interactionId, commentAt: r.commentAt, text, textHash: textHash(text), cut: text.length > MAX_TEXT })
  }
  // ISO 8601 UTC text sorts as time; ids compare by code unit, never by locale.
  kept.sort((a, b) => (a.commentAt < b.commentAt ? -1 : a.commentAt > b.commentAt ? 1 : a.interactionId < b.interactionId ? -1 : a.interactionId > b.interactionId ? 1 : 0))
  const comments = kept.map((c, i) => ({ cid: i + 1, ...c }))
  return { comments, bad, firstAt: comments[0]?.commentAt ?? null, lastAt: comments.at(-1)?.commentAt ?? null }
}
