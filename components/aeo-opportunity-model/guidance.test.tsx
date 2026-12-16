import { afterEach, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { Guidance, guidanceFor, splitGuidance } from './guidance'

afterEach(cleanup)

// Made-up text in the shape of the sheet's notes (Inputs!E20:E21): a sentence, then sources joined by " | ", the first
// source running on after the sentence's full stop. The sheet's own words stay out of this public repo.
const NOTE = 'Note to the team: Fill this in from these reports. First Report on Things | Second Report by Industry'

test('clarity round 3: a note splits into its sentence, word for word, and its sources', () => {
  expect(splitGuidance(NOTE)).toEqual({ sentence: 'Note to the team: Fill this in from these reports.', sources: ['First Report on Things', 'Second Report by Industry'] })
})

test('clarity round 3: a note with no separator stays one sentence, as it is', () => {
  expect(splitGuidance('Use the industry CPC from this Benchmark Report')).toEqual({ sentence: 'Use the industry CPC from this Benchmark Report', sources: [] })
})

test('clarity round 3: a note that is only sources is all list, with no sentence', () => {
  expect(splitGuidance('Report A | Report B')).toEqual({ sentence: '', sources: ['Report A', 'Report B'] })
})

test('clarity round 3: the note shows its sentence and the sources as a short list, with no separator left on screen', () => {
  render(<Guidance text={NOTE} />)
  expect(screen.getByText('Note to the team: Fill this in from these reports.')).toBeVisible()
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['First Report on Things', 'Second Report by Industry'])
  expect(screen.queryByText(/\|/)).toBeNull()
})

test('clarity round 3: a note with no separator renders as one line and no list', () => {
  render(<Guidance text="Use the industry CPC from this Benchmark Report" />)
  expect(screen.getByText('Use the industry CPC from this Benchmark Report')).toBeVisible()
  expect(screen.queryByRole('list')).toBeNull()
})

test('the lift note names the chosen month, at 12 it is the sheet text untouched, and other numbers never change', () => {
  const note = 'Points by month 12. Not month 120, not 12 months, 12% stays.'
  expect(guidanceFor(note, 12)).toBe(note)
  expect(guidanceFor(note, 24)).toBe('Points by month 24. Not month 120, not 12 months, 12% stays.')
  expect(guidanceFor('No length here.', 24)).toBe('No length here.')
})
