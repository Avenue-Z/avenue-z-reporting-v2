// lib/organic-social/aeo-informed/quiet-days.test.ts
// Which days Peec has nothing for (spec docs/superpowers/specs/2026-12-28-aeo-tab-concept-rebuild.md, 4.5), on made-up days.
import { describe, expect, it } from 'vitest'
import { MAX_DAY_CHECKS, checkDays, missingDays } from './quiet-days'
import { eachDay } from './windows'
import { world } from './test-world'

const dayRows = (from: string, to: string, without: string[] = []) => eachDay({ start: from, end: to }).filter((d) => !without.includes(d)).map((date) => ({ date, visibility_total: 100 }))

describe('missingDays', () => {
  it('lists each missing day once across windows, in order, and none before the first day with data', () => {
    const rows = dayRows('2026-10-05', '2026-11-30', ['2026-11-20', '2026-11-03'])
    const windows = [{ start: '2026-11-01', end: '2026-11-30' }, { start: '2026-10-01', end: '2026-11-10' }]
    expect(missingDays(windows, rows)).toEqual(['2026-11-03', '2026-11-20'])
  })
  it('a missing day outside every window is not listed', () => {
    expect(missingDays([{ start: '2026-11-01', end: '2026-11-30' }], dayRows('2026-10-01', '2026-11-30', ['2026-10-15']))).toEqual([])
  })
  it('no data at all lists nothing: there is no first day to count from', () => {
    expect(missingDays([{ start: '2026-11-01', end: '2026-11-30' }], [])).toEqual([])
  })
})

describe('checkDays', () => {
  it('sends one untagged call per day: that day only, limit 1, no filters', async () => {
    const w = world()
    await checkDays(['2026-11-03', '2026-11-20'], w.reader)
    expect(w.calls).toEqual(['2026-11-03', '2026-11-20'].map((d) => ({ method: 'POST', path: '/reports/urls', body: { start_date: d, end_date: d, limit: 1 }, label: 'day-check' })))
  })
  it('no row is 0, a row is 1, a failed call is null, and one failure does not stop the others', async () => {
    const w = world({ untagged: { '2026-11-03': 0, '2026-11-04': 'fail' } })
    expect(await checkDays(['2026-11-03', '2026-11-04', '2026-11-05'], w.reader)).toEqual([
      { day: '2026-11-03', rows: 0 }, { day: '2026-11-04', rows: null }, { day: '2026-11-05', rows: 1 },
    ])
  })
  it('an answer in the wrong shape is a failed call', async () => {
    const reader = { get: async () => ({}), post: async () => ({ rows: [] }) }
    expect(await checkDays(['2026-11-03'], reader)).toEqual([{ day: '2026-11-03', rows: null }])
  })
  it('ten missing days are checked; eleven make no call', async () => {
    const days = eachDay({ start: '2026-11-01', end: '2026-11-11' })
    const ten = world(), eleven = world()
    expect(MAX_DAY_CHECKS).toBe(10)
    expect(await checkDays(days.slice(0, 10), ten.reader)).toHaveLength(10)
    expect(await checkDays(days, eleven.reader)).toEqual([])
    expect(eleven.calls).toEqual([])
  })
})
