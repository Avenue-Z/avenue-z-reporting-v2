// The Social Listening tab's short number (format.ts short): K, M and billions (Savannah, 2026-12-01). Made-up values.
import { describe, expect, test } from 'vitest'
import { short } from './format'

// The rule the tiles and the authors table used before (brand.tsx:51, authors.tsx:18 on dev c777569d): no billions.
const fmt = (n: number) => Math.round(n).toLocaleString('en-US')
const old = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : fmt(v))

describe('short', () => {
  test('K, M and B with one decimal; billions drop a trailing .0, as Talkwalker writes them', () => {
    const cases: [number, string][] = [
      [0, '0'], [999, '999'], [999.6, '1,000'], [1000, '1.0K'], [1150, '1.1K'], [2350, '2.4K'], [12345, '12.3K'],
      [999950, '1.0M'], [1234567, '1.2M'], [999950000, '1B'], [1000000000, '1B'], [1234567890, '1.2B'], [2500000000, '2.5B'],
    ]
    for (const [n, text] of cases) expect(short(n), String(n)).toBe(text)
  })
  test('a value that is not a number prints as before', () => {
    expect(short(Number.NaN)).toBe(old(Number.NaN))
  })
  test('the same text as before for every value below the K to M step and every M below a billion', () => {
    for (let v = 0; v <= 999949; v += 50) expect(short(v), String(v)).toBe(old(v))
    for (let v = 1000000; v <= 999949999; v += 50000) expect(short(v), String(v)).toBe(old(v))
  })
})
