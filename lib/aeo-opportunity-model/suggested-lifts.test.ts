import { expect, it } from 'vitest'
import { suggestedLifts } from './suggested-lifts'

// Spec docs/superpowers/specs/2026-12-16-aeo-opportunity-call-feedback-design.md, 3.1.
const MODEL = { Low: 10, Base: 20, High: 30 }
const gap = (points: number) => ({ status: 'observed', top: 1, points }) as const

it('a competitor ahead: High is the gap, Base two thirds of it, Low one third', () => {
  expect(suggestedLifts(gap(35.6), 0.1439, MODEL)).toEqual({ from: 'pitch', capped: false, lifts: { Low: 11.9, Base: 23.7, High: 35.6 } })
  expect(suggestedLifts(gap(0.1), 0.4, MODEL).lifts).toEqual({ Low: 0, Base: 0.1, High: 0.1 })
  expect(suggestedLifts(gap(100), 0, MODEL).lifts).toEqual({ Low: 33.3, Base: 66.7, High: 100 })
})

it.each([
  ['the sample', null], ['none tracked', { status: 'none-tracked' }], ['unavailable', { status: 'unavailable' }],
  ['none seen', { status: 'observed', top: null, points: null }], ['the brand level or ahead', gap(0)],
] as const)('%s: the model lifts', (_, rival) => {
  expect(suggestedLifts(rival, 0.1439, MODEL)).toEqual({ from: 'model', capped: false, lifts: MODEL })
})

// 0.8 is the one code can't hold exactly: 1 - 0.8 is a hair under 0.2, and the room is still 20, not 19.9.
it.each([[0.7, false, 10, 20, 30], [0.8, true, 10, 20, 20], [0.85, true, 10, 15, 15], [0.9, true, 10, 10, 10], [0.9996, true, 0, 0, 0], [1, true, 0, 0, 0]])(
  'at %s today no lift is past the room to grow', (today, capped, Low, Base, High) => {
    expect(suggestedLifts(null, today, MODEL)).toEqual({ from: 'model', capped, lifts: { Low, Base, High } })
  },
)

it('keeps Low, Base, High order and at most one decimal for every gap', () => {
  for (let i = 1; i <= 1000; i += 1) {
    const { Low, Base, High } = suggestedLifts(gap(i / 10), 0, MODEL).lifts
    expect(Low <= Base && Base <= High).toBe(true)
    for (const lift of [Low, Base, High]) expect(Number(lift.toFixed(1))).toBe(lift)
  }
})

// An average of many prompts carries noise past its last digit, like 0.8300000000000002.
it('never sets off the 100% cap, for a visibility a hair above or below any tenth of a point too', () => {
  for (let i = 0; i <= 10_000; i += 1) {
    for (const noise of [0, 2e-16, 1e-12, -1e-12]) {
      const today = Math.min(1, Math.max(0, i / 10_000 + noise))
      // projectScenario's own test for the cap (model.ts, visibilityCapped).
      if (today + suggestedLifts(gap(100), today, MODEL).lifts.High / 100 > 1) throw new Error(`capped at ${today}`)
    }
  }
})

it('a brand with no room left is not told that 0 comes from its top competitor', () => {
  expect(suggestedLifts(gap(0.1), 0.9993, MODEL)).toEqual({ from: 'model', capped: true, lifts: { Low: 0, Base: 0, High: 0 } })
})
