import { describe, expect, it } from 'vitest'
import { PHASE_WEIGHTS, phaseLine, progressOf } from './progress'

const step = (phase: number, status: string, size = 100) => ({ phase, status, size })

describe('progressOf (spec 4, D21)', () => {
  it('weights add to 100', () => {
    expect(Object.values(PHASE_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100)
  })

  it('fills the current phase by comments done', () => {
    const steps = Array.from({ length: 15 }, (_, i) => step(1, i < 3 ? 'done' : 'pending'))
    expect(progressOf(steps)).toEqual({ percent: 14, phase: 'label', done: 300, total: 1500 })
  })

  it('earlier phases count full, including a phase with no steps', () => {
    // No label steps (every label stored): tagging 2 of 4 steps done.
    const steps = [step(2, 'done', 200), step(3, 'done'), step(3, 'done'), step(3, 'running'), step(3, 'pending')]
    expect(progressOf(steps)).toEqual({ percent: 5 + 45 + 5 + 15, phase: 'tag', done: 200, total: 400 })
  })

  it('no steps yet after the read is finding themes at half', () => {
    expect(progressOf([])).toEqual({ percent: 50, phase: 'propose', done: 0, total: 0 })
  })

  it('a done finish step is 100', () => {
    expect(progressOf([step(1, 'done'), step(6, 'done', 0)]).percent).toBe(100)
  })
})

describe('phaseLine', () => {
  it('says what is happening in plain words', () => {
    expect(phaseLine({ phase: 'label', done: 300, total: 1460 })).toBe('Labelling comments: 300 of 1,460')
    expect(phaseLine({ phase: 'tag', done: 450, total: 1460 })).toBe('Tagging comments: 450 of 1,460')
    expect(phaseLine({ phase: 'read', done: 0, total: 0 })).toBe('Reading the comment sheet')
    expect(phaseLine({ phase: 'propose', done: 0, total: 0 })).toBe('Finding themes')
    expect(phaseLine({ phase: 'examples', done: 0, total: 0 })).toBe('Choosing examples')
    expect(phaseLine({ phase: 'takeaways', done: 0, total: 0 })).toBe('Writing takeaways')
    expect(phaseLine({ phase: 'finish', done: 0, total: 0 })).toBe('Saving the draft')
  })
})
