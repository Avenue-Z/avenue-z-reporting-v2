import { describe, expect, it } from 'vitest'
import { checkPaidHistory } from './history-entry'

// Made-up numbers only: the real ones stay in a private file.
describe('checkPaidHistory (spec 8.4)', () => {
  it('accepts whole percents that add to 99 to 101 and an optional comment count', () => {
    expect(checkPaidHistory({ pos: 20, neu: 30, neg: 50, results: 1200 })).toEqual({ ok: true, row: { pos: 20, neu: 30, neg: 50, results: 1200 } })
    expect(checkPaidHistory({ pos: 33, neu: 33, neg: 33, results: null })).toEqual({ ok: true, row: { pos: 33, neu: 33, neg: 33, results: null } })
    expect(checkPaidHistory({ pos: 34, neu: 34, neg: 33 })).toEqual({ ok: true, row: { pos: 34, neu: 34, neg: 33, results: null } })
  })
  it('lists every problem', () => {
    const r = checkPaidHistory({ pos: 20.5, neu: -1, neg: 50, results: 0, extra: 1 })
    expect(r.ok).toBe(false)
    expect((r as { errors: string[] }).errors).toEqual([
      'unknown key extra', 'pos must be a whole percent from 0 to 100', 'neu must be a whole percent from 0 to 100', 'results must be a positive whole number or null',
    ])
    expect(checkPaidHistory({ pos: 20, neu: 30, neg: 47 })).toEqual({ ok: false, errors: ['pos, neu and neg add to 97, not 99 to 101'] })
    expect(checkPaidHistory('nope')).toEqual({ ok: false, errors: ['the file is not an object'] })
  })
})
