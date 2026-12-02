// lib/organic-social/paid-sentiment/view.ts
// What the Paid pill shows to whom (spec 2026-12-02-paid-ads-sentiment-design.md, 4, 5, 8.2, D12, D13). Pure.
import type { SlPill } from '@/lib/organic-social/social-listening/types'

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

/** The coverage panel's warning (E2): the newest comment in the sheet is more than 2 days before the month's last day. */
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
