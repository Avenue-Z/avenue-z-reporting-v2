// lib/organic-social/paid-sentiment/view.ts
// What the Paid pill shows to whom (spec 2026-12-02-paid-ads-sentiment-design.md, 4, 5, 8.2, D12, D13). Pure.
import type { SlPill } from '@/lib/organic-social/social-listening/types'
import type { PaidLayout } from '@/lib/organic-social/social-listening/setting'
import { monthTitle, shortDay } from '@/lib/organic-social/reporting-months'

/** Staff see the pill whenever the client has paidSheet; a client, a preview and the PDF only with an approved run. */
export function paidPillShown(i: { paidOn: boolean; clientView: boolean; approvedRunId: string | null }): boolean {
  return i.paidOn && (!i.clientView || i.approvedRunId !== null)
}

/** The pill a render opens: the one asked for when it is shown; Paid for a client with no brand upload but an approved
 *  paid run (D12); else Brand. */
export function pickPill(i: { requested: SlPill; paidShown: boolean; brandShown: boolean; industryShown: boolean }): SlPill {
  if (i.requested === 'paid' && i.paidShown) return 'paid'
  if (!i.brandShown && i.paidShown) return 'paid'
  if (i.requested === 'industry' && i.industryShown) return 'industry'
  return 'brand'
}

/** The run link rule (D13): an entry a run drafted shows to a client only when that run is the month's approved run; an
 *  entry a person wrote (no link) always can. Dropped before the visible entry is chosen, so an older entry from the
 *  approved run still shows when a newer one came from another run (E9). */
export function visiblePaidEntries<E extends { id: string }>(entries: E[], links: Map<string, string>, approvedRunId: string | null): E[] {
  return entries.filter((e) => {
    const run = links.get(e.id)
    return run === undefined || run === approvedRunId
  })
}

/** D13 fails closed: when the run links cannot be read, a client gets no model-drafted box, only the person's p-data. */
export function paidBoxAllowed(i: { clientView: boolean; linksRead: boolean; id: string }): boolean {
  return !i.clientView || i.linksRead || i.id === 'p-data'
}

/** Whether a paid box is drawn: staff always; a client, a preview and the PDF when a client would open on an approved
 *  entry; and staff's preview only, a month clients can't open yet with an approved entry waiting, as the Brand and
 *  Industry boxes do (spec 2026-12-01-preview-unopened-month-note). Found on the dev check, 2026-12-02: the preview of
 *  November before it opened showed the approved numbers and none of the approved boxes. */
export function paidClientBoxShown(i: { clientView: boolean; previewing: boolean; clientEntry: boolean; upcoming: boolean }): boolean {
  return !i.clientView || i.clientEntry || (i.previewing && i.upcoming)
}

/** Staff's note on every entry a run other than the one on screen drafted (spec 8.2), by entry id. */
export function olderDraftNotes(entries: { id: string }[], links: Map<string, string>, shownRunId: string | null): Record<string, string> {
  return Object.fromEntries(entries.flatMap((e) => {
    const run = links.get(e.id)
    return run && run !== shownRunId ? [[e.id, 'From an older draft: another run wrote this.']] : []
  }))
}

/** The columns a section draws: a client only those with an approved box (spec section 5), staff every one. */
export function paidColumns<K extends string>(all: readonly K[], clientView: boolean, has: Record<K, boolean>): K[] {
  return all.filter((k) => !clientView || has[k])
}

/** The coverage panel's warning (E2): the newest comment in the sheet is more than 2 days before the month's last day. */
/** Staff's one line at the top of the Paid pill in preview (spec D27), in place of a note inside every card. Only for staff's
 *  preview (`previewing`: staff only, never the PDF, section.tsx) of a month clients open later (`openDay` from
 *  clientOpensOn); a real client, a client who adds the preview flag, the PDF and an open month get nothing. */
export function paidPreviewLine(i: { previewing: boolean; month: string; openDay: string | null }): string | null {
  return i.previewing && i.openDay ? `Client preview: clients see ${monthTitle(i.month)} from ${shortDay(i.openDay)}.` : null
}

/** The four tiles' titles (spec D26: "Comments", not "Ad comments"). */
export const PAID_TILE_TITLES = { comments: 'Comments', positive: 'Positive sentiment', neutral: 'Neutral sentiment', negative: 'Negative sentiment' } as const

const dayOf = (iso: string, timeZone: string) => new Intl.DateTimeFormat('en-US', { timeZone, month: 'long', day: 'numeric' }).format(new Date(iso))

/** Staff's coverage line and warning (spec 4, E2, D23). An engagement sheet gives its first and last comment day and warns
 *  when it stops early; a monthly-list sheet has no dates, so it gives the count and the tab read, and never warns. */
export function coverageLine(i: { layout: PaidLayout; month: string; count: number; firstAt: string | null; lastAt: string | null; tabs: string[]; timeZone: string }): { line: string; warn: string | null } {
  const head = `Comments in the sheet for ${monthTitle(i.month)}: ${i.count.toLocaleString('en-US')}`
  if (i.layout === 'monthly-list') return { line: `${head}${i.tabs[0] ? ` (tab "${i.tabs[0]}")` : ''}.`, warn: null }
  const span = i.firstAt && i.lastAt ? `, ${dayOf(i.firstAt, i.timeZone)} to ${dayOf(i.lastAt, i.timeZone)}` : ''
  return { line: `${head}${span}.`, warn: coverageWarning(i.lastAt, i.month, i.timeZone) }
}

export function coverageWarning(lastAt: string | null, month: string, timeZone: string): string | null {
  if (!lastAt) return null
  const [y, m] = month.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, month: 'long', day: 'numeric' }).formatToParts(new Date(lastAt))
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? lastDay)
  if (lastDay - day <= 2) return null
  const name = parts.find((p) => p.type === 'month')?.value ?? ''
  return `The sheet has comments only up to ${name} ${day}. Check the sheet is complete before generating.`
}
