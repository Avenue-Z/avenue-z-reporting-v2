import { describe, expect, test } from 'vitest'
import { awShadowCompare } from './shadow-prior'

describe('awShadowCompare (#643 review, finding 1)', () => {
  test("Renaissance's default range: its prior (Dec 31..Mar 31) starts before the Feb 27 floor, so no prior", () => {
    expect(awShadowCompare('2026-04-01,2026-06-30', '2026-02-27')).toBeNull()
  })

  test('a range starting on the floor has no prior', () => {
    expect(awShadowCompare('2026-02-27,2026-04-30', '2026-02-27')).toBeNull()
    expect(awShadowCompare('2026-04-01,2026-06-30', '2026-04-01')).toBeNull()
  })

  test('a prior that starts on the floor is asked for', () => {
    // 2026-02-27..2026-04-30 is 63 days; the 63 days after it start on 2026-05-01.
    expect(awShadowCompare('2026-05-01,2026-07-02', '2026-02-27')).toBe('previous_period')
  })

  test('a prior that starts one day before the floor is not', () => {
    expect(awShadowCompare('2026-04-30,2026-07-02', '2026-02-27')).toBeNull()
  })

  test('a range well after the floor keeps its prior', () => {
    expect(awShadowCompare('custom:2026-06-01,2026-06-30', '2026-02-27')).toBe('previous_period')
  })
})
