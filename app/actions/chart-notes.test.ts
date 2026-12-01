import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidateTag: vi.fn(), updateTag: vi.fn() }))
// An October-shaped client: on locked months. Renaissance's config has no reportingMonths.
// vi.hoisted, because vi.mock is hoisted above every plain const in the file.
const { ON } = vi.hoisted(() => ({ ON: { id: 'client-uuid', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' } } } }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn(async () => ON) }))
vi.mock('@/lib/organic-social/chart-notes/mutations', async () => {
  const actual = await vi.importActual<typeof import('@/lib/organic-social/chart-notes/mutations')>(
    '@/lib/organic-social/chart-notes/mutations',
  )
  return {
    ...actual,
    findChartNote: vi.fn(), findOpenDraft: vi.fn(async () => undefined), insertDraft: vi.fn(async () => {}),
    updateDraft: vi.fn(async () => true), approveNote: vi.fn(async () => true),
    revokeNote: vi.fn(async () => true), softDeleteDraft: vi.fn(async () => true),
  }
})

import { auth } from '@/auth'
import { revalidateTag, updateTag } from 'next/cache'
import { getClientBySlug } from '@/lib/db/queries'
import * as m from '@/lib/organic-social/chart-notes/mutations'
import { approveChartNoteAction, deleteChartNoteDraftAction, revokeChartNoteAction, saveChartNoteAction } from './chart-notes'

// Every slug, email, id and date is invented.
const ID = 'c7d8e0a1-1111-4111-8111-111111111111'
const OTHER = 'c7d8e0a1-2222-4222-8222-222222222222'
const INPUT = { clientSlug: 'a-client', channel: 'INSTAGRAM', chart: 'followers', day: '2026-08-14', body: '  Influencer post went live  ', postIds: [11] }
const session = (value: unknown) => (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(value)
const as = (role: string, email: string | null = 'writer@avenuez.com') => session({ user: { role, email } })
const ROW = { clientId: 'client-uuid', status: 'draft', deletedAt: null, channel: 'INSTAGRAM', chart: 'followers', day: '2026-08-14' }
// What the approver was shown on the card: the draft's text and picked posts.
const SEEN = { text: 'Influencer post went live', postIds: [11] }
const FORBIDDEN = { ok: false, error: 'forbidden' }
const writes = () => [m.insertDraft, m.updateDraft, m.approveNote, m.revokeNote, m.softDeleteDraft]

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-24T15:00:00Z'))
  process.env.CHART_NOTES_APPROVERS = 'approver@avenuez.com'
})
afterEach(() => { vi.useRealTimers(); delete process.env.CHART_NOTES_APPROVERS })

test('a client role is refused by every action, even with an @avenuez.com email', async () => {
  as('CLIENT_ADMIN', 'approver@avenuez.com')
  expect(await saveChartNoteAction(INPUT)).toEqual(FORBIDDEN)
  expect(await approveChartNoteAction('a-client', ID, SEEN)).toEqual(FORBIDDEN)
  expect(await revokeChartNoteAction('a-client', ID)).toEqual(FORBIDDEN)
  expect(await deleteChartNoteDraftAction('a-client', ID)).toEqual(FORBIDDEN)
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})

test('a client not on locked months, shaped like Renaissance, is refused by every action; nothing is read or written', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  const renaissanceShaped = { id: 'another-uuid', dashSocialConfig: { brandId: 1 } }
  for (let i = 0; i < 4; i++) vi.mocked(getClientBySlug).mockResolvedValueOnce(renaissanceShaped as never)
  const NOT_ON = { ok: false, error: 'Notes are not on for this client.' }
  expect(await saveChartNoteAction(INPUT)).toEqual(NOT_ON)
  expect(await approveChartNoteAction('a-client', ID, SEEN)).toEqual(NOT_ON)
  expect(await revokeChartNoteAction('a-client', ID)).toEqual(NOT_ON)
  expect(await deleteChartNoteDraftAction('a-client', ID)).toEqual(NOT_ON)
  expect(m.findOpenDraft).not.toHaveBeenCalled()
  expect(m.findChartNote).not.toHaveBeenCalled()
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})

test('no session, or a team session with no email, is refused', async () => {
  session(null)
  expect(await saveChartNoteAction(INPUT)).toEqual(FORBIDDEN)
  as('INTERNAL_ADMIN', null)
  expect(await saveChartNoteAction(INPUT)).toEqual(FORBIDDEN)
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})

test('save: malformed or future input is refused before any read or write', async () => {
  as('INTERNAL_ANALYST')
  expect(await saveChartNoteAction({ ...INPUT, day: '2026-09-25' })).toEqual({ ok: false, error: 'That day has not happened yet.' })
  expect(await saveChartNoteAction({ ...INPUT, clientSlug: ' ' })).toEqual({ ok: false, error: 'invalid client' })
  expect(await saveChartNoteAction({ ...INPUT, postIds: [1, 2, 3] })).toEqual({ ok: false, error: 'Pick at most 2 posts.' })
  expect(getClientBySlug).not.toHaveBeenCalled()
  expect(m.findOpenDraft).not.toHaveBeenCalled()
})

test('save: an unknown client is refused', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValueOnce(undefined as never)
  expect(await saveChartNoteAction(INPUT)).toEqual({ ok: false, error: 'client not found' })
  expect(m.insertDraft).not.toHaveBeenCalled()
})

test('save: with no open draft, a trimmed draft is created by the signed-in editor, then the page refreshes', async () => {
  as('INTERNAL_ANALYST')
  expect(await saveChartNoteAction(INPUT)).toEqual({ ok: true })
  expect(m.insertDraft).toHaveBeenCalledWith({
    clientId: 'client-uuid', channel: 'INSTAGRAM', chart: 'followers', day: '2026-08-14',
    body: 'Influencer post went live', postIds: [11], by: 'writer@avenuez.com',
  })
  expect(updateTag).toHaveBeenCalledWith('db')
  expect(revalidateTag).not.toHaveBeenCalled()
})

// The outlines' other platforms: the draft is stored against the graph it was written on.
test.each(['FACEBOOK', 'LINKEDIN', 'TIKTOK'])('save: a note on a %s graph is stored for that platform', async (channel) => {
  as('INTERNAL_ANALYST')
  expect(await saveChartNoteAction({ ...INPUT, channel })).toEqual({ ok: true })
  expect(m.findOpenDraft).toHaveBeenCalledWith({ clientId: 'client-uuid', channel, chart: 'followers', day: '2026-08-14' })
  expect(m.insertDraft).toHaveBeenCalledWith(expect.objectContaining({ channel }))
})

test('save: with an open draft, that draft is edited in place', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(m.findOpenDraft).mockResolvedValueOnce({ id: ID })
  expect(await saveChartNoteAction(INPUT)).toEqual({ ok: true })
  expect(m.updateDraft).toHaveBeenCalledWith(ID, { body: 'Influencer post went live', postIds: [11], by: 'writer@avenuez.com' })
  expect(m.insertDraft).not.toHaveBeenCalled()
})

// Paul's review of #273 (C7): a draft approved or deleted between the read and the write returned a bare
// 'not found' and lost the edit. The edit is now saved as a new draft.
test('save: a draft approved or deleted between the read and the write is saved as a new draft', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(m.findOpenDraft).mockResolvedValueOnce({ id: ID } as never)
  vi.mocked(m.updateDraft).mockResolvedValueOnce(false)
  expect(await saveChartNoteAction(INPUT)).toEqual({ ok: true })
  expect(m.insertDraft).toHaveBeenCalledWith({
    clientId: 'client-uuid', channel: 'INSTAGRAM', chart: 'followers', day: '2026-08-14',
    body: 'Influencer post went live', postIds: [11], by: 'writer@avenuez.com',
  })
  expect(updateTag).toHaveBeenCalledWith('db')
  expect(revalidateTag).not.toHaveBeenCalled()
})

test('save: if another draft opened on that day meanwhile, the new draft gets the clear conflict message', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(m.findOpenDraft).mockResolvedValueOnce({ id: ID } as never)
  vi.mocked(m.updateDraft).mockResolvedValueOnce(false)
  vi.mocked(m.insertDraft).mockRejectedValueOnce({ code: '23505', constraint: 'chart_notes_one_open_draft' })
  expect(await saveChartNoteAction(INPUT)).toEqual({ ok: false, error: 'A draft is already open on this day. Reload to see it.' })
  expect(updateTag).not.toHaveBeenCalled()
  expect(revalidateTag).not.toHaveBeenCalled()
})

test('save: losing the race for the day\'s one open draft is a clear message, not a thrown error', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(m.insertDraft).mockRejectedValueOnce({ message: 'query failed', cause: { code: '23505', constraint: 'chart_notes_one_open_draft' } })
  expect(await saveChartNoteAction(INPUT)).toEqual({ ok: false, error: 'A draft is already open on this day. Reload to see it.' })
})

test('save: any other database error still surfaces', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(m.insertDraft).mockRejectedValueOnce(new Error('connection reset'))
  await expect(saveChartNoteAction(INPUT)).rejects.toThrow('connection reset')
})

test('approve: an editor who is not on the approvers list is refused', async () => {
  as('INTERNAL_ADMIN', 'writer@avenuez.com')
  expect(await approveChartNoteAction('a-client', ID, SEEN)).toEqual(FORBIDDEN)
  expect(m.approveNote).not.toHaveBeenCalled()
})

test('approve: a malformed id, another client\'s note or a deleted note is "not found"', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  expect(await approveChartNoteAction('a-client', 'nope', SEEN)).toEqual({ ok: false, error: 'not found' })
  expect(m.findChartNote).not.toHaveBeenCalled()
  vi.mocked(m.findChartNote).mockResolvedValueOnce({ ...ROW, clientId: 'someone-else' } as never)
  expect(await approveChartNoteAction('a-client', ID, SEEN)).toEqual({ ok: false, error: 'not found' })
  vi.mocked(m.findChartNote).mockResolvedValueOnce({ ...ROW, deletedAt: new Date() } as never)
  expect(await approveChartNoteAction('a-client', ID, SEEN)).toEqual({ ok: false, error: 'not found' })
  expect(m.approveNote).not.toHaveBeenCalled()
})

test('approve: a malformed "what I saw" is refused before any read', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  for (const bad of [null, { text: 1, postIds: [] }, { text: 'x', postIds: [1, 2, 3] }, { text: 'x', postIds: ['1'] }]) {
    expect(await approveChartNoteAction('a-client', ID, bad as never)).toEqual({ ok: false, error: 'not found' })
  }
  expect(m.findChartNote).not.toHaveBeenCalled()
})

test('approve: an approver approves exactly what they were shown, stamped with their email', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(m.findChartNote).mockResolvedValueOnce(ROW as never)
  expect(await approveChartNoteAction('a-client', ID, SEEN)).toEqual({ ok: true })
  expect(m.approveNote).toHaveBeenCalledWith(ID, 'approver@avenuez.com', SEEN)
  expect(updateTag).toHaveBeenCalledWith('db')
  expect(revalidateTag).not.toHaveBeenCalled()
})

test('approve: a note edited after the approver opened the page is not approved', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(m.findChartNote).mockResolvedValueOnce(ROW as never)
  vi.mocked(m.approveNote).mockResolvedValueOnce(false)
  expect(await approveChartNoteAction('a-client', ID, SEEN)).toEqual({ ok: false, error: 'This note changed since you opened the page. Reload to see it.' })
  expect(updateTag).not.toHaveBeenCalled()
  expect(revalidateTag).not.toHaveBeenCalled()
})

test('revoke: refused while another draft is open on that day, so a day never holds two', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(m.findChartNote).mockResolvedValueOnce({ ...ROW, status: 'approved' } as never)
  vi.mocked(m.findOpenDraft).mockResolvedValueOnce({ id: OTHER })
  expect(await revokeChartNoteAction('a-client', ID)).toEqual({ ok: false, error: 'A draft is already open on this day. Delete or approve it first.' })
  expect(m.revokeNote).not.toHaveBeenCalled()
})

test('revoke: an approved note returns to draft', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(m.findChartNote).mockResolvedValueOnce({ ...ROW, status: 'approved' } as never)
  expect(await revokeChartNoteAction('a-client', ID)).toEqual({ ok: true })
  expect(m.findOpenDraft).toHaveBeenCalledWith({ clientId: 'client-uuid', channel: 'INSTAGRAM', chart: 'followers', day: '2026-08-14' })
  expect(m.revokeNote).toHaveBeenCalledWith(ID)
})

test('revoke: a draft racing in between is caught by the index and reported', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(m.findChartNote).mockResolvedValueOnce({ ...ROW, status: 'approved' } as never)
  vi.mocked(m.revokeNote).mockRejectedValueOnce({ code: '23505', constraint: 'chart_notes_one_open_draft' })
  expect(await revokeChartNoteAction('a-client', ID)).toEqual({ ok: false, error: 'A draft is already open on this day. Delete or approve it first.' })
})

// Paul's second review of #273 (R1): a Revoke from a page opened before the day's note changed (a newer
// approval, or this one already revoked or deleted) matches no row. It says so instead of "not found",
// the way Approve does, and nothing is revalidated.
test('revoke: a note that is no longer the one clients see is refused as changed', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(m.findChartNote).mockResolvedValueOnce({ ...ROW, status: 'approved' } as never)
  vi.mocked(m.revokeNote).mockResolvedValueOnce(false)
  expect(await revokeChartNoteAction('a-client', ID)).toEqual({ ok: false, error: 'This note changed since you opened the page. Reload to see it.' })
  expect(updateTag).not.toHaveBeenCalled()
  expect(revalidateTag).not.toHaveBeenCalled()
})

test('delete: only a draft, soft deleted by the signed-in editor', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(m.findChartNote).mockResolvedValueOnce({ ...ROW, status: 'approved' } as never)
  expect(await deleteChartNoteDraftAction('a-client', ID)).toEqual({ ok: false, error: 'Only drafts can be deleted.' })
  vi.mocked(m.findChartNote).mockResolvedValueOnce(ROW as never)
  expect(await deleteChartNoteDraftAction('a-client', ID)).toEqual({ ok: true })
  expect(m.softDeleteDraft).toHaveBeenCalledWith(ID, 'writer@avenuez.com')
})

test('delete: a second delete of the same draft is "not found", not a false success', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(m.findChartNote).mockResolvedValueOnce(ROW as never)
  vi.mocked(m.softDeleteDraft).mockResolvedValueOnce(false)
  expect(await deleteChartNoteDraftAction('a-client', ID)).toEqual({ ok: false, error: 'not found' })
})

// Paul's review of #292: a day before the client's first reporting month is in no month the team can
// open, so a note there would be an orphan draft no view reaches.
test('save: a day before the client\'s first reporting month is refused, with nothing written', async () => {
  as('INTERNAL_ANALYST')
  expect(await saveChartNoteAction({ ...INPUT, day: '2026-07-31' })).toEqual({ ok: false, error: "That day is before this client's first reporting month." })
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
  expect(await saveChartNoteAction({ ...INPUT, day: '2026-08-01' })).toEqual({ ok: true })
})

const LIVE = { id: 'client-uuid', dashSocialConfig: { brandId: 1, chartNotes: true } }
const NOT_ON = { ok: false, error: 'Notes are not on for this client.' }

test('a live client with chartNotes on: every action works, and any past day can take a note (no first month)', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(getClientBySlug).mockResolvedValue(LIVE as never)
  vi.mocked(m.findChartNote).mockResolvedValue({ ...ROW, id: ID } as never)
  expect(await saveChartNoteAction({ ...INPUT, day: '2026-01-05' })).toEqual({ ok: true })
  expect(m.insertDraft).toHaveBeenCalledWith(expect.objectContaining({ day: '2026-01-05', clientId: 'client-uuid' }))
  expect(await approveChartNoteAction('a-client', ID, SEEN)).toEqual({ ok: true })
  expect(await revokeChartNoteAction('a-client', ID)).toEqual({ ok: true })
  expect(await deleteChartNoteDraftAction('a-client', ID)).toEqual({ ok: true })
})

test('a live client: a future day is still refused, before any write', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(getClientBySlug).mockResolvedValue(LIVE as never)
  const r = await saveChartNoteAction({ ...INPUT, day: '2026-09-25' })
  expect(r).toEqual({ ok: false, error: 'That day has not happened yet.' })
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})

test('chartNotes other than exactly true is refused by every action', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(getClientBySlug).mockResolvedValue({ id: 'client-uuid', dashSocialConfig: { brandId: 1, chartNotes: 'yes' } } as never)
  expect(await saveChartNoteAction(INPUT)).toEqual(NOT_ON)
  expect(await approveChartNoteAction('a-client', ID, SEEN)).toEqual(NOT_ON)
  expect(await revokeChartNoteAction('a-client', ID)).toEqual(NOT_ON)
  expect(await deleteChartNoteDraftAction('a-client', ID)).toEqual(NOT_ON)
})

test('locked-months rules win: a malformed reportingMonths with chartNotes true still refuses a save', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(getClientBySlug).mockResolvedValue({ id: 'client-uuid', dashSocialConfig: { brandId: 1, reportingMonths: 'broken', chartNotes: true } } as never)
  expect(await saveChartNoteAction(INPUT)).toEqual(NOT_ON)
  expect(m.insertDraft).not.toHaveBeenCalled()
})

// Notes on the YTD graphs (spec 2026-10-06-os-ytd-notes-design.md). ON's first reporting month is 2026-08; its YTD
// draws January onward from the sheet, so a YTD note may go from January 1 of 2026, never an earlier year.
const YTD = { ...INPUT, chart: 'ytd-followers', day: '2026-01-01', postIds: [] }
test('save: a YTD note in January of a locked client\'s first reporting year is saved, on its 1st, with no posts', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(ON as never)
  expect(await saveChartNoteAction(YTD)).toEqual({ ok: true })
  expect(m.insertDraft).toHaveBeenCalledWith({
    clientId: 'client-uuid', channel: 'INSTAGRAM', chart: 'ytd-followers', day: '2026-01-01',
    body: 'Influencer post went live', postIds: [], by: 'writer@avenuez.com',
  })
  expect(await saveChartNoteAction({ ...YTD, chart: 'ytd-views', day: '2026-07-01' })).toEqual({ ok: true })
})
test('save: a YTD note before January 1 of a locked client\'s first reporting year is refused, with nothing written', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(ON as never)
  expect(await saveChartNoteAction({ ...YTD, day: '2025-12-01' })).toEqual({ ok: false, error: "That month is before this client's first reporting year." })
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})
test('save: the daily first-month rule is unchanged, and a malformed reportingMonths refuses a YTD note too', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(ON as never)
  expect(await saveChartNoteAction({ ...INPUT, day: '2026-07-31' })).toEqual({ ok: false, error: "That day is before this client's first reporting month." })
  vi.mocked(getClientBySlug).mockResolvedValueOnce({ id: 'client-uuid', dashSocialConfig: { brandId: 1, reportingMonths: 'broken' } } as never)
  expect(await saveChartNoteAction(YTD)).toEqual(NOT_ON)
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})
test('save: a live client (no first month) may put a YTD note on any past month\'s 1st', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(LIVE as never)
  expect(await saveChartNoteAction({ ...YTD, day: '2025-03-01' })).toEqual({ ok: true })
  expect(m.insertDraft).toHaveBeenCalledWith(expect.objectContaining({ chart: 'ytd-followers', day: '2025-03-01' }))
})
test('revoke: a YTD note checks its own month for an open draft', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(getClientBySlug).mockResolvedValue(ON as never)
  vi.mocked(m.findChartNote).mockResolvedValue({ ...ROW, chart: 'ytd-views', day: '2026-08-01', status: 'approved' } as never)
  expect(await revokeChartNoteAction('a-client', ID)).toEqual({ ok: true })
  expect(m.findOpenDraft).toHaveBeenCalledWith({ clientId: 'client-uuid', channel: 'INSTAGRAM', chart: 'ytd-views', day: '2026-08-01' })
})

// Notes on the Social Listening graphs (plan 2026-11-24, Unit E). They branch before the Organic Social checks: their own
// key check, and the client's Social Listening tab in place of notesOn. Every other channel takes the path above unchanged.
const SL_ON = { ...ON, dashSocialConfig: { ...ON.dashSocialConfig, socialListening: { enabled: true, brandTopic: 'Made Up Brand' } }, hiddenReports: [] }
const SL = { clientSlug: 'a-client', channel: 'SOCIAL_LISTENING', chart: 'sl-b-daily', day: '2026-09-14', body: '  AMA went live  ', postIds: [] as number[] }
test('save: a Social Listening day note is stored under its own channel and chart, trimmed, with no posts', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(SL_ON as never)
  expect(await saveChartNoteAction(SL)).toEqual({ ok: true })
  expect(m.insertDraft).toHaveBeenCalledWith({
    clientId: 'client-uuid', channel: 'SOCIAL_LISTENING', chart: 'sl-b-daily', day: '2026-09-14', body: 'AMA went live', postIds: [], by: 'writer@avenuez.com',
  })
  expect(updateTag).toHaveBeenCalledWith('db')
})
test('save: a Social Listening month note sits on its 1st, from January of the first reporting year', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(SL_ON as never)
  expect(await saveChartNoteAction({ ...SL, chart: 'sl-b-ytd', day: '2026-01-01' })).toEqual({ ok: true })
  expect(await saveChartNoteAction({ ...SL, chart: 'sl-b-reddit', day: '2025-12-01' })).toEqual({ ok: false, error: "That month is before this client's first reporting year." })
  expect(await saveChartNoteAction({ ...SL, chart: 'sl-b-posneu', day: '2026-02-14' })).toEqual({ ok: false, error: 'invalid day' })
  expect(m.insertDraft).toHaveBeenCalledTimes(1)
})
test("save: a Social Listening day note before the client's first reporting month is refused, nothing read or written", async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(SL_ON as never)
  expect(await saveChartNoteAction({ ...SL, day: '2026-07-31' })).toEqual({ ok: false, error: "That day is before this client's first reporting month." })
  expect(m.findOpenDraft).not.toHaveBeenCalled()
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})
test('save: a Social Listening chart under a Dash channel, and a Dash chart under Social Listening, are refused before any read', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(SL_ON as never)
  expect(await saveChartNoteAction({ ...SL, channel: 'INSTAGRAM' })).toEqual({ ok: false, error: 'invalid chart' })
  expect(await saveChartNoteAction({ ...SL, chart: 'followers' })).toEqual({ ok: false, error: 'invalid chart' })
  expect(await saveChartNoteAction({ ...SL, chart: 'ytd-views', day: '2026-09-01' })).toEqual({ ok: false, error: 'invalid chart' })
  expect(await saveChartNoteAction({ ...SL, postIds: [11] })).toEqual({ ok: false, error: 'A note on a Social Listening graph has no posts.' })
  expect(getClientBySlug).not.toHaveBeenCalled()
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})
test('save: a client without the Social Listening tab is refused, even on locked months with notes on', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(getClientBySlug).mockResolvedValue(ON as never)
  expect(await saveChartNoteAction(SL)).toEqual({ ok: false, error: 'Social Listening is not on for this client.' })
  vi.mocked(getClientBySlug).mockResolvedValue({ ...SL_ON, hiddenReports: ['organic-social-listening'] } as never)
  expect(await saveChartNoteAction(SL)).toEqual({ ok: false, error: 'Social Listening is not on for this client.' })
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})
test('save: a client role is refused a Social Listening note too', async () => {
  as('CLIENT_ADMIN', 'approver@avenuez.com')
  expect(await saveChartNoteAction(SL)).toEqual(FORBIDDEN)
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})
test('save: a Social Listening note edits the open draft of that day, and a lost race is the clear message, logged without the text', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(SL_ON as never)
  vi.mocked(m.findOpenDraft).mockResolvedValueOnce({ id: ID } as never)
  expect(await saveChartNoteAction(SL)).toEqual({ ok: true })
  expect(m.findOpenDraft).toHaveBeenCalledWith({ clientId: 'client-uuid', channel: 'SOCIAL_LISTENING', chart: 'sl-b-daily', day: '2026-09-14' })
  expect(m.updateDraft).toHaveBeenCalledWith(ID, { body: 'AMA went live', postIds: [], by: 'writer@avenuez.com' })
  expect(m.insertDraft).not.toHaveBeenCalled()

  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.mocked(m.insertDraft).mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: '23505', constraint: 'chart_notes_one_open_draft' }))
  expect(await saveChartNoteAction(SL)).toEqual({ ok: false, error: 'A draft is already open on this day. Reload to see it.' })
  expect(warn).toHaveBeenCalledWith('[social-listening] note save refused, a draft is already open slug=a-client chart=sl-b-daily day=2026-09-14')
  expect(JSON.stringify(warn.mock.calls)).not.toContain('AMA')
  warn.mockRestore()
})
test('save: a Social Listening note whose write fails logs the client, chart and day, never the text, and still throws', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(SL_ON as never)
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(m.insertDraft).mockRejectedValueOnce(Object.assign(new Error('boom AMA went live'), { code: '08006' }))
  await expect(saveChartNoteAction(SL)).rejects.toThrow('boom')
  expect(err).toHaveBeenCalledWith('[social-listening] note save failed slug=a-client chart=sl-b-daily day=2026-09-14 code=08006')
  err.mockRestore()
})
test('save: a failed Social Listening note write logs the database code from the cause, where Drizzle puts it', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(SL_ON as never)
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(m.insertDraft).mockRejectedValueOnce(Object.assign(new Error('Failed query'), { cause: { code: '57014' } }))
  await expect(saveChartNoteAction(SL)).rejects.toThrow('Failed query')
  expect(err).toHaveBeenCalledWith('[social-listening] note save failed slug=a-client chart=sl-b-daily day=2026-09-14 code=57014')
  err.mockRestore()
})
test('approve, revoke and delete work on a Social Listening note, which checks its own day for an open draft', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(getClientBySlug).mockResolvedValue(SL_ON as never)
  vi.mocked(m.findChartNote).mockResolvedValue({ ...ROW, channel: 'SOCIAL_LISTENING', chart: 'sl-b-ytd', day: '2026-09-01', status: 'approved' } as never)
  expect(await approveChartNoteAction('a-client', ID, { text: 'AMA went live', postIds: [] })).toEqual({ ok: true })
  expect(await revokeChartNoteAction('a-client', ID)).toEqual({ ok: true })
  expect(m.findOpenDraft).toHaveBeenCalledWith({ clientId: 'client-uuid', channel: 'SOCIAL_LISTENING', chart: 'sl-b-ytd', day: '2026-09-01' })
  vi.mocked(m.findChartNote).mockResolvedValue({ ...ROW, channel: 'SOCIAL_LISTENING', chart: 'sl-b-ytd', day: '2026-09-01' } as never)
  expect(await deleteChartNoteDraftAction('a-client', ID)).toEqual({ ok: true })
})

// Notes on the AEO Informed Social graphs (feedback 2026-12-01; spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.3). They branch before
// the Organic Social checks, as Social Listening's do: their own key check, the client's AEO tab and notesOn, and the client's first Peec
// day (allTimeFrom) as the bound. Every other channel takes its path above unchanged.
const AEO_ON = {
  ...ON, peecCustomerProjectId: 'or_TEST', hiddenReports: [],
  dashSocialConfig: { ...ON.dashSocialConfig, aeoInformedSocial: { enabled: true, allTimeFrom: '2026-01-22' } },
}
const AEO = { clientSlug: 'a-client', channel: 'AEO_INFORMED', chart: 'aeo-citations-linkedin', day: '2026-09-14', body: '  Post went viral  ', postIds: [] as number[] }
test('save: an AEO note is stored under its own channel and chart, trimmed, with no posts', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(AEO_ON as never)
  expect(await saveChartNoteAction(AEO)).toEqual({ ok: true })
  expect(m.insertDraft).toHaveBeenCalledWith({
    clientId: 'client-uuid', channel: 'AEO_INFORMED', chart: 'aeo-citations-linkedin', day: '2026-09-14', body: 'Post went viral', postIds: [], by: 'writer@avenuez.com',
  })
  expect(updateTag).toHaveBeenCalledWith('db')
})
test('save: an AEO key or text that does not pass is refused before any read', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(AEO_ON as never)
  expect(await saveChartNoteAction({ ...AEO, chart: 'followers' })).toEqual({ ok: false, error: 'invalid chart' })
  expect(await saveChartNoteAction({ ...AEO, chart: 'sl-b-daily' })).toEqual({ ok: false, error: 'invalid chart' })
  expect(await saveChartNoteAction({ ...AEO, day: '2026-09-25' })).toEqual({ ok: false, error: 'That day has not happened yet.' })
  expect(await saveChartNoteAction({ ...AEO, postIds: [11] })).toEqual({ ok: false, error: 'A note on an AEO graph has no posts.' })
  expect(await saveChartNoteAction({ ...AEO, body: 'one\ntwo' })).toEqual({ ok: false, error: 'A note is one line of plain text.' })
  expect(await saveChartNoteAction({ ...AEO, channel: 'INSTAGRAM' })).toEqual({ ok: false, error: 'invalid chart' })
  expect(getClientBySlug).not.toHaveBeenCalled()
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})
test('save: a day before the client\'s first Peec day is refused, nothing read or written', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(AEO_ON as never)
  expect(await saveChartNoteAction({ ...AEO, day: '2026-01-21' })).toEqual({ ok: false, error: "That day is before this client's AEO data starts." })
  expect(m.findOpenDraft).not.toHaveBeenCalled()
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})
test('save: a client without the AEO tab is refused; one with the tab but notes off gets the notes message', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  for (const client of [ON, { ...AEO_ON, hiddenReports: ['organic-aeo-informed'] }, { ...AEO_ON, peecCustomerProjectId: null }]) {
    vi.mocked(getClientBySlug).mockResolvedValue(client as never)
    expect(await saveChartNoteAction(AEO)).toEqual({ ok: false, error: 'AEO Informed Social is not on for this client.' })
  }
  vi.mocked(getClientBySlug).mockResolvedValue({ ...AEO_ON, dashSocialConfig: { brandId: 1, aeoInformedSocial: { enabled: true, allTimeFrom: '2026-01-22' } } } as never)
  expect(await saveChartNoteAction(AEO)).toEqual({ ok: false, error: 'Notes are not on for this client.' })
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})
test('save: a client role is refused an AEO note too', async () => {
  as('CLIENT_ADMIN', 'approver@avenuez.com')
  expect(await saveChartNoteAction(AEO)).toEqual(FORBIDDEN)
  for (const w of writes()) expect(w).not.toHaveBeenCalled()
})
test('save: an AEO note edits the open draft of that day, and a lost race is the clear message, logged without the text', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(AEO_ON as never)
  vi.mocked(m.findOpenDraft).mockResolvedValueOnce({ id: ID } as never)
  expect(await saveChartNoteAction(AEO)).toEqual({ ok: true })
  expect(m.findOpenDraft).toHaveBeenCalledWith({ clientId: 'client-uuid', channel: 'AEO_INFORMED', chart: 'aeo-citations-linkedin', day: '2026-09-14' })
  expect(m.updateDraft).toHaveBeenCalledWith(ID, { body: 'Post went viral', postIds: [], by: 'writer@avenuez.com' })

  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.mocked(m.insertDraft).mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: '23505', constraint: 'chart_notes_one_open_draft' }))
  expect(await saveChartNoteAction(AEO)).toEqual({ ok: false, error: 'A draft is already open on this day. Reload to see it.' })
  expect(warn).toHaveBeenCalledWith('[aeo-informed] note save refused, a draft is already open slug=a-client chart=aeo-citations-linkedin day=2026-09-14')
  expect(JSON.stringify(warn.mock.calls)).not.toContain('viral')
  warn.mockRestore()
})
test('save: an AEO note whose write fails logs the client, chart, day and code, never the text, and still throws', async () => {
  as('INTERNAL_ANALYST')
  vi.mocked(getClientBySlug).mockResolvedValue(AEO_ON as never)
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(m.insertDraft).mockRejectedValueOnce(Object.assign(new Error('boom Post went viral'), { cause: { code: '08006' } }))
  await expect(saveChartNoteAction(AEO)).rejects.toThrow('boom')
  expect(err).toHaveBeenCalledWith('[aeo-informed] note save failed slug=a-client chart=aeo-citations-linkedin day=2026-09-14 code=08006')
  expect(JSON.stringify(err.mock.calls)).not.toContain('viral')
  err.mockRestore()
})
test('approve, revoke and delete work on an AEO note, which checks its own day for an open draft', async () => {
  as('INTERNAL_ADMIN', 'approver@avenuez.com')
  vi.mocked(getClientBySlug).mockResolvedValue(AEO_ON as never)
  vi.mocked(m.findChartNote).mockResolvedValue({ ...ROW, channel: 'AEO_INFORMED', chart: 'aeo-citations-all', day: '2026-09-14', status: 'approved' } as never)
  expect(await approveChartNoteAction('a-client', ID, { text: 'Post went viral', postIds: [] })).toEqual({ ok: true })
  expect(await revokeChartNoteAction('a-client', ID)).toEqual({ ok: true })
  expect(m.findOpenDraft).toHaveBeenCalledWith({ clientId: 'client-uuid', channel: 'AEO_INFORMED', chart: 'aeo-citations-all', day: '2026-09-14' })
  vi.mocked(m.findChartNote).mockResolvedValue({ ...ROW, channel: 'AEO_INFORMED', chart: 'aeo-citations-all', day: '2026-09-14' } as never)
  expect(await deleteChartNoteDraftAction('a-client', ID)).toEqual({ ok: true })
})
