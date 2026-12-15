import { expect, test } from 'vitest'
import { aeoMonthView, entryEndMonth, monthName } from './aeo-month'
import type { CommentaryCapabilities, CommentaryEntry } from './types'

const CLIENT: CommentaryCapabilities = { canEdit: false, canApprove: false }
const STAFF: CommentaryCapabilities = { canEdit: true, canApprove: false }
const APPROVER: CommentaryCapabilities = { canEdit: true, canApprove: true }

const E = (
  id: string,
  periodStart: string,
  periodEnd: string,
  o: Partial<CommentaryEntry> = {},
): CommentaryEntry => ({
  id, viewKey: 'organic-social', bodyHtml: `<p>${id}</p>`, periodStart, periodEnd, status: 'approved',
  updatedBy: 'w@avenuez.com', updatedAt: '2026-10-05T10:00:00.000Z', approvedBy: 'a@avenuez.com',
  approvedAt: '2026-10-05T10:00:00.000Z', deletedAt: null, deletedBy: null, ...o,
})
const draft = (id: string, s: string, e: string) => E(id, s, e, { status: 'draft', approvedBy: null, approvedAt: null })

const all = [
  E('jan', '2027-01-01', '2027-01-31'),
  draft('dec-draft', '2026-12-01', '2026-12-31'),
  E('nov', '2026-11-01', '2026-11-30'),
  E('sep', '2026-09-01', '2026-09-30'),
]

test('an entry belongs to the month its period ends in', () => {
  expect(entryEndMonth({ periodEnd: '2026-11-05' })).toBe('2026-11')
  expect(monthName('2026-11')).toBe('November 2026')
})
test('a month with no visible entry carries the newest earlier approved one, for a client', () => {
  expect(aeoMonthView(all, '2026-12', CLIENT)).toMatchObject({ initial: { id: 'nov' }, carriedMonth: '2026-11' })
  expect(aeoMonthView(all, '2026-12', CLIENT).entries.map((e) => e.id)).toEqual(['nov'])
  expect(aeoMonthView(all, '2026-10', CLIENT)).toMatchObject({ initial: { id: 'sep' }, carriedMonth: '2026-09' })
})
test('staff see their own draft for the month and nothing is carried', () => {
  expect(aeoMonthView(all, '2026-12', STAFF)).toMatchObject({ initial: { id: 'dec-draft' }, carriedMonth: null })
})
test('a later entry is never shown for an earlier month', () => {
  expect(aeoMonthView(all, '2026-08', STAFF)).toMatchObject({ initial: null, entries: [], carriedMonth: null })
})
test('only approved text carries', () => {
  expect(aeoMonthView([draft('d', '2026-11-01', '2026-11-30')], '2026-12', STAFF).initial).toBeNull()
})
test('an entry crossing months belongs to the month it ends in', () => {
  const cross = [E('cross', '2026-10-20', '2026-11-05')]
  expect(aeoMonthView(cross, '2026-11', CLIENT)).toMatchObject({ initial: { id: 'cross' }, carriedMonth: null })
  expect(aeoMonthView(cross, '2026-10', CLIENT).initial).toBeNull()
})
test('a whole-month entry wins over a partial one in the same month', () => {
  const rows = [E('part', '2026-11-10', '2026-11-30', { updatedAt: '2026-12-01T00:00:00.000Z', approvedAt: '2026-12-01T00:00:00.000Z' }), E('whole', '2026-11-01', '2026-11-30')]
  expect(aeoMonthView(rows, '2026-11', CLIENT).initial?.id).toBe('whole')
  expect(aeoMonthView(rows, '2026-12', CLIENT)).toMatchObject({ initial: { id: 'whole' }, carriedMonth: '2026-11' })
})
test('a deleted entry is never returned', () => {
  const rows = [E('gone', '2026-11-01', '2026-11-30', { deletedAt: '2026-12-01T00:00:00.000Z', deletedBy: 'a@avenuez.com' })]
  expect(aeoMonthView(rows, '2026-11', APPROVER)).toMatchObject({ initial: null, entries: [] })
  expect(aeoMonthView(rows, '2026-12', APPROVER)).toMatchObject({ initial: null, carriedMonth: null })
})
test('two approved versions of one month return the most recently approved, and a superseded one is not carried', () => {
  const rows = [
    E('old', '2026-11-01', '2026-11-30', { approvedAt: '2026-11-02T00:00:00.000Z' }),
    E('new', '2026-11-01', '2026-11-30', { approvedAt: '2026-11-09T00:00:00.000Z' }),
  ]
  expect(aeoMonthView(rows, '2026-11', CLIENT).initial?.id).toBe('new')
  expect(aeoMonthView(rows, '2026-12', CLIENT)).toMatchObject({ initial: { id: 'new' }, carriedMonth: '2026-11' })
})
test('a carried entry is found across a year boundary', () => {
  expect(aeoMonthView([E('dec', '2026-12-01', '2026-12-31')], '2027-01', CLIENT)).toMatchObject({ initial: { id: 'dec' }, carriedMonth: '2026-12' })
})
test('history holds the page month only, also when carrying, and is empty for a non-approver', () => {
  const rows = [E('nov', '2026-11-01', '2026-11-30'), E('nov-old', '2026-11-01', '2026-11-30', { approvedAt: '2026-11-01T00:00:00.000Z' }), draft('dec-draft', '2026-12-01', '2026-12-31')]
  const nov = aeoMonthView(rows, '2026-11', APPROVER).history
  expect(nov).toHaveLength(1)
  expect(nov[0].versions.map((v) => v.entry.id).sort()).toEqual(['nov', 'nov-old'])
  expect(aeoMonthView(rows, '2026-10', APPROVER).history).toEqual([])
  expect(aeoMonthView(rows, '2027-01', APPROVER)).toMatchObject({ carriedMonth: '2026-11', history: [] })
  expect(aeoMonthView(rows, '2026-11', STAFF).history).toEqual([])
})
