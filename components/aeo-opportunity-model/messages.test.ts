import { describe, expect, test } from 'vitest'
import { coverageDetail, noDemandLine, shownHeadline } from './messages'

// Audit finding 3: a question with no demand is missing, and one with a measured volume of 0 is at zero volume. Neither is
// "unknown" (brief p.3, p.5, Model Data!K4). Written out word for word so a change to the copy cannot pass silently.
describe('noDemandLine (the Evidence step)', () => {
  test.each([
    [26, 10, '26 questions are missing demand and 10 have zero volume. Neither adds to the demand total.'],
    [1, 1, '1 question is missing demand and 1 has zero volume. Neither adds to the demand total.'],
    [1, 3, '1 question is missing demand and 3 have zero volume. Neither adds to the demand total.'],
    [2, 1, '2 questions are missing demand and 1 has zero volume. Neither adds to the demand total.'],
    [2, 0, '2 questions are missing demand. They add nothing to the demand total.'],
    [1, 0, '1 question is missing demand. It adds nothing to the demand total.'],
    [0, 3, '3 questions have zero volume. They add nothing to the demand total.'],
    [0, 1, '1 question has zero volume. It adds nothing to the demand total.'],
  ])('%i missing and %i at zero volume', (missing, zero, text) => {
    expect(noDemandLine(missing, zero)).toBe(text)
    expect(text).not.toMatch(/unknown/i)
  })

  test('nothing missing and nothing at zero volume has no line', () => {
    expect(noDemandLine(0, 0)).toBeNull()
  })
})

describe('coverageDetail (the Results card and the saved summary)', () => {
  test.each([
    [64, 100, 26, 10, '64 of 100 questions, 26 missing, 10 at zero volume'],
    [64, 100, 36, 0, '64 of 100 questions, 36 missing'],
    [64, 100, 0, 36, '64 of 100 questions, 36 at zero volume'],
    [20, 20, 0, 0, '20 of 20 questions'],
    [1, 1, 0, 0, '1 of 1 question'],
    [0, 1, 1, 0, '0 of 1 question, 1 missing'],
    [0, 1, 0, 1, '0 of 1 question, 1 at zero volume'],
  ])('%i of %i with %i missing and %i at zero volume', (positive, total, missing, zero, text) => {
    expect(coverageDetail(positive, total, missing, zero)).toBe(text)
    expect(text).not.toMatch(/unknown/i)
  })
})

// New business call, 2026-12-16: one name for the value everywhere, on versions saved before it too.
describe('shownHeadline (the saved page, the PDF and the hub)', () => {
  const NEW = { label: 'Incremental modeled value', detail: "Added value on top of today's visibility, using the entered industry average LTV." }

  test.each([
    ['saved before 2026-12-09', { label: 'Modeled commercial value', detail: 'Scenario estimate using the entered lifetime revenue.' }],
    ['saved after it', { label: 'Modeled commercial value', detail: 'Scenario estimate using the entered industry average LTV.' }],
    ['the hub, which has no detail', { label: 'Modeled commercial value' }],
  ])('the old name, %s, shows the new name and line, and what was stored is untouched', (_, stored) => {
    expect(shownHeadline(Object.freeze(stored))).toEqual(NEW)
    expect(stored.label).toBe('Modeled commercial value')
  })

  test.each([
    { label: 'Equivalent search value', detail: 'Scenario estimate using the entered industry average CPC.' }, { label: 'Modeled visits' }, NEW,
  ])('$label shows as stored', (stored) => { expect(shownHeadline(stored)).toEqual(stored) })
})
