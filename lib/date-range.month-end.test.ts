import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveDateRange } from './date-range'

// Presets on the 29th to 31st. `last_quarter` used `setMonth(getMonth() - 3)` on today, so on Dec 31 it asked
// for Sep 31, which rolls over to Oct 1, and "Last Quarter" came back as the quarter in progress.
// Each case is pinned at a minute after midnight and a few minutes before the next one, local time, so a run
// under TZ=America/New_York (where local midnight is 04:00 or 05:00 UTC) checks the same calendar day.

/** Pin "today" to y-m-d (local) at hh:mm. */
function at(iso: string, hh: number, mm: number) {
  const [y, m, d] = iso.split('-').map(Number)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(y, m - 1, d, hh, mm))
}
afterEach(() => {
  vi.useRealTimers()
})

const range = (startDate: string, endDate: string) => ({ startDate, endDate })

// today → [last_quarter, last_month, this_quarter start]
const CASES: Record<string, [ReturnType<typeof range>, ReturnType<typeof range>, string]> = {
  '2026-12-31': [range('2026-07-01', '2026-09-30'), range('2026-11-01', '2026-11-30'), '2026-10-01'],
  '2026-12-30': [range('2026-07-01', '2026-09-30'), range('2026-11-01', '2026-11-30'), '2026-10-01'],
  '2026-12-29': [range('2026-07-01', '2026-09-30'), range('2026-11-01', '2026-11-30'), '2026-10-01'],
  '2027-03-31': [range('2026-10-01', '2026-12-31'), range('2027-02-01', '2027-02-28'), '2027-01-01'],
  '2027-03-29': [range('2026-10-01', '2026-12-31'), range('2027-02-01', '2027-02-28'), '2027-01-01'],
  '2026-05-31': [range('2026-01-01', '2026-03-31'), range('2026-04-01', '2026-04-30'), '2026-04-01'],
  '2026-05-29': [range('2026-01-01', '2026-03-31'), range('2026-04-01', '2026-04-30'), '2026-04-01'],
  '2026-08-31': [range('2026-04-01', '2026-06-30'), range('2026-07-01', '2026-07-31'), '2026-07-01'],
  '2026-10-31': [range('2026-07-01', '2026-09-30'), range('2026-09-01', '2026-09-30'), '2026-10-01'],
  '2026-07-31': [range('2026-04-01', '2026-06-30'), range('2026-06-01', '2026-06-30'), '2026-07-01'],
  '2027-12-31': [range('2027-07-01', '2027-09-30'), range('2027-11-01', '2027-11-30'), '2027-10-01'],
  '2028-02-29': [range('2027-10-01', '2027-12-31'), range('2028-01-01', '2028-01-31'), '2028-01-01'],
  '2028-03-31': [range('2027-10-01', '2027-12-31'), range('2028-02-01', '2028-02-29'), '2028-01-01'],
  '2028-03-30': [range('2027-10-01', '2027-12-31'), range('2028-02-01', '2028-02-29'), '2028-01-01'],
  '2028-05-31': [range('2028-01-01', '2028-03-31'), range('2028-04-01', '2028-04-30'), '2028-04-01'],
  '2028-12-31': [range('2028-07-01', '2028-09-30'), range('2028-11-01', '2028-11-30'), '2028-10-01'],
}

describe('resolveDateRange on month ends', () => {
  for (const [today, [lastQuarter, lastMonth, quarterStart]] of Object.entries(CASES)) {
    for (const [hh, mm] of [[0, 5], [23, 55]]) {
      const when = `${today} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
      it(`last_quarter on ${when} is the whole previous quarter`, () => {
        at(today, hh, mm)
        expect(resolveDateRange('last_quarter')).toEqual(lastQuarter)
      })
      it(`last_month on ${when} is the whole previous month`, () => {
        at(today, hh, mm)
        expect(resolveDateRange('last_month')).toEqual(lastMonth)
      })
      it(`this_quarter on ${when} runs from the quarter's first day to today`, () => {
        at(today, hh, mm)
        expect(resolveDateRange('this_quarter')).toEqual(range(quarterStart, today))
      })
    }
  }

  it('last_year and this_year on 2028-02-29', () => {
    at('2028-02-29', 12, 0)
    expect(resolveDateRange('last_year')).toEqual(range('2027-01-01', '2027-12-31'))
    expect(resolveDateRange('this_year')).toEqual(range('2028-01-01', '2028-02-29'))
  })
})
