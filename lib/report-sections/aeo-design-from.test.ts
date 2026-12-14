import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { resolveDateRange } from '@/lib/date-range'
import { aeoNewView, aeoPageMonth, logMalformedAeoDesignFrom } from './aeo-design-from'

const error = vi.spyOn(console, 'error')
beforeEach(() => {
  error.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

const c = (designFrom?: unknown) => ({ reportSectionConfig: { 'peec-ai': designFrom === undefined ? {} : { designFrom } } })

test.each([
  ['custom:2026-11-01,2026-11-30', false], // the day before the start month
  ['custom:2026-12-01,2026-12-01', true],
  ['custom:2026-10-15,2026-12-02', true], // the last day decides
  ['custom:2026-12-01,2027-01-05', true],
])('%s with a December start', (range, want) => expect(aeoNewView(c('2026-12'), range)).toBe(want))

test('presets resolve like the fetchers', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  expect(aeoPageMonth('last_30_days')).toBe(resolveDateRange('last_30_days').endDate.slice(0, 7))
  expect(aeoPageMonth(undefined)).toBe(aeoPageMonth('last_30_days'))
})

test.each([undefined, null, '2026-13', '2026-1', 202612, '', {}])('%s means the old view', (v) =>
  expect(aeoNewView(c(v), 'custom:2027-01-01,2027-01-31')).toBe(false))

test.each([null, undefined, {}, { reportSectionConfig: [] }])('a broken client row is the old view', (row) =>
  expect(aeoNewView(row, undefined)).toBe(false))

test('a malformed value logs the slug and at most 32 characters of it', () => {
  logMalformedAeoDesignFrom('acme', 'x'.repeat(99))
  expect(error.mock.calls[0][0]).toBe(`[aeo] designFrom setting is invalid slug=acme value="${'x'.repeat(32)}"`)
})

test('a line separator in the value is escaped in the log', () => {
  logMalformedAeoDesignFrom('acme', 'a\u2028b')
  expect(error.mock.calls[0][0]).toBe('[aeo] designFrom setting is invalid slug=acme value="a\\u2028b"')
})
