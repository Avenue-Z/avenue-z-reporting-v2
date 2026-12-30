import { describe, expect, test } from 'vitest'
import { parseTalkwalkerExport } from './export-parse'
import { buildUnownedWorkbook, buildWorkbook, TEST_OWNED_FILTER, type TestSheet, type TestWorkbookInput } from './test-workbook'
import type { SlBrandView, SlParseResult } from './types'

const topicName = 'Test Brand Topic'
const month = '2026-10'
const NORMAL_IN_NEW = "This looks like the normal brand export. Upload it on All results. If it already leaves out brand-owned results, check that the filter name in this client's setting still matches Talkwalker."
const NEW_IN_NORMAL = 'This export leaves out brand-owned results. Upload it on Without brand-owned.'
const as = (view: SlBrandView) => ({ topic: 'brand' as const, topicName, month, owned: { filter: TEST_OWNED_FILTER, view } })
const file = (overrides?: Partial<TestWorkbookInput>, noFilterOn?: string[]) => buildUnownedWorkbook({ topicName, month, overrides, noFilterOn })
const read = (bytes: Uint8Array, view: SlBrandView = 'unowned') => parseTalkwalkerExport(bytes, as(view))
const data = (r: SlParseResult) => { if (!r.ok) throw new Error(JSON.stringify(r.failed)); return r.data }
const failed = (r: SlParseResult) => { if (r.ok) throw new Error('expected a refusal'); return r.failed }
const editOverview = (fn: (rows: TestSheet['rows']) => void) => ({
  editSheets: (sheets: TestSheet[]) => sheets.map((s) => { if (s.name === 'Overview') fn(s.rows); return s }),
})
/** Talkwalker's extra handle column: everything after the name moves right, and so does the unit above the value. */
const shiftFirstCard = editOverview((rows) => {
  rows[3] = [rows[3][0], rows[3][1], rows[3][2], null, rows[3][3]]
  rows[4] = [rows[4][0], '@handle', ...rows[4].slice(1)]
})

describe('the export without brand-owned results', () => {
  test('every field, the media sheet under its other title, no owned donut', () => {
    const d = data(read(file()))
    expect(d.results).toBe(d.daily.reduce((a, x) => a + x.results, 0))
    expect(d.sentimentByMedia.map((m) => m.media)).toEqual(['Instagram', 'Reddit', 'News'])
    expect(d.uniqueAuthors).toBe(41)
    expect(d.influencers).toHaveLength(2)
    expect(d.overview).toHaveLength(4)
    expect(d).not.toHaveProperty('ownedExcluded')
  })
  test('the media sheet may also keep the usual title, but two of them are refused', () => {
    const keep = { editSheets: (s: TestSheet[]) => s.map((x) => (x.name === 'Share of Sentiment(1)' ? { ...x, rows: [['Title: Share of Sentiment'], ...x.rows.slice(1)] } : x)) }
    expect(data(read(file(keep))).sentimentByMedia).toHaveLength(3)
    const both = { editSheets: (s: TestSheet[]) => [...s, { ...s.find((x) => x.name === 'Share of Sentiment(1)')!, name: 'Extra' }] }
    expect(failed(read(file(both))).map((f) => f.rule)).toEqual(['V3'])
  })
  test('the longest three-word Themes widget; a tie is refused', () => {
    expect(data(read(file())).themes.map((t) => t.theme)).toEqual(['small red boat', 'old stone bridge', 'tall glass tower'])
    const one: [string, number, string][] = [['small red boat', 0.3, '#1FCE6E']]
    expect(failed(read(file({ themes: [one, one] })))).toEqual([{ rule: 'V3', message: "The Themes widget can't be told apart: two have the same number of themes." }])
  })
  test('a two-word Themes widget is never read, however long it is', () => {
    const list = (n: number, words: string): [string, number, string][] => Array.from({ length: n }, (_, i) => [`${words} n${i}`, 0.1, '#1FCE6E'])
    for (const twoWord of [list(3, 'red'), list(2, 'red')]) {
      expect(data(read(file({ themes: [twoWord, list(2, 'red big')] }))).themes.map((t) => t.theme)).toEqual(['red big n0', 'red big n1'])
    }
    expect(failed(read(file({ themes: [list(3, 'red')] })))).toEqual([{ rule: 'V3', message: 'The Themes widget has no three-word themes. Check it in Talkwalker and export again.' }])
  })
  test('an owned donut in the file is not read', () => {
    expect(data(read(file({ owned: [['Positive', 1], ['Neutral', 1], ['Negative', 1]] })))).not.toHaveProperty('ownedExcluded')
  })
  test.each([
    ['V4', { range: '09/01/26 - 09/30/26' }], ['V5', { filterTopic: 'Another Topic' }], ['V6', { uniqueAuthors: -1 }], ['V7', { results: 1 }],
  ] as const)('%s still holds', (rule, over) => {
    expect(failed(read(file(over as Partial<TestWorkbookInput>))).map((f) => f.rule)).toContain(rule)
  })
})

describe('V10 keeps the two files apart', () => {
  test('one sheet without the filter is named', () => {
    expect(failed(read(file(undefined, ['Unique Authors'])))).toEqual([
      { rule: 'V10', message: 'The Unique Authors widget still includes brand-owned results. Check its filters in Talkwalker and export again.' },
    ])
  })
  test('a sheet we never read is ignored', () => {
    expect(read(file()).ok).toBe(true) // "Share of Media Types" never has the filter in this workbook
  })
  test('the normal export in the new slot is refused, that reason first', () => {
    expect(failed(read(buildWorkbook({ topic: 'brand', topicName, month })))[0]).toEqual({ rule: 'V10', message: NORMAL_IN_NEW })
  })
  test('the Industry export, or another topic, in the new slot is told what it is, never to upload it on All results', () => {
    const industry = failed(read(buildWorkbook({ topic: 'industry', topicName: 'Test Industry Topic', month })))
    expect(industry.map((f) => f.message)).toContain('This is the Industry export, not the brand export.')
    const other = failed(read(buildWorkbook({ topic: 'brand', topicName: 'Another Topic', month })))
    expect(other.map((f) => f.rule)).toContain('V5')
    for (const r of [industry, other]) expect(r.map((f) => f.message)).not.toContain(NORMAL_IN_NEW)
  })
  test('the new export in the normal slot is refused, that reason first', () => {
    expect(failed(read(file(), 'all'))[0]).toEqual({ rule: 'V10', message: NEW_IN_NORMAL })
  })
  test('the normal export in the normal slot passes, with or without the setting', () => {
    const normal = buildWorkbook({ topic: 'brand', topicName, month })
    expect(read(normal, 'all')).toEqual(parseTalkwalkerExport(normal, { topic: 'brand', topicName, month }))
  })
  test('a client without the setting gets no new check', () => {
    expect(failed(parseTalkwalkerExport(file(), { topic: 'brand', topicName, month })).map((f) => f.rule)).not.toContain('V10')
  })
  test('only an exact item counts, never part of a longer name', () => {
    const longer = { editSheets: (s: TestSheet[]) => s.map((x) => ({ ...x, rows: x.rows.map((r, i) => (i === 1 ? [String(r[0]).replace(TEST_OWNED_FILTER, `${TEST_OWNED_FILTER} Archive`)] : r)) })) }
    expect(failed(read(file(longer)))[0].message).toBe(NORMAL_IN_NEW)
  })
  test('a filter renamed in Talkwalker or mistyped in the setting: both slots refuse, and the new one says to check the name', () => {
    const renamed = (view: SlBrandView) => failed(parseTalkwalkerExport(file(), { ...as(view), owned: { filter: 'Renamed Since', view } }))
    expect(renamed('unowned')).toEqual([{ rule: 'V10', message: NORMAL_IN_NEW }])
    expect(renamed('all').map((f) => f.rule)).toEqual(['V3', 'V3'])
    for (const v of ['unowned', 'all'] as const) expect(JSON.stringify(renamed(v))).not.toMatch(/Renamed Since|Made Up Owned/)
  })
  test('no message ever holds the filter name', () => {
    for (const r of [read(file(undefined, ['Results', 'Overview'])), read(file(), 'all'), read(buildWorkbook({ topic: 'brand', topicName, month }))]) {
      expect(JSON.stringify(failed(r))).not.toContain(TEST_OWNED_FILTER)
    }
  })
})

describe('Overview cards shifted by a handle column', () => {
  test.each(['unowned', 'all'] as const)('%s: the shifted card reads the same as an unshifted one', (view) => {
    const build = (o?: Partial<TestWorkbookInput>) => (view === 'unowned' ? file(o) : buildWorkbook({ topic: 'brand', topicName, month, overrides: o }))
    expect(data(read(build(shiftFirstCard), view)).overview).toEqual(data(read(build(), view)).overview)
  })
  test('a row with a label we do not know keeps today\'s read', () => {
    const renamed = editOverview((rows) => { rows[4][1] = 'Some other card' })
    expect(data(read(file(renamed))).overview![0]).toMatchObject({ label: 'Some other card', network: 'instagram', value: 12, unit: 'Results' })
  })
})
