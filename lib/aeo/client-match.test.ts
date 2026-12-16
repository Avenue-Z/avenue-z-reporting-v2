import { describe, expect, it } from 'vitest'
import { matchClientName } from './client-match'

describe('matchClientName (#653: one client rule for Peec and Profound)', () => {
  it('takes the literal spelling over a more visible variant', () => {
    expect(matchClientName(['  BRAND ', 'Brand'], 'Brand')).toBe('Brand')
  })
  it('takes the one case or spacing variant when there is no literal spelling', () => {
    expect(matchClientName(['Brand', 'Other'], 'brand')).toBe('Brand')
    expect(matchClientName(['Avenue  Z'], 'avenue z')).toBe('Avenue  Z')
  })
  it('leaves the client unidentified with several variants and no literal spelling', () => {
    expect(matchClientName(['Brand', 'BRAND'], 'brand')).toBeNull()
  })
  it('never matches a name that only contains the configured one', () => {
    expect(matchClientName(['Renaissance Benefits'], 'Renaissance')).toBeNull()
    expect(matchClientName(['Renaissance', 'Renaissance Benefits'], 'Renaissance')).toBe('Renaissance')
  })
  it('counts a name repeated across rows once', () => {
    expect(matchClientName(['Brand', 'Brand', 'x'], 'brand')).toBe('Brand')
  })
  it('is nobody with no configured name, or one that is only spaces', () => {
    expect(matchClientName(['Brand'], '')).toBeNull()
    expect(matchClientName(['Brand'], '   ')).toBeNull()
  })
})
