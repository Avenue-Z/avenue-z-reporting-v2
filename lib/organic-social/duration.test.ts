// lib/organic-social/duration.test.ts
// Spec 4.2: seconds in, the outline's pattern out.
import { expect, test } from 'vitest'
import { formatDuration } from './duration'

test.each([
  [42.5, '42.5s'], [42, '42s'], [0.4, '0.4s'], [0, '0s'], [59.96, '60s'],
  [60, '1m:0s'], [125.4, '2m:5s'], [3599, '59m:59s'],
  [3600, '1h:0m'], [18720, '5h:12m'],
  [86400, '1d:0h'], [266400, '3d:2h'],
])('%s seconds reads %s', (seconds, text) => {
  expect(formatDuration(seconds)).toBe(text)
})

test('a negative or not finite value reads as it is, never a made-up duration', () => {
  expect(formatDuration(-3)).toBe('-3s')
  expect(formatDuration(Number.NaN)).toBe('NaN')
})
