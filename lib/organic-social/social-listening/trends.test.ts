import { describe, expect, test } from 'vitest'
import { checkTrendRows, clientTrends, MAX_TRENDS, normalizeChange } from './trends'
import type { SlTrends } from './types'

// Made-up themes only. The editor sends one row per theme with its change in its own box (Savannah's walkthrough,
// 2026-12-02), so nothing is parsed out of typed lines any more.
describe('normalizeChange', () => {
  test('a number, with or without a sign, a K or M, and the %, is stored with one %', () => {
    expect(['12', '+12', '-40', '12.5', '5.1K', '+5.1k', '2M', '12%', ' -77 % ', '+5.1K%'].map(normalizeChange)).toEqual([
      { ok: true, change: '12%' }, { ok: true, change: '+12%' }, { ok: true, change: '-40%' }, { ok: true, change: '12.5%' },
      { ok: true, change: '5.1K%' }, { ok: true, change: '+5.1k%' }, { ok: true, change: '2M%' }, { ok: true, change: '12%' },
      { ok: true, change: '-77%' }, { ok: true, change: '+5.1K%' },
    ])
  })
  test('an empty box is no change', () => {
    expect(normalizeChange('')).toEqual({ ok: true, change: null })
    expect(normalizeChange('   ')).toEqual({ ok: true, change: null })
  })
  test('anything else is refused', () => {
    for (const bad of ['abc', '12%%', '1,000', '--5', '5.', '.5', '5 K', '%']) expect(normalizeChange(bad)).toEqual({ ok: false })
  })
})

describe('checkTrendRows', () => {
  const row = (theme: string, change: string | null = null) => ({ theme, change })
  const rows = (n: number) => Array.from({ length: n }, (_, i) => row(`theme ${i}`))
  test('the three lists, trimmed, each change stored with its %', () => {
    expect(checkTrendRows({ emerging: [row(' a ', '12')], decreasing: [row('b', '-40%')], newThemes: [row('c')] })).toEqual({
      ok: true, lists: { emerging: [{ theme: 'a', change: '12%' }], decreasing: [{ theme: 'b', change: '-40%' }], newThemes: [{ theme: 'c', change: null }] },
    })
  })
  test('a row with neither a theme nor a change is skipped; a change with no theme is refused', () => {
    expect(checkTrendRows({ emerging: [row(''), row('  ', ' '), row('a')], decreasing: [], newThemes: [] })).toEqual({
      ok: true, lists: { emerging: [{ theme: 'a', change: null }], decreasing: [], newThemes: [] },
    })
    expect(checkTrendRows({ emerging: [row('', '12')], decreasing: [], newThemes: [] })).toEqual({ ok: false, error: 'A change in Emerging has no theme.' })
  })
  test('a change that is not a number is refused, naming the theme', () => {
    expect(checkTrendRows({ emerging: [], decreasing: [row('made up theme', 'lots')], newThemes: [] })).toEqual({
      ok: false, error: 'The change for "made up theme" in Decreasing isn\'t a number. Type it like 12, -40 or 5.1K.',
    })
  })
  test('new themes have no change: a change sent for one is dropped', () => {
    expect(checkTrendRows({ emerging: [], decreasing: [], newThemes: [row('c', '12')] })).toEqual({
      ok: true, lists: { emerging: [], decreasing: [], newThemes: [{ theme: 'c', change: null }] },
    })
  })
  test('the same theme twice in one list is refused (each theme is its own row on screen)', () => {
    expect(checkTrendRows({ emerging: [row('a', '1'), row(' a ', '2')], decreasing: [], newThemes: [] })).toEqual({ ok: false, error: '"a" is in Emerging twice.' })
    expect(checkTrendRows({ emerging: [row('a')], decreasing: [row('a')], newThemes: [] })).toMatchObject({ ok: true })
  })
  test('at most 25 per list, each theme at most 100 characters', () => {
    expect(MAX_TRENDS).toBe(25)
    expect(checkTrendRows({ emerging: rows(25), decreasing: [], newThemes: [] })).toMatchObject({ ok: true })
    expect(checkTrendRows({ emerging: [], decreasing: rows(26), newThemes: [] })).toEqual({ ok: false, error: 'Decreasing has more than 25 themes.' })
    expect(checkTrendRows({ emerging: [], decreasing: [], newThemes: [row('a'.repeat(101))] })).toEqual({ ok: false, error: 'A theme in New themes is over 100 characters.' })
  })
  test('anything that is not a list of rows is refused, and so is a NUL', () => {
    expect(checkTrendRows(null)).toEqual({ ok: false, error: 'invalid trends' })
    expect(checkTrendRows({ emerging: 'a +1%', decreasing: [], newThemes: [] })).toEqual({ ok: false, error: 'invalid trends' })
    expect(checkTrendRows({ emerging: [{ theme: 5, change: null }], decreasing: [], newThemes: [] })).toEqual({ ok: false, error: 'invalid trends' })
    expect(checkTrendRows({ emerging: [{ theme: 'a', change: 5 }], decreasing: [], newThemes: [] })).toEqual({ ok: false, error: 'invalid trends' })
    expect(checkTrendRows({ emerging: Array.from({ length: 1000 }, () => row('')), decreasing: [], newThemes: [] })).toEqual({ ok: false, error: 'invalid trends' })
    expect(checkTrendRows({ emerging: [row('a\u0000b')], decreasing: [], newThemes: [] })).toEqual({ ok: false, error: 'Emerging holds a character that cannot be saved.' })
  })
})

describe('clientTrends (R2-11: clients see the approved lists only)', () => {
  const lists = (theme: string) => ({ emerging: [{ theme, change: '+1%' }], decreasing: [], newThemes: [] })
  const t = (over: Partial<SlTrends>): SlTrends => ({ month: '2026-10', draft: lists('draft'), approved: null, status: 'draft', ...over })
  test('none before the first approval', () => {
    expect(clientTrends(t({}))).toBeNull()
    expect(clientTrends(null)).toBeNull()
  })
  test('the approved lists, even while a newer draft is being edited', () => {
    expect(clientTrends(t({ approved: lists('approved') }))).toEqual(lists('approved'))
    expect(clientTrends(t({ status: 'approved', draft: lists('approved'), approved: lists('approved') }))).toEqual(lists('approved'))
  })
  test('approved but all three lists empty: none, so the section stays hidden', () => {
    expect(clientTrends(t({ approved: { emerging: [], decreasing: [], newThemes: [] } }))).toBeNull()
  })
})
