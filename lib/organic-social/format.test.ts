import { expect, test } from 'vitest'
import { pctTwo, tileValue } from './format'

test('a YouTube percent has two decimals, as the outline prints it; every other channel keeps the compact percent', () => {
  expect(tileValue('percent', 31.2649, 'YOUTUBE')).toBe('31.26%')
  expect(tileValue('percent', 0, 'YOUTUBE')).toBe('0.00%')
  for (const ch of ['INSTAGRAM', 'FACEBOOK', 'LINKEDIN', 'TIKTOK', 'TWITTER', undefined]) {
    expect(tileValue('percent', 31.2649, ch), ch).toBe('31%')
    expect(tileValue('percent', 0.42, ch), ch).toBe('0.4%')
  }
  expect(pctTwo(120)).toBe('120.00%')
})

test('numbers and durations print alike on every channel', () => {
  for (const ch of ['YOUTUBE', 'INSTAGRAM', undefined]) {
    expect(tileValue('number', 1234500, ch)).toBe('1,234,500')
    expect(tileValue('duration', 95.25, ch)).toBe('1m:35s')
  }
})
