import { describe, expect, it } from 'vitest'
import { alignToFresh, isEmptySpan, bucketStart, comparisonRanges, parseGranularity, parseLevel } from './ranges'

const NOV = 'custom:2026-11-01,2026-11-30'

describe('comparisonRanges', () => {
  it('uses the equal-length period before when there is no compare', () => {
    expect(comparisonRanges(NOV, null)).toEqual({
      current: { start: '2026-11-01', end: '2026-11-30' },
      previous: { start: '2026-10-02', end: '2026-10-31' },
      previousYear: { start: '2025-11-01', end: '2025-11-30' },
    })
  })
  it('treats previous_year as no compare for the previous span', () => {
    expect(comparisonRanges(NOV, 'previous_year')).toEqual(comparisonRanges(NOV, null))
  })
  it('follows a custom compare range', () => {
    const r = comparisonRanges(NOV, 'custom:2026-09-01,2026-09-30')
    expect(r.previous).toEqual({ start: '2026-09-01', end: '2026-09-30' })
    expect(r.previousYear).toEqual({ start: '2025-11-01', end: '2025-11-30' })
  })
})

describe('level', () => {
  it('falls back to campaign for anything unknown', () => {
    expect(parseLevel(undefined)).toBe('campaign')
    expect(parseLevel('bogus')).toBe('campaign')
    expect(parseLevel('ad_set')).toBe('ad_set')
    expect(parseLevel('ad')).toBe('ad')
    expect(parseLevel('market')).toBe('market')
  })
})

describe('granularity', () => {
  it('defaults to day', () => {
    expect(parseGranularity(undefined)).toBe('day')
    expect(parseGranularity('bogus')).toBe('day')
    expect(parseGranularity('week')).toBe('week')
    expect(parseGranularity('month')).toBe('month')
  })
  it('buckets by Monday week and month', () => {
    expect(bucketStart('2026-12-03', 'week')).toBe('2026-11-30')
    expect(bucketStart('2026-12-03', 'month')).toBe('2026-12-01')
    expect(bucketStart('2026-12-03', 'day')).toBe('2026-12-03')
    expect(bucketStart('2026-11-29', 'week')).toBe('2026-11-23') // Sunday
    expect(bucketStart('2026-11-30', 'week')).toBe('2026-11-30') // Monday
  })
})

describe('alignToFresh', () => {
  const r = comparisonRanges(NOV, null)
  it('shortens all spans by the same number of days', () => {
    const a = alignToFresh(r, '2026-11-27')
    expect(a.truncated).toBe(true)
    expect(a.current.end).toBe('2026-11-27')
    expect(a.previous.end).toBe('2026-10-28')
    expect(a.previousYear.end).toBe('2025-11-27')
    expect(a.previous.start).toBe('2026-10-02')
  })
  it('leaves spans alone when fresh through the end or unknown', () => {
    expect(alignToFresh(r, '2026-12-05')).toEqual({ ...r, truncated: false })
    expect(alignToFresh(r, null)).toEqual({ ...r, truncated: false })
  })
  it('flags an empty current span when data ends before it starts', () => {
    const a = alignToFresh(r, '2026-10-20')
    expect(a.truncated).toBe(true)
    expect(a.current.end < a.current.start).toBe(true)
  })
  it('empties every span consistently when current is empty', () => {
    const a = alignToFresh(r, '2026-10-20')
    expect(isEmptySpan(a.current)).toBe(true)
    expect(isEmptySpan(a.previous)).toBe(true)
    expect(isEmptySpan(a.previousYear)).toBe(true)
  })
  it('empties a short custom compare while current stays non-empty', () => {
    const short = comparisonRanges(NOV, 'custom:2026-09-01,2026-09-05')
    const a = alignToFresh(short, '2026-11-20')
    expect(isEmptySpan(a.current)).toBe(false)
    expect(isEmptySpan(a.previous)).toBe(true)
    expect(isEmptySpan(a.previousYear)).toBe(false)
  })
})

describe('isEmptySpan', () => {
  it('is false for a one-day span and true for end before start', () => {
    expect(isEmptySpan({ start: '2026-11-01', end: '2026-11-01' })).toBe(false)
    expect(isEmptySpan({ start: '2026-11-02', end: '2026-11-01' })).toBe(true)
  })
})
