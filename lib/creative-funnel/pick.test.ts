import { expect, test } from 'vitest'
import { pick } from './pick'
import type { Report } from './store'

const a: Report = {
  id: '1', clientSlug: 'a', clientName: 'Client A', rangeKey: 'week', label: 'Week',
  since: '2026-12-08', until: '2026-12-14', pulledAt: new Date('2026-12-15T12:00:00Z'),
}
const month = { ...a, id: '2', rangeKey: 'month', label: 'Month' }
const b = { ...a, id: '3', clientSlug: 'b', clientName: 'Client B' }
const year = { ...b, id: '4', rangeKey: 'year', label: 'Year' }
const reports = [a, month, b, year]
const badRange = "That date range isn't here. Showing the first one."

test('returns null when there are no reports', () => {
  expect(pick([], 'a', 'week')).toBeNull()
})

test('defaults to the first report with no note', () => {
  expect(pick(reports)).toEqual({ report: a, note: null })
  expect(pick(reports, '', '')).toEqual({ report: a, note: null })
})

test('picks the requested client and range, or its first range when omitted', () => {
  expect(pick(reports, 'b', 'year')).toEqual({ report: year, note: null })
  expect(pick(reports, 'b')).toEqual({ report: b, note: null })
  expect(pick(reports, 'b', '')).toEqual({ report: b, note: null })
})

test('a range alone stays within the first client', () => {
  expect(pick(reports, undefined, 'month')).toEqual({ report: month, note: null })
  expect(pick(reports, '', 'year')).toEqual({ report: a, note: badRange })
})

test('an unknown client overrides the requested range', () => {
  expect(pick(reports, 'missing', 'month')).toEqual({ report: a, note: "That client isn't here. Showing the first one." })
})

test('an unknown range falls back within the chosen client', () => {
  expect(pick(reports, 'b', 'month')).toEqual({ report: b, note: badRange })
  expect(pick(reports, undefined, 'missing')).toEqual({ report: a, note: badRange })
})

test('only the first value of each repeated parameter counts', () => {
  expect(pick(reports, ['b', 'a'], ['year', 'week'])).toEqual({ report: year, note: null })
  expect(pick(reports, ['', 'b'], ['', 'month'])).toEqual({ report: a, note: null })
})
