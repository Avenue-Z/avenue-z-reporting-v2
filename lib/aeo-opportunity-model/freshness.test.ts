import { expect, it } from 'vitest'
import { staleSources, STALE_DAYS } from './freshness'

const NOW = new Date('2026-12-10T15:00:00Z')
const fresh = { peec: { endDate: '2026-12-09' }, profound: { month: '2026-11' }, ahrefs: { retrievedAt: '2026-12-03T14:00:00.000Z' } }

it('says nothing when every source is recent', () => {
  expect(STALE_DAYS).toBe(30)
  expect(staleSources(fresh, NOW)).toEqual([])
})

it('flags a Peec window that ended more than 30 days before today, and not one that ended 30 days ago', () => {
  expect(staleSources({ ...fresh, peec: { endDate: '2026-11-10' } }, NOW)).toEqual([])
  expect(staleSources({ ...fresh, peec: { endDate: '2026-11-09' } }, NOW)).toEqual([{ source: 'peec', endDate: '2026-11-09' }])
})

it('flags a Profound month older than the newest full month (the month the default scope picks)', () => {
  expect(staleSources({ ...fresh, profound: { month: '2026-10' } }, NOW)).toEqual([{ source: 'profound', month: '2026-10', newest: '2026-11' }])
  // January looks back across the year.
  expect(staleSources({ peec: { endDate: '2027-01-02' }, profound: { month: '2026-11' }, ahrefs: { retrievedAt: '2027-01-01T00:00:00.000Z' } }, new Date('2027-01-03T12:00:00Z')))
    .toEqual([{ source: 'profound', month: '2026-11', newest: '2026-12' }])
})

it('flags Ahrefs checked more than 30 days ago; Ahrefs not needed says nothing', () => {
  expect(staleSources({ ...fresh, ahrefs: { retrievedAt: '2026-11-09T14:00:00.000Z' } }, NOW)).toEqual([{ source: 'ahrefs', checkedAt: '2026-11-09T14:00:00.000Z' }])
  expect(staleSources({ ...fresh, ahrefs: { retrievedAt: null } }, NOW)).toEqual([])
})

it('lists every stale source in Peec, Profound, Ahrefs order, as Now Sports had on 2026-12-10 for Profound only', () => {
  expect(staleSources({ peec: { endDate: '2026-11-24' }, profound: { month: '2026-10' }, ahrefs: { retrievedAt: '2026-12-03T14:00:00.000Z' } }, NOW))
    .toEqual([{ source: 'profound', month: '2026-10', newest: '2026-11' }])
  expect(staleSources({ peec: { endDate: '2026-01-01' }, profound: { month: '2026-01' }, ahrefs: { retrievedAt: '2026-01-01T00:00:00.000Z' } }, NOW).map((s) => s.source))
    .toEqual(['peec', 'profound', 'ahrefs'])
})

it('an unreadable date is not guessed at: it is left out', () => {
  expect(staleSources({ peec: { endDate: 'soon' }, profound: { month: '2026-11' }, ahrefs: { retrievedAt: 'never' } }, NOW)).toEqual([])
})
