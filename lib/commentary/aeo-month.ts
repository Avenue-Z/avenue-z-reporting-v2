import { monthTitle } from '@/lib/organic-social/reporting-months'
import { pickMonthDefault } from './month'
import { historyEntries, visibleEntries } from './select'
import type { CommentaryCapabilities, CommentaryEntry, CommentaryPeriodHistory } from './types'

/** The month an entry belongs to on the AEO Overview: the month its period ends in (not monthOfEntry, which
 *  uses the start). A page's month is the month of its last day, so the two agree. */
export const entryEndMonth = (e: Pick<CommentaryEntry, 'periodEnd'>) => e.periodEnd.slice(0, 7)

export const monthName = monthTitle

/** What a box shows for `month`. The month's own visible entries come first (a draft counts for staff). With none,
 *  the newest earlier month's approved entry is carried, never a later one and never a draft, so staff and clients
 *  see the same earlier text. Entries are un-redacted: the caller redacts after picking. History is the page
 *  month's rows only, also when an earlier entry is carried. */
export function aeoMonthView(
  all: CommentaryEntry[],
  month: string,
  caps: CommentaryCapabilities,
): { entries: CommentaryEntry[]; initial: CommentaryEntry | null; carriedMonth: string | null; history: CommentaryPeriodHistory[] } {
  const own = all.filter((e) => entryEndMonth(e) === month)
  const history = historyEntries(own, caps)
  const visible = visibleEntries(own, caps)
  if (visible.length) return { entries: visible, initial: pickMonthDefault(visible, month), carriedMonth: null, history }

  const earlier = visibleEntries(all, { canEdit: false, canApprove: false }).filter((e) => entryEndMonth(e) < month)
  if (!earlier.length) return { entries: [], initial: null, carriedMonth: null, history }
  const carriedMonth = earlier.map(entryEndMonth).reduce((a, b) => (b > a ? b : a))
  const carried = pickMonthDefault(earlier.filter((e) => entryEndMonth(e) === carriedMonth), carriedMonth)
  return { entries: carried ? [carried] : [], initial: carried, carriedMonth, history }
}
