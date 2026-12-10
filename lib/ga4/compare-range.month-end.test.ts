import { afterEach, describe, expect, it, vi } from 'vitest'
import { deriveCompareRange } from './client'

// The prior year of Feb 29 is Feb 28, as date-fns `subYears` gives the picker's compare label
// (components/layout/date-range-picker.tsx, derivePreviousYear). `setFullYear(getFullYear() - 1)` on Feb 29
// rolled over to Mar 1, so February 2028 compared against Feb 1 to Mar 1 2027.

afterEach(() => {
  vi.useRealTimers()
})

describe('deriveCompareRange previous_year on month ends', () => {
  it('February of a leap year compares with the whole February before', () => {
    expect(deriveCompareRange('custom:2028-02-01,2028-02-29', 'previous_year')).toEqual({ startDate: '2027-02-01', endDate: '2027-02-28' })
  })

  it('a range starting on Feb 29 starts on Feb 28 a year earlier', () => {
    expect(deriveCompareRange('custom:2028-02-29,2028-03-31', 'previous_year')).toEqual({ startDate: '2027-02-28', endDate: '2027-03-31' })
  })

  it('other month ends keep their day', () => {
    expect(deriveCompareRange('custom:2026-10-01,2026-12-31', 'previous_year')).toEqual({ startDate: '2025-10-01', endDate: '2025-12-31' })
    expect(deriveCompareRange('custom:2027-03-01,2027-03-31', 'previous_year')).toEqual({ startDate: '2026-03-01', endDate: '2026-03-31' })
    expect(deriveCompareRange('custom:2028-05-01,2028-05-31', 'previous_year')).toEqual({ startDate: '2027-05-01', endDate: '2027-05-31' })
  })

  it('last_quarter on 2026-12-31 compares Q3 2026 with Q3 2025, and with the 92 days before it', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 31, 12, 0))
    expect(deriveCompareRange('last_quarter', 'previous_year')).toEqual({ startDate: '2025-07-01', endDate: '2025-09-30' })
    expect(deriveCompareRange('last_quarter', 'previous_period')).toEqual({ startDate: '2026-03-31', endDate: '2026-06-30' })
  })
})
