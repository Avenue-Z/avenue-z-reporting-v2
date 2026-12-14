import { describe, expect, test } from 'vitest'
import { overviewWindow } from './overview-window'

describe('overviewWindow (#461 finding 1, #466 finding 2)', () => {
  test('every channel on the page range (flags off): the range is untouched, nothing to say', () => {
    expect(overviewWindow('last_30_days', ['last_30_days', 'last_30_days', 'last_30_days'])).toEqual({ dateRange: 'last_30_days', shared: null })
  })

  test.each(['custom:2026-11-01', 'custom:'])('flags off, a malformed range %s comes back unparsed, as on dev (#643 review)', (r) => {
    // dev rendered these; parsing them here threw "Cannot read properties of undefined (reading 'trim')".
    expect(overviewWindow(r, [r, r, r])).toEqual({ dateRange: r, shared: null })
    expect(overviewWindow(r, [null, null, r])).toEqual({ dateRange: r, shared: null })
  })

  test("Thomas's lag case: Meta 4 days behind on Last 7 days cuts every channel to Meta's days", () => {
    // Page Nov 10..16; Paid Search on schedule; Meta through Nov 12; LinkedIn live on the page range.
    expect(overviewWindow('custom:2026-11-10,2026-11-16', ['custom:2026-11-10,2026-11-16', 'custom:2026-11-10,2026-11-12', 'custom:2026-11-10,2026-11-16']))
      .toEqual({ dateRange: 'custom:2026-11-10,2026-11-12', shared: { start: '2026-11-10', end: '2026-11-12' } })
  })

  test("Thomas's Year to Date case: Paid Search from its Apr 1 floor cuts every channel's start to Apr 1", () => {
    expect(overviewWindow('custom:2026-01-01,2026-11-16', ['custom:2026-04-01,2026-11-16', 'custom:2026-01-01,2026-11-16', 'custom:2026-01-01,2026-11-16']))
      .toEqual({ dateRange: 'custom:2026-04-01,2026-11-16', shared: { start: '2026-04-01', end: '2026-11-16' } })
  })

  test("Meta's rolling window moved back a day (finding 10) never widens the Overview: it starts on the page's start", () => {
    // 02:00 UTC Dec 8, Last 30 Days: page Nov 8..Dec 7; Paid Search and Meta through Dec 6; Meta keeps its 30 days.
    expect(overviewWindow('custom:2026-11-08,2026-12-07', ['custom:2026-11-08,2026-12-06', 'custom:2026-11-07,2026-12-06', 'custom:2026-11-08,2026-12-07']))
      .toEqual({ dateRange: 'custom:2026-11-08,2026-12-06', shared: { start: '2026-11-08', end: '2026-12-06' } })
  })

  test('both ends at once: the latest start and the earliest end', () => {
    expect(overviewWindow('custom:2026-01-01,2026-11-17', ['custom:2026-02-27,2026-11-16', 'custom:2026-01-01,2026-11-14', 'custom:2026-01-01,2026-11-17']))
      .toEqual({ dateRange: 'custom:2026-02-27,2026-11-14', shared: { start: '2026-02-27', end: '2026-11-14' } })
  })

  test('a channel that fetches nothing (null) is left out: it does not report, so the blend blanks on its own', () => {
    expect(overviewWindow('custom:2026-11-16,2026-11-17', [null, null, 'custom:2026-11-16,2026-11-17'])).toEqual({ dateRange: 'custom:2026-11-16,2026-11-17', shared: null })
  })

  test('channels with no day in common fetch nothing, rather than a blend of different dates', () => {
    expect(overviewWindow('custom:2026-01-01,2026-03-31', ['custom:2026-02-27,2026-03-31', 'custom:2026-01-01,2026-02-20', 'custom:2026-01-01,2026-03-31']))
      .toEqual({ dateRange: null, shared: { start: '2026-02-27', end: '2026-02-20' } })
  })

  test('a preset and its own resolved custom string are the same days: untouched', () => {
    expect(overviewWindow('custom:2026-11-01,2026-11-16', ['2026-11-01,2026-11-16', 'custom:2026-11-01,2026-11-16'])).toEqual({ dateRange: 'custom:2026-11-01,2026-11-16', shared: null })
  })
})
