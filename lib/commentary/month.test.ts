import { expect, test } from 'vitest'
import { clientOpensNote, clientOpensOn, eligibleEntries, isOrganicSocialViewKey, monthOfEntry, pickMonthDefault, upcomingClientEntries, upcomingClientEntry, upcomingNoteLabel } from './month'
import type { CommentaryEntry } from './types'

const E = (id: string, periodStart: string, periodEnd: string, updatedAt = '2026-10-05T10:00:00.000Z'): CommentaryEntry => ({
  id, viewKey: 'organic-social:instagram', bodyHtml: '', periodStart, periodEnd, status: 'approved', updatedBy: 'w@avenuez.com', updatedAt,
  approvedBy: null, approvedAt: null, deletedAt: null, deletedBy: null,
})
const CLOCK = { today: '2026-10-20', lastCompleteUtcDay: '2026-10-19', liveDayInProgress: false }

test('an entry belongs to the month of its periodStart', () => {
  expect(monthOfEntry(E('a', '2026-08-01', '2026-09-05'))).toBe('2026-08')
})
test('membership AND the client cutoff; the team has no cutoff', () => {
  const all = [E('sep', '2026-09-01', '2026-09-30'), E('cross', '2026-09-01', '2026-10-19'), E('aug', '2026-08-01', '2026-08-31')]
  expect(eligibleEntries(all, '2026-09', '2026-09-30').map((e) => e.id)).toEqual(['sep'])
  expect(eligibleEntries(all, '2026-09', null).map((e) => e.id)).toEqual(['sep', 'cross'])
  expect(eligibleEntries(all, '2026-07', null)).toEqual([])
})
test('a whole-month entry is preferred over a newer rolling-window one', () => {
  expect(pickMonthDefault([E('roll', '2026-09-10', '2026-10-09', '2026-10-09T00:00:00.000Z'), E('whole', '2026-09-01', '2026-09-30', '2026-10-01T00:00:00.000Z')], '2026-09')?.id).toBe('whole')
  expect(pickMonthDefault([E('roll', '2026-09-10', '2026-10-09')], '2026-09')?.id).toBe('roll')
  expect(pickMonthDefault([], '2026-09')).toBeNull()
})
test('the team note says when clients will see an entry the cutoff still withholds (spec 3.9 example)', () => {
  expect(clientOpensNote(E('a', '2026-08-01', '2026-09-05'), { firstMonth: '2026-08' }, { ...CLOCK, today: '2026-09-15' })).toBe('Clients see this from Oct 12')
  expect(clientOpensNote(E('cross', '2026-09-01', '2026-10-19'), { firstMonth: '2026-08' }, CLOCK)).toBe('Clients see this from Nov 12')
  expect(clientOpensNote(E('sep', '2026-09-01', '2026-09-30'), { firstMonth: '2026-08' }, CLOCK)).toBeNull()
  expect(clientOpensNote(E('x', '2026-09-01', '2026-10-19'), null, CLOCK)).toBeNull()
  expect(clientOpensNote(E('x', '2026-09-01', '2026-10-19'), { firstMonth: '2026-08', opensOnDay: 3 }, CLOCK)).toBeNull()
})
test('only Organic Social view keys follow the month', () => {
  expect(['organic-social', 'organic-social:tiktok', 'organic-social:instagram'].map(isOrganicSocialViewKey)).toEqual([true, true, true])
  expect(['peec-ai', 'meta-ads', 'organic-socialx', 'paid-search'].map(isOrganicSocialViewKey)).toEqual([false, false, false, false])
})

// Spec 2026-12-01-preview-unopened-month-note: staff's "Preview as client" shows an approved note for a month clients
// can't open yet, labelled with the day they will. November 2026 opens Monday Dec 14 (day 12 is a Saturday).
const DEC1 = { today: '2026-12-01', lastCompleteUtcDay: '2026-11-30', liveDayInProgress: false }
const CFG = { firstMonth: '2026-08' }
const OPEN = [{ key: '2026-10' }, { key: '2026-09' }]
const D = (id: string, periodStart: string, periodEnd: string): CommentaryEntry => ({ ...E(id, periodStart, periodEnd), status: 'draft' })
const NOV = [E('whole', '2026-11-01', '2026-11-30'), E('part', '2026-11-01', '2026-11-15'), D('draft', '2026-11-01', '2026-11-30'), E('oct', '2026-10-01', '2026-10-31')]

test('clientOpensOn: the open day while it is still ahead, null on it, after it, or with a bad config', () => {
  expect(clientOpensOn('2026-11', CFG, DEC1)).toBe('2026-12-14')
  expect(clientOpensOn('2026-11', CFG, { ...DEC1, today: '2026-12-13' })).toBe('2026-12-14')
  expect(clientOpensOn('2026-11', CFG, { ...DEC1, today: '2026-12-14' })).toBeNull()
  expect(clientOpensOn('2026-11', CFG, { ...DEC1, today: '2026-12-20' })).toBeNull()
  expect(clientOpensOn('2026-11', null, DEC1)).toBeNull()
  expect(clientOpensOn('2026-11', { firstMonth: '2026-08', opensOnDay: 99 }, DEC1)).toBeNull()
})
test('the preview label names the open day', () => {
  expect(upcomingNoteLabel('2026-12-14')).toBe('Approved, clients see this from Dec 14')
})
test('upcoming entries: a month not open yet gives its approved entries, whole month first; drafts never', () => {
  expect(upcomingClientEntries(NOV, '2026-11', OPEN, CFG, DEC1).map((e) => e.id).sort()).toEqual(['part', 'whole'])
  expect(upcomingClientEntry(NOV, '2026-11', OPEN, CFG, DEC1)?.id).toBe('whole')
  expect(upcomingClientEntries([D('draft', '2026-11-01', '2026-11-30')], '2026-11', OPEN, CFG, DEC1)).toEqual([])
  expect(upcomingClientEntry([], '2026-11', OPEN, CFG, DEC1)).toBeNull()
})
test('upcoming entries: none for a month the client can already open, an aged-out month, or a bad config', () => {
  expect(upcomingClientEntries(NOV, '2026-10', OPEN, CFG, DEC1)).toEqual([])
  expect(upcomingClientEntries([E('aug', '2026-08-01', '2026-08-31')], '2026-08', OPEN, CFG, DEC1)).toEqual([])
  expect(upcomingClientEntries(NOV, '2026-11', OPEN, null, DEC1)).toEqual([])
  expect(upcomingClientEntries(NOV, '2026-11', OPEN, { firstMonth: '2026-08', opensOnDay: 99 }, DEC1)).toEqual([])
})
test('upcoming entries: the live month, and a client with no opened month yet (cutoff is the month itself)', () => {
  const nov19 = { today: '2026-11-19', lastCompleteUtcDay: '2026-11-18', liveDayInProgress: false }
  expect(upcomingClientEntry(NOV, '2026-11', OPEN, CFG, nov19)?.id).toBe('whole')
  expect(upcomingClientEntry(NOV, '2026-11', [], { firstMonth: '2026-11' }, DEC1)?.id).toBe('whole')
  // An entry running past the month's end is not this month's client entry.
  expect(upcomingClientEntries([E('cross', '2026-11-01', '2026-12-05')], '2026-11', OPEN, CFG, DEC1)).toEqual([])
})

// Spec 2026-12-06-client-months-from-design.md 4.7: no open day is promised for a month before the client start.
test('clientFromMonth: no open day is promised for a month clients will never get', () => {
  const from = { firstMonth: '2026-08', clientFromMonth: '2026-12' }
  expect(clientOpensOn('2026-11', from, DEC1)).toBeNull()
  expect(clientOpensNote(E('x', '2026-11-01', '2026-11-30'), from, DEC1)).toBeNull()
  expect(upcomingClientEntries(NOV, '2026-11', [], from, DEC1)).toEqual([])
  expect(clientOpensOn('2026-12', from, { today: '2027-01-05', lastCompleteUtcDay: '2027-01-04', liveDayInProgress: false })).toBe('2027-01-12')
  expect(clientOpensOn('2026-11', CFG, DEC1)).toBe('2026-12-14')
})

// Paul, #664 review: a client gets an entry only under the month it starts in (monthOfEntry, clientMonthEntry), so an
// entry that starts before the client start and ends after it never reaches a client, and gets no note.
test('clientFromMonth: no note for an entry that starts before the client start and ends after it', () => {
  const feb20 = { today: '2027-02-20', lastCompleteUtcDay: '2027-02-19', liveDayInProgress: false }
  const from = { firstMonth: '2026-08', clientFromMonth: '2027-02' }
  const span = E('span', '2027-01-15', '2027-02-14')
  expect(clientOpensNote(span, from, feb20)).toBeNull()
  // Without the key January is in the client's list, so clients get the entry when February opens.
  expect(clientOpensNote(span, { firstMonth: '2026-08' }, feb20)).toBe('Clients see this from Mar 12')
  // An entry starting in the start month keeps its note.
  expect(clientOpensNote(E('in', '2027-02-01', '2027-02-14'), from, feb20)).toBe('Clients see this from Mar 12')
})
