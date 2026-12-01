// The last look fixes, L5 and D2 (spec docs/superpowers/specs/2026-11-26-os-final-look.md): in staff's "Preview as client" a box
// resolves its month with the real role (so it shows the same month as the parts), and shows only the entry a client gets for
// that month, the one the PDF prints (clientMonthEntry, lib/commentary/month.ts): read-only, client-safe, no history, no staff
// notes. No entry for the client means no box, as a client sees.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { CommentaryEntry } from '@/lib/commentary/types'
import { ANALYSIS_LABELS } from '@/lib/commentary/labels'
import { clientMonthEntry } from '@/lib/commentary/month'
import { toClientSafeEntry } from '@/lib/commentary/select'
import { lockedRangeFor, requestClock } from '@/lib/organic-social/locked-range'
import { firstOf, lastOf } from '@/lib/organic-social/reporting-months'

const panels = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }))
vi.mock('./commentary-panel', () => ({
  CommentaryPanel: (props: Record<string, unknown>) => { panels.props.push(props); return null },
}))
const q = vi.hoisted(() => ({ rows: [] as unknown[] }))
vi.mock('@/lib/db/queries', () => ({ getCommentaryForView: async () => q.rows }))

const CLIENT = { id: 'c1', slug: 'acme', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' } } }
const STAFF = { role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' }
const VIEW = 'organic-social:instagram' as const

function entry(id: string, month: string, status: 'approved' | 'draft'): CommentaryEntry {
  return {
    id, viewKey: VIEW, bodyHtml: `<p>${id}</p>`, periodStart: firstOf(month), periodEnd: lastOf(month), status,
    updatedBy: 'staff@avenuez.com', updatedAt: '2026-11-02T00:00:00.000Z', approvedBy: status === 'approved' ? 'staff@avenuez.com' : null,
    approvedAt: status === 'approved' ? '2026-11-03T00:00:00.000Z' : null, deletedAt: null, deletedBy: null,
  }
}
async function box(requestedRange: string, preview: boolean) {
  const { monthlyCommentary } = await import('./monthly')
  const el = await monthlyCommentary({ client: CLIENT, role: STAFF.role, email: STAFF.email, viewKey: VIEW, requestedRange, labels: ANALYSIS_LABELS, ...(preview ? { preview: true } : {}) })
  if (el) render(el)
  return el
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-19T15:00:00Z'))
  vi.stubEnv('COMMENTARY_APPROVERS', STAFF.email)
  panels.props = []
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

describe('a box in staff\'s preview', () => {
  test('a month the client can open: the staff month, and only the entry the client gets, read-only and client-safe', async () => {
    const clientMonths = lockedRangeFor(CLIENT, 'CLIENT_VIEWER', undefined, requestClock())!.months
    const month = clientMonths[0].key
    const range = `custom:${firstOf(month)},${lastOf(month)}`
    q.rows = [entry('ok', month, 'approved'), entry('draft', month, 'draft')]
    const expected = clientMonthEntry(q.rows as CommentaryEntry[], month, clientMonths)!
    expect(expected.id).toBe('ok')
    await box(range, true)
    expect(panels.props).toHaveLength(1)
    const p = panels.props[0]
    expect(p.entries).toEqual([toClientSafeEntry(expected)])
    expect([p.initialId, p.clientEntryId]).toEqual(['ok', 'ok'])
    expect(p.capabilities).toEqual({ canEdit: false, canApprove: false })
    expect(p.history).toEqual([])
    expect(p.entryNotes).toBeUndefined()
    expect(p.defaultPeriod).toEqual({ start: firstOf(month), end: lastOf(month) })
  })

  test('the same month for staff without the preview still gets the editor\'s view (unchanged)', async () => {
    const month = lockedRangeFor(CLIENT, 'CLIENT_VIEWER', undefined, requestClock())!.months[0].key
    q.rows = [entry('ok', month, 'approved'), entry('draft', month, 'draft')]
    await box(`custom:${firstOf(month)},${lastOf(month)}`, false)
    expect((panels.props[0].capabilities as { canEdit: boolean }).canEdit).toBe(true)
    expect((panels.props[0].entries as unknown[]).length).toBe(2)
  })

  test('the live month (2026-11-19): staff still get that month (same as the parts), and the approved note with the day clients see it', async () => {
    const staffMonth = lockedRangeFor(CLIENT, STAFF.role, 'custom:2026-11-01,2026-11-18', requestClock())!.month!.key
    const clientKeys = lockedRangeFor(CLIENT, 'CLIENT_VIEWER', undefined, requestClock())!.months.map((m) => m.key)
    expect(clientKeys).not.toContain(staffMonth)
    q.rows = [entry('nov', staffMonth, 'approved')]
    await box('custom:2026-11-01,2026-11-18', true)
    expect(panels.props).toHaveLength(1)
    expect(panels.props[0].entryNotes).toEqual({ nov: 'Approved, clients see this from Dec 14' })
    expect(panels.props[0].clientEntryId).toBeNull()
  })
})

// Paul's review of #544 (issue #546). A client can have several approved entries for one month (a part-month and the
// whole month); a real client gets all of them, and the panel shows its period picker when there is more than one.
describe('a month with more than one approved entry for the client', () => {
  const CLIENT_USER = { role: 'CLIENT_VIEWER', email: 'c@client.test' }
  const midOf = (month: string) => `${month}-15`
  async function propsFor(user: { role: string; email: string }, range: string, preview: boolean) {
    const { monthlyCommentary } = await import('./monthly')
    panels.props = []
    const el = await monthlyCommentary({ client: CLIENT, role: user.role, email: user.email, viewKey: VIEW, requestedRange: range, labels: ANALYSIS_LABELS, ...(preview ? { preview: true } : {}) })
    if (el) render(el)
    expect(panels.props).toHaveLength(1)
    return panels.props[0]
  }
  function rowsFor(month: string): CommentaryEntry[] {
    return [entry('whole', month, 'approved'), { ...entry('half', month, 'approved'), periodEnd: midOf(month) }, entry('draft', month, 'draft')]
  }

  test('staff previewing get exactly what a client gets: every approved entry, opening on the same one', async () => {
    const month = lockedRangeFor(CLIENT, 'CLIENT_VIEWER', undefined, requestClock())!.months[0].key
    const range = `custom:${firstOf(month)},${lastOf(month)}`
    q.rows = rowsFor(month)
    const client = await propsFor(CLIENT_USER, range, false)
    expect((client.entries as CommentaryEntry[]).map((e) => e.id).sort()).toEqual(['half', 'whole'])
    const preview = await propsFor(STAFF, range, true)
    expect(preview).toEqual(client)
    expect(preview.initialId).toBe('whole')
  })

  test('a client who opens a preview link sees exactly what they see without it', async () => {
    const month = lockedRangeFor(CLIENT, 'CLIENT_VIEWER', undefined, requestClock())!.months[0].key
    const range = `custom:${firstOf(month)},${lastOf(month)}`
    q.rows = rowsFor(month)
    const plain = await propsFor(CLIENT_USER, range, false)
    const flagged = await propsFor(CLIENT_USER, range, true)
    // Key for key, not only value for value: the client must take the client path itself, not the staff preview path
    // that happens to produce the same values today.
    expect(flagged).toStrictEqual(plain)
    expect((flagged.entries as unknown[]).length).toBe(2)
  })
})

// Spec 2026-12-01-preview-unopened-month-note. On 2026-12-01 November is finished but opens to clients on Monday
// Dec 14 (day 12 is a Saturday). Preview shows the approved note it will get, read-only, labelled; the PDF still prints
// none (clientEntryId null), and drafts, aged-out months and a bad config still show no box.
describe('a finished month clients can\'t open yet, in staff\'s preview', () => {
  const NOV = 'custom:2026-11-01,2026-11-30'
  async function at(day: string, client: typeof CLIENT, rows: CommentaryEntry[], range = NOV, user = STAFF, preview = true) {
    vi.setSystemTime(new Date(`${day}T15:00:00Z`))
    q.rows = rows
    panels.props = []
    const { monthlyCommentary } = await import('./monthly')
    const el = await monthlyCommentary({ client, role: user.role, email: user.email, viewKey: VIEW, requestedRange: range, labels: ANALYSIS_LABELS, ...(preview ? { preview: true } : {}) })
    if (el) render(el)
    return el
  }

  test('the approved note, read-only and client-safe, labelled with the open day; the PDF entry stays none', async () => {
    const nov = entry('nov', '2026-11', 'approved')
    await at('2026-12-01', CLIENT, [nov, entry('draft', '2026-11', 'draft')])
    expect(panels.props).toHaveLength(1)
    const p = panels.props[0]
    expect(p.entries).toEqual([toClientSafeEntry(nov)])
    expect(p.initialId).toBe('nov')
    expect(p.clientEntryId).toBeNull()
    expect(p.capabilities).toEqual({ canEdit: false, canApprove: false })
    expect(p.history).toEqual([])
    expect(p.entryNotes).toEqual({ nov: 'Approved, clients see this from Dec 14' })
    expect(p.defaultPeriod).toEqual({ start: '2026-11-01', end: '2026-11-30' })
    expect(p.key).toBeUndefined() // React keeps `key` off props; the month key is still set on the element
  })

  test('the day before the open day, the label; on the open day, the client path with no label', async () => {
    await at('2026-12-13', CLIENT, [entry('nov', '2026-11', 'approved')])
    expect(panels.props[0].entryNotes).toEqual({ nov: 'Approved, clients see this from Dec 14' })
    await at('2026-12-14', CLIENT, [entry('nov', '2026-11', 'approved')])
    expect(panels.props).toHaveLength(1)
    expect(panels.props[0].entryNotes).toBeUndefined()
    expect(panels.props[0].clientEntryId).toBe('nov')
  })

  test('drafts only: no box', async () => {
    expect(await at('2026-12-01', CLIENT, [entry('draft', '2026-11', 'draft')])).toBeNull()
    expect(panels.props).toHaveLength(0)
  })

  test('a part-month and a whole-month note: both listed, opening on the whole month, both labelled', async () => {
    const whole = entry('whole', '2026-11', 'approved')
    const half = { ...entry('half', '2026-11', 'approved'), periodEnd: '2026-11-15' }
    await at('2026-12-01', CLIENT, [half, whole])
    const p = panels.props[0]
    expect((p.entries as CommentaryEntry[]).map((e) => e.id).sort()).toEqual(['half', 'whole'])
    expect(p.initialId).toBe('whole')
    expect(p.entryNotes).toEqual({ whole: 'Approved, clients see this from Dec 14', half: 'Approved, clients see this from Dec 14' })
  })

  test('an aged-out month ("No longer shown to clients") with an approved note: no box', async () => {
    const capped = { ...CLIENT, dashSocialConfig: { ...CLIENT.dashSocialConfig, reportingMonths: { firstMonth: '2026-08', clientMonths: 2 } } }
    expect(await at('2026-12-01', capped, [entry('aug', '2026-08', 'approved')], 'custom:2026-08-01,2026-08-31')).toBeNull()
  })

  test('a bad optional setting (clients get no months, staff still do): no box', async () => {
    const bad = { ...CLIENT, dashSocialConfig: { ...CLIENT.dashSocialConfig, reportingMonths: { firstMonth: '2026-08', opensOnDay: 99 } } }
    expect(await at('2026-12-01', bad, [entry('nov', '2026-11', 'approved')])).toBeNull()
  })

  test('a client whose first month has not opened yet: the note and the label, no crash', async () => {
    const fresh = { ...CLIENT, dashSocialConfig: { ...CLIENT.dashSocialConfig, reportingMonths: { firstMonth: '2026-11' } } }
    await at('2026-12-01', fresh, [entry('nov', '2026-11', 'approved')])
    expect(panels.props[0].entryNotes).toEqual({ nov: 'Approved, clients see this from Dec 14' })
  })

  test('a client carrying the preview flag sees exactly what they see without it', async () => {
    const CLIENT_USER = { role: 'CLIENT_VIEWER', email: 'c@client.test' }
    const rows = [entry('nov', '2026-11', 'approved'), entry('oct', '2026-10', 'approved')]
    await at('2026-12-01', CLIENT, rows, NOV, CLIENT_USER, false)
    const plain = panels.props.slice()
    await at('2026-12-01', CLIENT, rows, NOV, CLIENT_USER, true)
    expect(panels.props).toStrictEqual(plain)
    expect(plain).toHaveLength(1)
    expect(plain[0].entryNotes).toBeUndefined()
    expect(plain[0].clientEntryId).toBe('oct')
  })
})
