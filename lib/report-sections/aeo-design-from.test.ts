import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { resolveDateRange } from '@/lib/date-range'
import { aeoDesignFromWriteProblem, aeoNewView, aeoPageMonth, logMalformedAeoDesignFrom } from './aeo-design-from'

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

test('a leap day is a real last day', () => {
  expect(aeoPageMonth('custom:2028-02-01,2028-02-29')).toBe('2028-02')
  expect(aeoPageMonth('custom:2027-02-01,2027-02-29')).toBeNull()
})

test('presets resolve like the fetchers', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  expect(aeoPageMonth('last_30_days')).toBe(resolveDateRange('last_30_days').endDate.slice(0, 7))
  expect(aeoPageMonth(undefined)).toBe(aeoPageMonth('last_30_days'))
})

// A garbled URL range must not take down the page (aeoNewView runs at page level) or pick the new view by string compare.
test.each([
  'custom:2026-12-01', // no comma: resolveDateRange throws
  'custom:2026-11-01,garbage', // 'garba' >= '2026-12'
  'custom:2026-11-01,2026-12-31x',
  'custom:2026-11-01,',
  'custom:2026-11-01,2026-12-00', // the right shape, but no such day
  'custom:2026-11-01,2026-13-01',
  'custom:2026-11-01,2026-12-32',
  'custom:2027-02-01,2027-02-30',
  'custom:garbage,2026-12-31', // the first day counts too
  'custom:2026-11-31,2026-12-31',
  'custom:2026-12-10,2026-12-01', // reversed
  '2026-12-10,2026-12-01', // the same, without the prefix
])('%s has no page month and is the old view', (range) => {
  expect(aeoPageMonth(range)).toBeNull()
  expect(aeoNewView(c('2026-12'), range)).toBe(false)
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

// Stored JSON can hold any value: String() throws on an object whose toString is not a function.
test.each([
  [{ toString: null }, '{\\"toString\\":null}'],
  [null, 'null'],
  [202612, '202612'],
  [['2026-12'], '[\\"2026-12\\"]'],
])('a non-string value is logged as JSON: %j', (value, want) => {
  logMalformedAeoDesignFrom('acme', value)
  expect(error.mock.calls).toEqual([[`[aeo] designFrom setting is invalid slug=acme value="${want}"`]])
})

test('aeoDesignFromWriteProblem', () => {
  const p = aeoDesignFromWriteProblem
  expect(p({}, '2026-13', [])).toMatch('must be YYYY-MM')
  expect(p({ 'peec-ai': { designFrom: '2026-12' } }, '2027-01', [])).toMatch('already has')
  expect(p({}, '2026-12', [{ viewKey: 'peec-ai', periodEnd: '2026-12-03' }])).toMatch('approved commentary')
  expect(p({}, '2026-12', [{ viewKey: 'peec-ai:content-impact', periodEnd: '2027-01-31' }])).toMatch('approved commentary')
  expect(
    p({}, '2026-12', [
      { viewKey: 'peec-ai', periodEnd: '2026-11-30' },
      { viewKey: 'peec-ai:pr-influence', periodEnd: '2026-12-31' },
    ]),
  ).toBeNull()
  expect(p(null, '2026-12', [])).toBeNull() // a client with no config yet
  expect(p('broken', '2026-12', [])).toMatch('is not an object')
})
