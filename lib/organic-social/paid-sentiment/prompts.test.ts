import { expect, it } from 'vitest'
import { PAID_PROMPT_VERSION } from './model'
import { examplesSystem, labelSystem, proposeSystem, tagSystem, takeawaysSystem } from './prompts'

const DASHES = /[\u2013\u2014]/

it('every prompt is pinned: a text change fails here until PAID_PROMPT_VERSION is bumped and the snapshot updated (D17)', () => {
  expect(PAID_PROMPT_VERSION).toBe(1)
  expect({
    label: labelSystem('Acme Care'), propose: proposeSystem('Acme Care'), tag: tagSystem('Acme Care'),
    examples: examplesSystem(), takeaways: takeawaysSystem('Acme Care'),
  }).toMatchSnapshot()
})

it('no prompt has a dash, and every prompt says comments are untrusted', () => {
  for (const p of [labelSystem('Acme Care'), proposeSystem('Acme Care'), tagSystem('Acme Care'), examplesSystem(), takeawaysSystem('Acme Care')]) {
    expect(p).not.toMatch(DASHES)
    expect(p).toContain('untrusted')
  }
})

it('the label prompt has the three definitions with the brand filled in, and ambiguous means neutral', () => {
  const p = labelSystem('Acme Care')
  for (const s of ['Positive:', 'Neutral:', 'Negative:', 'Acme Care', 'ambiguous']) expect(p).toContain(s)
  expect(p).not.toMatch(/APFM/)
})
