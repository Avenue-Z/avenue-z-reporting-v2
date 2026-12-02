'use server'

import { updateTag } from 'next/cache'
import { auth } from '@/auth'
import { getClientBySlug } from '@/lib/db/queries'
import { authorizeRowForClient, canDeleteDraft, guardNotDeleted } from '@/lib/commentary/mutations'
import { noteCapabilities } from '@/lib/organic-social/chart-notes/permissions'
import { isNoteId, isSeenNote, isYtdNoteChart, todayUtc, validateNoteInput } from '@/lib/organic-social/chart-notes/validate'
import { firstOf, hasReportingMonths, parseReportingMonths } from '@/lib/organic-social/reporting-months'
import { notesOn } from '@/lib/organic-social/chart-notes/enabled'
import {
  approveNote, findChartNote, findOpenDraft, insertDraft, isOpenDraftConflict,
  revokeNote, softDeleteDraft, updateDraft, type NoteKey,
} from '@/lib/organic-social/chart-notes/mutations'
import { checkSlNoteInput, isSlMonthNoteChart, SL_NOTES_CHANNEL, slNoteEarliest, type SlNoteChart } from '@/lib/organic-social/social-listening/notes'
import { hasSocialListeningTab } from '@/lib/organic-social/social-listening/setting'
import { sqlState } from '@/lib/organic-social/social-listening/sql-state'
import { AEO_NOTES_CHANNEL, checkAeoNoteInput } from '@/lib/organic-social/aeo-tab/notes'
import { hasAeoInformedTab, parseAeoInformedSetting } from '@/lib/organic-social/aeo-tab/setting'
import type { NoteChart } from '@/lib/organic-social/annotations'
import type { DashChannel } from '@/lib/organic-social/metrics'

type Result = { ok: true } | { ok: false; error: string }

const FORBIDDEN: Result = { ok: false, error: 'forbidden' }
const NOT_FOUND: Result = { ok: false, error: 'not found' }
// Notes are on for clients on locked months (the October set) and for a live client with chartNotes switched on
// (Renaissance, PR #306). For anyone else no action here can ever write a row, whoever calls it.
const NOT_ON: Result = { ok: false, error: 'Notes are not on for this client.' }
// Approve or Revoke from a page opened before the note changed.
const CHANGED: Result = { ok: false, error: 'This note changed since you opened the page. Reload to see it.' }

/** Every action checks the role AND the email: the hide action checks only the role
 *  (app/actions/organic-social.ts:49), the Commentary actions only the email
 *  (app/actions/commentary.ts:58). A hidden control is not an authorization boundary. Not exported:
 *  a 'use server' module may only export async actions. */
async function viewer() {
  const session = await auth()
  const email = session?.user?.email ?? null
  return { email, ...noteCapabilities(session?.user?.role, email) }
}

/** Create a draft for the day, or edit the day's open draft. Always lands as a draft: editing an
 *  approved note leaves it visible to clients until the draft is approved. */
export async function saveChartNoteAction(input: {
  clientSlug: string; channel: string; chart: string; day: string; body: string; postIds: number[]
}): Promise<Result> {
  const v = await viewer()
  if (!v.canEdit) return FORBIDDEN
  if (typeof input.clientSlug !== 'string' || !input.clientSlug.trim()) return { ok: false, error: 'invalid client' }
  // A Social Listening note takes its own path before any Organic Social check (plan 2026-11-24, Unit E), so the Organic
  // Social key checks never learn its channel or charts.
  if (input.channel === SL_NOTES_CHANNEL) return saveSlNote(input, v.email!)
  // An AEO Informed Social note takes its own path too (feedback 2026-12-01), before any Organic Social check.
  if (input.channel === AEO_NOTES_CHANNEL) return saveAeoNote(input, v.email!)
  const valid = validateNoteInput(input, todayUtc())
  if (!valid.ok) return { ok: false, error: valid.error! }

  const client = await getClientBySlug(input.clientSlug)
  if (!client) return { ok: false, error: 'client not found' }
  if (!notesOn(client)) return NOT_ON
  // On locked months, a day before the client's first reporting month is in no month the team can open, so a note there
  // would be an orphan draft no view reaches (Paul's review of #292). A firstMonth too broken to read means no months at
  // all. A live client (chartNotes) has no first month: any day up to today is fine, and validateNoteInput refuses the
  // future. A YTD graph draws January onward from the sheet, never an earlier year (ytd.ts ytdSheetMonths), so a YTD
  // note's bound is January 1 of the first reporting month's year (spec 2026-10-06-os-ytd-notes-design.md).
  if (hasReportingMonths(client)) {
    const months = parseReportingMonths(client.dashSocialConfig?.reportingMonths)
    if (!months.ok) return NOT_ON
    if (isYtdNoteChart(input.chart)) {
      if (input.day < `${months.cfg.firstMonth.slice(0, 4)}-01-01`) return { ok: false, error: "That month is before this client's first reporting year." }
    } else if (input.day < firstOf(months.cfg.firstMonth)) return { ok: false, error: "That day is before this client's first reporting month." }
  }

  const key: NoteKey = { clientId: client.id, channel: input.channel as DashChannel, chart: input.chart as NoteChart, day: input.day }
  const body = input.body.trim()
  try {
    const open = await findOpenDraft(key)
    // The open draft can be approved or deleted between this read and the write. The edit is then
    // saved as a new draft rather than lost behind a bare 'not found' (Paul's review of #273, C7); if
    // yet another draft opened meanwhile, the index refuses it and the message below says so.
    if (!open || !(await updateDraft(open.id, { body, postIds: input.postIds, by: v.email! }))) {
      await insertDraft({ ...key, body, postIds: input.postIds, by: v.email! })
    }
  } catch (e) {
    // Two people (or one double click) opening a draft on the same day: the index keeps one.
    if (isOpenDraftConflict(e)) return { ok: false, error: 'A draft is already open on this day. Reload to see it.' }
    throw e
  }
  updateTag('db')
  return { ok: true }
}

const SL_OFF: Result = { ok: false, error: 'Social Listening is not on for this client.' }

/** A Social Listening note (plan 2026-11-24, Unit E): its own key check (social-listening/notes.ts), the client's Social
 *  Listening tab in place of notesOn (the tab needs locked months, setting.ts, so approve, revoke and delete, which check
 *  notesOn, hold for it too), the first reporting month as the bound, then the same draft insert or edit as above. A
 *  failed write logs the client, chart and day, never the text. Not exported: a 'use server' module exports only actions. */
async function saveSlNote(input: { clientSlug: string; channel: string; chart: string; day: string; body: string; postIds: number[] }, by: string): Promise<Result> {
  const valid = checkSlNoteInput(input, todayUtc())
  if (!valid.ok) return valid
  const chart = input.chart as SlNoteChart
  const client = await getClientBySlug(input.clientSlug)
  if (!client) return { ok: false, error: 'client not found' }
  if (!hasSocialListeningTab(client)) return SL_OFF
  const months = parseReportingMonths(client.dashSocialConfig?.reportingMonths)
  if (!months.ok) return SL_OFF
  if (input.day < slNoteEarliest(chart, months.cfg.firstMonth)) {
    return { ok: false, error: isSlMonthNoteChart(chart) ? "That month is before this client's first reporting year." : "That day is before this client's first reporting month." }
  }

  // The table's channel and chart columns are text; NoteKey names the Organic Social values only.
  const key = { clientId: client.id, channel: SL_NOTES_CHANNEL, chart, day: input.day } as unknown as NoteKey
  const body = input.body.trim()
  const where = `slug=${input.clientSlug} chart=${chart} day=${input.day}`
  try {
    const open = await findOpenDraft(key)
    if (!open || !(await updateDraft(open.id, { body, postIds: [], by }))) await insertDraft({ ...key, body, postIds: [], by })
  } catch (e) {
    if (isOpenDraftConflict(e)) {
      console.warn(`[social-listening] note save refused, a draft is already open ${where}`)
      return { ok: false, error: 'A draft is already open on this day. Reload to see it.' }
    }
    // The code from the cause too: Drizzle wraps the driver's error (sql-state.ts).
    console.error(`[social-listening] note save failed ${where} code=${sqlState(e)}`)
    throw e
  }
  updateTag('db')
  return { ok: true }
}

const AEO_OFF: Result = { ok: false, error: 'AEO Informed Social is not on for this client.' }

/** An AEO Informed Social note (feedback 2026-12-01; spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.3): its own key check
 *  (aeo-tab/notes.ts), the client's AEO tab, and notesOn, which approve, revoke and delete check (so a note can always be approved once
 *  saved); the client's first Peec day (allTimeFrom) as the bound; then the same draft insert or edit as above. A failed write logs the
 *  client, chart, day and database code, never the text. Not exported: a 'use server' module exports only actions. */
async function saveAeoNote(input: { clientSlug: string; channel: string; chart: string; day: string; body: string; postIds: number[] }, by: string): Promise<Result> {
  const valid = checkAeoNoteInput(input, todayUtc())
  if (!valid.ok) return valid
  const client = await getClientBySlug(input.clientSlug)
  if (!client) return { ok: false, error: 'client not found' }
  if (!hasAeoInformedTab(client)) return AEO_OFF
  const setting = parseAeoInformedSetting(client.dashSocialConfig?.aeoInformedSocial)
  if (setting.kind !== 'ok') return AEO_OFF
  if (!notesOn(client)) return NOT_ON
  if (input.day < setting.setting.allTimeFrom) return { ok: false, error: "That day is before this client's AEO data starts." }

  // The table's channel and chart columns are text; NoteKey names the Organic Social values only.
  const key = { clientId: client.id, channel: AEO_NOTES_CHANNEL, chart: input.chart, day: input.day } as unknown as NoteKey
  const body = input.body.trim()
  const where = `slug=${input.clientSlug} chart=${input.chart} day=${input.day}`
  try {
    const open = await findOpenDraft(key)
    if (!open || !(await updateDraft(open.id, { body, postIds: [], by }))) await insertDraft({ ...key, body, postIds: [], by })
  } catch (e) {
    if (isOpenDraftConflict(e)) {
      console.warn(`[aeo-informed] note save refused, a draft is already open ${where}`)
      return { ok: false, error: 'A draft is already open on this day. Reload to see it.' }
    }
    console.error(`[aeo-informed] note save failed ${where} code=${sqlState(e)}`)
    throw e
  }
  updateTag('db')
  return { ok: true }
}

/** Approve a note for client view. Approvers only; the row must belong to the named client and
 *  must not be deleted, and it must still hold exactly what the approver was shown (`seen`, see
 *  approveNote). An older approval of the same day stays in the table, superseded, so a revoke
 *  falls back to it, as Commentary does. */
export async function approveChartNoteAction(clientSlug: string, id: string, seen: { text: string; postIds: number[] }): Promise<Result> {
  const v = await viewer()
  if (!v.canApprove) return FORBIDDEN
  if (!isNoteId(id) || !isSeenNote(seen)) return NOT_FOUND
  const client = await getClientBySlug(clientSlug)
  if (!client) return { ok: false, error: 'client not found' }
  if (!notesOn(client)) return NOT_ON
  const row = await findChartNote(id)
  const mine = authorizeRowForClient(row, client.id)
  if (!mine.ok) return { ok: false, error: mine.error! }
  const alive = guardNotDeleted(row)
  if (!alive.ok) return { ok: false, error: alive.error! }
  if (!(await approveNote(id, v.email!, seen))) return CHANGED
  updateTag('db')
  return { ok: true }
}

/** Return an approved note to draft. Refused while another draft is open on that day, so a day
 *  never holds two; the index catches the same case if one lands in between. Refused as changed when
 *  the row is no longer the approval clients see (revokeNote). */
export async function revokeChartNoteAction(clientSlug: string, id: string): Promise<Result> {
  const v = await viewer()
  if (!v.canApprove) return FORBIDDEN
  if (!isNoteId(id)) return NOT_FOUND
  const client = await getClientBySlug(clientSlug)
  if (!client) return { ok: false, error: 'client not found' }
  if (!notesOn(client)) return NOT_ON
  const row = await findChartNote(id)
  const mine = authorizeRowForClient(row, client.id)
  if (!mine.ok) return { ok: false, error: mine.error! }
  const busy = { ok: false as const, error: 'A draft is already open on this day. Delete or approve it first.' }
  const open = await findOpenDraft({ clientId: client.id, channel: row!.channel as DashChannel, chart: row!.chart as NoteChart, day: row!.day })
  if (open && open.id !== id) return busy
  try {
    if (!(await revokeNote(id))) return CHANGED
  } catch (e) {
    if (isOpenDraftConflict(e)) return busy
    throw e
  }
  updateTag('db')
  return { ok: true }
}

/** Soft delete a draft. Any editor, like Commentary; an approved note is refused, since a client
 *  may be reading it. The deleter is taken from the session, never from the caller. */
export async function deleteChartNoteDraftAction(clientSlug: string, id: string): Promise<Result> {
  const v = await viewer()
  if (!v.canEdit) return FORBIDDEN
  if (!isNoteId(id)) return NOT_FOUND
  const client = await getClientBySlug(clientSlug)
  if (!client) return { ok: false, error: 'client not found' }
  if (!notesOn(client)) return NOT_ON
  const row = await findChartNote(id)
  const mine = authorizeRowForClient(row, client.id)
  if (!mine.ok) return { ok: false, error: mine.error! }
  const deletable = canDeleteDraft(row)
  if (!deletable.ok) return { ok: false, error: deletable.error! }
  if (!(await softDeleteDraft(id, v.email!))) return NOT_FOUND
  updateTag('db')
  return { ok: true }
}
