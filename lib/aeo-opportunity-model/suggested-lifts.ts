import type { CompetitorRoom } from './evidence'
import { SCENARIOS, type Scenario } from './model'

/** `from`: where the numbers come from. `capped`: whether the room to grow changed one of the model's lifts. */
export type SuggestedLifts = { from: 'pitch' | 'model'; capped: boolean; lifts: Record<Scenario, number> }

const tenth = (value: number) => Math.round(value * 10) / 10

/**
 * The lifts Assumptions opens with (new business call, 2026-12-16). With a tracked competitor ahead, High is the gap to the
 * top one (Inputs!E15 makes that the highest lift possible), Base two thirds and Low one third of it, the proportions of
 * the sheet's 10, 20 and 30. Otherwise the model sheet's own lifts. `today` is today's visibility, 0 to 1.
 */
export function suggestedLifts(rival: CompetitorRoom | null, today: number, modelLifts: Record<Scenario, number>): SuggestedLifts {
  // Rounded down, so no suggestion can pass 100%. The nudge is for 1 - 0.8, which code holds as just under 0.2.
  const nudged = Math.floor(Math.max(0, 1 - today) * 1000 + 1e-9) / 10
  // An average can sit a hair above a tenth (0.8300000000000002), and then the nudge is a tenth too many.
  const room = today + nudged / 100 > 1 ? Math.max(0, tenth(nudged - 0.1)) : nudged
  const gap = rival?.status === 'observed' ? rival.points : null
  if (gap !== null && gap > 0 && room > 0) {
    const High = Math.min(gap, room)
    return { from: 'pitch', capped: false, lifts: { Low: tenth(High / 3), Base: tenth((2 * High) / 3), High } }
  }
  const lifts = { Low: Math.min(modelLifts.Low, room), Base: Math.min(modelLifts.Base, room), High: Math.min(modelLifts.High, room) }
  return { from: 'model', capped: SCENARIOS.some((scenario) => lifts[scenario] !== modelLifts[scenario]), lifts }
}
