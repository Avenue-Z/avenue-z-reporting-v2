import { expect, test } from 'vitest'
import { pulledLine, rangeLine } from './dates'

test('keeps plain dates on their calendar days and shows both years only across a year', () => {
  expect(rangeLine('2026-12-08', '2026-12-14')).toBe('Dec 8 to Dec 14, 2026')
  expect(rangeLine('2025-12-29', '2026-01-04')).toBe('Dec 29, 2025 to Jan 4, 2026')
})

test('a pull at 11 PM Eastern belongs to the previous UTC calendar day', () => {
  const pulled = new Date('2026-12-16T04:00:00Z')
  expect(pulledLine(pulled, new Date('2026-12-23T04:59:59Z'))).toEqual({ text: 'Pulled Dec 15, 2026.', old: false })
  expect(pulledLine(pulled, new Date('2026-12-23T05:00:00Z'))).toEqual({ text: 'Pulled Dec 15, 2026.', old: true })
})

test('counts Eastern calendar days across the spring clock change', () => {
  const pulled = new Date('2026-03-01T05:00:00Z')
  expect(pulledLine(pulled, new Date('2026-03-09T04:00:00Z'))).toEqual({ text: 'Pulled Mar 1, 2026.', old: true })
})
