import { expect, test } from 'vitest'
import { bucketKey } from '@/lib/aeo/bucket'
import type { BucketGranularity } from '@/lib/aeo/types'
import { shadeRange } from './trend-shading'

/** The bucket keys a chart over every day from `start` to `end` would have. */
function keysFor(start: string, end: string, g: BucketGranularity): string[] {
  const keys: string[] = []
  for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 86_400_000) {
    const k = bucketKey(new Date(t), g)
    if (!keys.includes(k)) keys.push(k)
  }
  return keys
}

/** Where a day boundary sits on the axis, in percent: `day` days into the bucket `key`, which is `len` days long. */
const at = (keys: string[], key: string, day: number, len: number) => ((keys.indexOf(key) + day / len) / keys.length) * 100

function expectBand(got: { left: number; width: number } | null, left: number, right: number) {
  expect(got).not.toBeNull()
  expect(got!.left).toBeCloseTo(left, 6)
  expect(got!.width).toBeCloseTo(right - left, 6)
}

const WEEKLY = keysFor('2026-01-01', '2026-11-30', 'weekly')

test('weekly: the band runs from the start of its first day to the end of its last, within their weeks', () => {
  // 25 Oct 2026 is a Sunday, day 6 of the week of Monday 19 Oct; 23 Nov is a Monday, so the band ends 1 day into its week.
  expect(WEEKLY.indexOf('2026-10-19')).toBeGreaterThan(0)
  expectBand(shadeRange(WEEKLY, 'weekly', { start: '2026-10-25', end: '2026-11-23' }),
    at(WEEKLY, '2026-10-19', 6, 7), at(WEEKLY, '2026-11-23', 1, 7))
})

test('a window wholly before the chart (same period last year) draws nothing', () => {
  expect(shadeRange(WEEKLY, 'weekly', { start: '2025-10-25', end: '2025-11-23' })).toBeNull()
})

test('a window that starts last December shades only the days it shares with the chart', () => {
  // 1 Jan 2026 is a Thursday: the chart's first week is the one starting Monday 29 Dec 2025, and the window ends 4 days into it.
  expect(WEEKLY[0]).toBe('2025-12-29')
  expectBand(shadeRange(WEEKLY, 'weekly', { start: '2025-12-02', end: '2026-01-01' }), 0, at(WEEKLY, '2025-12-29', 4, 7))
})

test('a window running past the chart stops at its right edge', () => {
  const keys = keysFor('2026-01-01', '2026-11-20', 'weekly')
  const band = shadeRange(keys, 'weekly', { start: '2026-11-10', end: '2026-12-15' })
  // 10 Nov is a Tuesday, day 1 of the week of 9 Nov.
  expectBand(band, at(keys, '2026-11-09', 1, 7), 100)
})

test('monthly and quarterly: positioned by day within the bucket', () => {
  const monthly = keysFor('2026-01-01', '2026-11-30', 'monthly')
  expectBand(shadeRange(monthly, 'monthly', { start: '2026-10-25', end: '2026-11-23' }),
    at(monthly, '2026-10', 24, 31), at(monthly, '2026-11', 23, 30))
  const quarterly = keysFor('2026-01-01', '2026-11-30', 'quarterly')
  // Q4 runs 1 Oct to 31 Dec, 92 days: 25 Oct is day 24, the end of 23 Nov is day 54.
  expectBand(shadeRange(quarterly, 'quarterly', { start: '2026-10-25', end: '2026-11-23' }),
    at(quarterly, '2026-Q4', 24, 92), at(quarterly, '2026-Q4', 54, 92))
})

// Thomas, PR #587 (comment 4775913160): at Quarterly both bands claimed the whole quarter they touched, so a period and its
// comparison in the same quarter drew identical bands and the comparison could not be seen.
test('quarterly: a period and its comparison in the same quarter draw different bands', () => {
  const quarterly = keysFor('2026-01-01', '2026-12-01', 'quarterly')
  const period = shadeRange(quarterly, 'quarterly', { start: '2026-11-02', end: '2026-12-01' })
  const comparison = shadeRange(quarterly, 'quarterly', { start: '2026-10-03', end: '2026-11-01' })
  expect(period).not.toEqual(comparison)
  expect(comparison!.left + comparison!.width).toBeCloseTo(period!.left, 6)
})

test('a gap between buckets: a day in the gap sits at the next bucket edge', () => {
  const keys = ['2026-01-05', '2026-01-19'] // the week of 12 Jan has no point
  expectBand(shadeRange(keys, 'weekly', { start: '2026-01-14', end: '2026-01-20' }), 50, at(keys, '2026-01-19', 2, 7))
})

test('an unreadable or reversed window, or no buckets, draws nothing', () => {
  expect(shadeRange(WEEKLY, 'weekly', { start: 'nope', end: '2026-11-23' })).toBeNull()
  expect(shadeRange(WEEKLY, 'weekly', { start: '2026-11-23', end: '2026-10-25' })).toBeNull()
  expect(shadeRange([], 'weekly', { start: '2026-10-25', end: '2026-11-23' })).toBeNull()
})
