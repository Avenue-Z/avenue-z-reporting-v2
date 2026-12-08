import { describe, expect, it } from 'vitest'
import { paidSentence, paidTiles } from './numbers'

describe('paidTiles (spec 6)', () => {
  const now = { n: 200, pos: 50, neu: 70, neg: 80 }

  it('shares are whole percents of the month', () => {
    const t = paidTiles(now, null)
    expect([t.positive.value, t.neutral.value, t.negative.value]).toEqual([25, 35, 40])
    expect(t.comments).toEqual({ value: 200, change: null })
  })

  it('changes against an approved run are relative, whole, from unrounded shares', () => {
    const t = paidTiles(now, { kind: 'run', counts: { n: 100, pos: 20, neu: 35, neg: 45 } })
    expect([t.positive.change, t.neutral.change, t.negative.change]).toEqual([25, 0, -11])
    expect(t.comments.change).toBe(100)
  })

  it('against a history row the share is rounded to whole first', () => {
    const t = paidTiles({ n: 300, pos: 74, neu: 106, neg: 120 }, { kind: 'history', n: null, pos: 18, neu: 35, neg: 47 })
    // 74/300 = 24.67 -> 25; 25 / 18 - 1 = 38.9% -> 39
    expect(t.positive.change).toBe(39)
    expect(t.comments.change).toBeNull()
  })

  it('a previous zero or no previous gives no comparison, never Infinity', () => {
    const t = paidTiles(now, { kind: 'history', n: 0, pos: 0, neu: 50, neg: 50 })
    expect(t.positive.change).toBeNull()
    expect(t.comments.change).toBeNull()
  })

  it('no comments gives zero shares and no changes', () => {
    const t = paidTiles({ n: 0, pos: 0, neu: 0, neg: 0 }, { kind: 'history', n: 100, pos: 18, neu: 35, neg: 47 })
    expect([t.positive, t.neutral, t.negative]).toEqual([{ value: 0, change: null }, { value: 0, change: null }, { value: 0, change: null }])
  })
})

describe('paidSentence (spec 6)', () => {
  it('reads as the deck does, from the first and last comment days in the zone', () => {
    expect(paidSentence(1460, '2026-10-01T12:00:00Z', '2026-10-31T23:00:00Z', 'America/New_York'))
      .toBe('In an analysis of 1,460 comments from October 1 through October 31, the following sentiment and themes were identified.')
  })

  it('a partial month says so, and the day follows the zone', () => {
    expect(paidSentence(787, '2026-11-01T05:00:00Z', '2026-11-18T03:00:00Z', 'America/New_York'))
      .toBe('In an analysis of 787 comments from November 1 through November 17, the following sentiment and themes were identified.')
  })

  it('one comment is singular', () => {
    expect(paidSentence(1, '2026-11-03T12:00:00Z', '2026-11-03T12:00:00Z', 'America/New_York')).toMatch(/^In an analysis of 1 comment from November 3 through November 3,/)
  })
})
