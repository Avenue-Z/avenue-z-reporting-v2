// Commentary follows the month on screen for locked-months clients (locked months spec 3.9).
import { clientStartOf, firstOf, lastOf, opensOn, parseReportingMonths, shortDay, type Clock } from '@/lib/organic-social/reporting-months'
import { pickDefaultEntry, visibleEntries } from './select'
import type { CommentaryEntry } from './types'

export const isOrganicSocialViewKey = (viewKey: string) => viewKey === 'organic-social' || viewKey.startsWith('organic-social:')

/** The month an entry belongs to: the month containing its periodStart. */
export const monthOfEntry = (e: Pick<CommentaryEntry, 'periodStart'>) => e.periodStart.slice(0, 7)

/** The served month's entries; for a client, only those ending by the newest month they can see. */
export function eligibleEntries(entries: CommentaryEntry[], monthKey: string, clientCutoff: string | null): CommentaryEntry[] {
  return entries.filter((e) => monthOfEntry(e) === monthKey && (clientCutoff === null || e.periodEnd <= clientCutoff))
}

/** A whole-month entry wins; otherwise today's ordering. Call on UN-redacted entries. */
export function pickMonthDefault(entries: CommentaryEntry[], monthKey: string): CommentaryEntry | null {
  const whole = entries.filter((e) => e.periodStart === firstOf(monthKey) && e.periodEnd === lastOf(monthKey))
  return pickDefaultEntry(whole.length ? whole : entries)
}

/** The entry a client opens on for the served month, whoever is viewing: what monthlyCommentary picks for a client
 *  viewer (approved only, ending by the newest month a client can see). `clientMonths` is the client's month list
 *  (lockedRangeFor with a client role), newest first; a month not in it (not open yet, or aged out) has none. */
export function clientMonthEntry(all: CommentaryEntry[], monthKey: string, clientMonths: { key: string }[]): CommentaryEntry | null {
  if (!clientMonths.some((m) => m.key === monthKey)) return null
  const approved = visibleEntries(all, { canEdit: false, canApprove: false })
  return pickMonthDefault(eligibleEntries(approved, monthKey, lastOf(clientMonths[0].key)), monthKey)
}

/** The day month `monthKey` opens to clients, while that day is still ahead; null on or after it, with a bad config, or
 *  for a month before the client start (clientFromMonth), which clients never get. */
export function clientOpensOn(monthKey: string, cfgValue: unknown, clock: Clock): string | null {
  const parsed = parseReportingMonths(cfgValue)
  if (!parsed.ok || parsed.badKey) return null
  const start = clientStartOf(parsed.cfg)
  if (start !== null && monthKey < start) return null
  const open = opensOn(monthKey, parsed.cfg.opensOnDay, parsed.cfg.weekendRule)
  return clock.today < open ? open : null
}

/** Team-only note: when clients will see an entry the cutoff still withholds, or null. A client gets an entry only under
 *  the month it starts in (monthOfEntry), once the month it ends in has opened; so an entry starting before the client
 *  start (clientFromMonth) never reaches a client and gets no note, whenever its end month opens. */
export function clientOpensNote(entry: Pick<CommentaryEntry, 'periodStart' | 'periodEnd'>, cfgValue: unknown, clock: Clock): string | null {
  const parsed = parseReportingMonths(cfgValue)
  const start = parsed.ok && !parsed.badKey ? clientStartOf(parsed.cfg) : null
  if (start !== null && monthOfEntry(entry) < start) return null
  const open = clientOpensOn(entry.periodEnd.slice(0, 7), cfgValue, clock)
  return open ? `Clients see this from ${shortDay(open)}` : null
}

/** The label staff's "Preview as client" puts on a note for a month clients can't open yet. */
export const upcomingNoteLabel = (openDay: string) => `Approved, clients see this from ${shortDay(openDay)}`

/** Staff's "Preview as client" on a month clients can't open YET (spec 2026-12-01-preview-unopened-month-note): the
 *  approved entries a client will get once it opens, ending by the month's own last day. Empty when the month is already
 *  in the client's list (clientMonthEntry answers), has aged out or has a bad config (no open day ahead), or has none.
 *  Never used for a real client or the PDF. */
export function upcomingClientEntries(all: CommentaryEntry[], monthKey: string, clientMonths: { key: string }[], cfgValue: unknown, clock: Clock): CommentaryEntry[] {
  if (clientMonths.some((m) => m.key === monthKey)) return []
  if (clientOpensOn(monthKey, cfgValue, clock) === null) return []
  return eligibleEntries(visibleEntries(all, { canEdit: false, canApprove: false }), monthKey, lastOf(monthKey))
}

/** The one of upcomingClientEntries a client will open on (a whole-month entry first), or null. */
export function upcomingClientEntry(all: CommentaryEntry[], monthKey: string, clientMonths: { key: string }[], cfgValue: unknown, clock: Clock): CommentaryEntry | null {
  return pickMonthDefault(upcomingClientEntries(all, monthKey, clientMonths, cfgValue, clock), monthKey)
}
