import { describe, expect, it } from 'vitest'
import { coverageWarning, paidPillShown, pickPill, visiblePaidEntries } from './view'

describe('paidPillShown (spec 5, D12)', () => {
  it('staff see it whenever paidSheet is set; a client only with an approved run', () => {
    expect(paidPillShown({ paidOn: true, clientView: false, approvedRunId: null })).toBe(true)
    expect(paidPillShown({ paidOn: true, clientView: true, approvedRunId: null })).toBe(false)
    expect(paidPillShown({ paidOn: true, clientView: true, approvedRunId: 'r1' })).toBe(true)
    expect(paidPillShown({ paidOn: false, clientView: false, approvedRunId: 'r1' })).toBe(false)
  })
})

describe('pickPill', () => {
  it('opens Paid when asked and shown, and falls back to Brand when not', () => {
    expect(pickPill({ requested: 'paid', paidShown: true, brandShown: true, industryShown: true })).toBe('paid')
    expect(pickPill({ requested: 'paid', paidShown: false, brandShown: true, industryShown: true })).toBe('brand')
    expect(pickPill({ requested: 'industry', paidShown: true, brandShown: true, industryShown: true })).toBe('industry')
    expect(pickPill({ requested: 'industry', paidShown: true, brandShown: true, industryShown: false })).toBe('brand')
  })
  it('a client with no brand upload but an approved paid run lands on Paid (D12)', () => {
    expect(pickPill({ requested: 'brand', paidShown: true, brandShown: false, industryShown: false })).toBe('paid')
  })
})

describe('visiblePaidEntries (spec 8.2, D13)', () => {
  const e = (id: string) => ({ id, viewKey: 'k' }) as never
  it('drops entries drafted by another run, keeps the approved run\'s and a person\'s', () => {
    const links = new Map([['a', 'run-old'], ['b', 'run-approved']])
    expect(visiblePaidEntries([e('a'), e('b'), e('c')], links, 'run-approved').map((x: { id: string }) => x.id)).toEqual(['b', 'c'])
  })
  it('with no approved run, every drafted entry is dropped', () => {
    expect(visiblePaidEntries([e('a'), e('c')], new Map([['a', 'r']]), null).map((x: { id: string }) => x.id)).toEqual(['c'])
  })
})

describe('coverageWarning (spec 4, E2)', () => {
  it('warns when the last comment is more than 2 days before the month ends, in the zone', () => {
    expect(coverageWarning('2026-11-17T13:02:12Z', '2026-11', 'America/New_York'))
      .toBe('The sheet has comments only up to November 17. Check the sheet is complete before generating.')
    expect(coverageWarning('2026-11-29T15:00:00Z', '2026-11', 'America/New_York')).toBeNull()
    expect(coverageWarning(null, '2026-11', 'America/New_York')).toBeNull()
  })
})
