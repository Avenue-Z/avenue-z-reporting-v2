// Notes on the AEO Informed Social graphs (feedback 2026-12-01; spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.3). Made-up ids, days
// and text only (the repo is public).
import { describe, expect, test } from 'vitest'
import { AEO_NOTES_CHANNEL, aeoNoteChart, buildAeoChartNotes, checkAeoNoteInput, isAeoNoteChart, weekLabel } from './notes'

const OK = { channel: AEO_NOTES_CHANNEL, chart: 'aeo-citations-linkedin', day: '2026-11-10', body: '  Post went viral  ', postIds: [] }
const TODAY = '2026-11-25'

describe('the keys', () => {
  test('one note chart per graph, shared by every range; never a Dash or Social Listening value', () => {
    expect(AEO_NOTES_CHANNEL).toBe('AEO_INFORMED')
    expect(aeoNoteChart('used_as_source_all')).toBe('aeo-used-as-source')
    expect(aeoNoteChart('citations_tiktok')).toBe('aeo-citations-tiktok')
    for (const c of ['aeo-used-as-source', 'aeo-citations-all', 'aeo-citations-linkedin', 'aeo-citations-instagram', 'aeo-citations-tiktok']) expect(isAeoNoteChart(c)).toBe(true)
    for (const c of ['followers', 'ytd-views', 'sl-b-daily', 'aeo-citations-youtube', 5]) expect(isAeoNoteChart(c)).toBe(false)
  })
  test('a week reads as the axis does', () => {
    expect(weekLabel('2026-11-03')).toBe('Week of 11/3')
  })
})

describe('checkAeoNoteInput', () => {
  test('a note on a day passes', () => {
    expect(checkAeoNoteInput(OK, TODAY)).toEqual({ ok: true })
  })
  test.each([
    ['another channel', { ...OK, channel: 'SOCIAL_LISTENING' }, 'invalid channel'],
    ['a Dash chart', { ...OK, chart: 'followers' }, 'invalid chart'],
    ['a Social Listening chart', { ...OK, chart: 'sl-b-daily' }, 'invalid chart'],
    ['a day that is not a day', { ...OK, day: '2026-02-30' }, 'invalid day'],
    ['a day that is not text', { ...OK, day: 20261110 }, 'invalid day'],
    ['a day after today', { ...OK, day: '2026-11-26' }, 'That day has not happened yet.'],
    ['an empty note', { ...OK, body: '   ' }, 'A note is 1 to 80 characters.'],
    ['a note over 80 characters', { ...OK, body: 'x'.repeat(81) }, 'A note is 1 to 80 characters.'],
    ['a note with a line break', { ...OK, body: 'one\ntwo' }, 'A note is one line of plain text.'],
    ['a note with picked posts', { ...OK, postIds: [11] }, 'A note on an AEO graph has no posts.'],
    ['post ids that are not a list', { ...OK, postIds: 'x' }, 'A note on an AEO graph has no posts.'],
    ['a body that is not text', { ...OK, body: 5 }, 'invalid note'],
  ])('refuses %s', (_name, input, error) => {
    expect(checkAeoNoteInput(input, TODAY)).toEqual({ ok: false, error })
  })
})

type Row = Parameters<typeof buildAeoChartNotes>[0][number]
const row = (id: string, day: string, status: 'approved' | 'draft', body: string, chart = 'aeo-citations-linkedin'): Row => ({
  id, chart, day, body, postIds: [], status, approvedAt: status === 'approved' ? new Date('2026-11-20T00:00:00Z') : null,
  updatedAt: new Date('2026-11-20T00:00:00Z'), deletedAt: null,
})
// November MoM: 7-day buckets from Nov 1 (the last one partial).
const NOV = [{ start: '2026-11-01', end: '2026-11-07' }, { start: '2026-11-08', end: '2026-11-14' }, { start: '2026-11-15', end: '2026-11-21' }, { start: '2026-11-22', end: '2026-11-24' }]
// YTD over the same days: buckets from Jan 1, so its weeks start Oct 29, Nov 5, Nov 12, Nov 19.
const YTD = [{ start: '2026-10-29', end: '2026-11-04' }, { start: '2026-11-05', end: '2026-11-11' }, { start: '2026-11-12', end: '2026-11-18' }, { start: '2026-11-19', end: '2026-11-24' }]
const CLIENT_CAPS = { canEdit: false, canApprove: false }
const build = (rows: Row[], o: Partial<Parameters<typeof buildAeoChartNotes>[1]> = {}) =>
  buildAeoChartNotes(rows, { chart: 'aeo-citations-linkedin', weeks: NOV, caps: CLIENT_CAPS, clientSlug: 'acme', today: TODAY, allTimeFrom: '2026-01-22', ...o })

describe('buildAeoChartNotes', () => {
  test('a note shows on every range at the drawn week that holds its day', () => {
    const rows = [row('a', '2026-11-10', 'approved', 'Post went viral')]
    expect(build(rows).graphMarks).toEqual([{ week: '2026-11-08', label: '1', text: 'Post went viral' }])
    expect(build(rows, { weeks: YTD }).graphMarks).toEqual([{ week: '2026-11-05', label: '1', text: 'Post went viral' }])
    expect(build(rows).marks).toEqual([{ at: '2026-11-10', n: 1, label: 'Week of 11/8', text: 'Post went viral' }])
  })
  test('two notes in one drawn week share one mark, "1, 2", and keep a list line each', () => {
    const rows = [row('a', '2026-11-08', 'approved', 'First'), row('b', '2026-11-12', 'approved', 'Second')]
    const n = build(rows)
    expect(n.graphMarks).toEqual([{ week: '2026-11-08', label: '1, 2', text: 'First / Second' }])
    expect(n.marks.map((m) => [m.n, m.text])).toEqual([[1, 'First'], [2, 'Second']])
  })
  test('a note on a day no drawn week holds is not shown on that view', () => {
    expect(build([row('a', '2026-10-20', 'approved', 'October')]).graphMarks).toEqual([])
  })
  test('only this graph\'s notes', () => {
    expect(build([row('a', '2026-11-10', 'approved', 'x', 'aeo-citations-all')]).marks).toEqual([])
  })
  test('a viewer who cannot edit sees approved notes only, and gets no controls', () => {
    const n = build([row('d', '2026-11-10', 'draft', 'Draft text')])
    expect(n.marks).toEqual([])
    expect(n.panel).toEqual([])
    expect(n.controls).toBeUndefined()
  })
  test('an editor gets every noted day with its draft, and the form offers the drawn week starts from allTimeFrom to today', () => {
    const n = build([row('d', '2026-11-10', 'draft', 'Draft text')], { caps: { canEdit: true, canApprove: true }, today: '2026-11-16' })
    expect(n.panel.map((p) => [p.key, p.label, p.n])).toEqual([['2026-11-10', 'Week of 11/8', null]])
    expect(n.controls).toEqual({
      clientSlug: 'acme', chart: 'aeo-citations-linkedin', canApprove: true, channel: AEO_NOTES_CHANNEL, unit: 'Week',
      options: [{ key: '2026-11-01', label: 'Week of 11/1' }, { key: '2026-11-08', label: 'Week of 11/8' }, { key: '2026-11-15', label: 'Week of 11/15' }],
    })
    const early = build([], { caps: { canEdit: true, canApprove: false }, weeks: [{ start: '2026-01-01', end: '2026-01-07' }, { start: '2026-01-22', end: '2026-01-28' }] })
    expect(early.controls?.options.map((o) => o.key)).toEqual(['2026-01-22'])
  })
  test('no drawn weeks: nothing', () => {
    const n = build([row('a', '2026-11-10', 'approved', 'x')], { weeks: [] })
    expect(n.marks).toEqual([])
    expect(n.graphMarks).toEqual([])
  })
})
