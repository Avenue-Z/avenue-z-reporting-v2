import { describe, expect, it, vi, afterEach } from 'vitest'
import { profoundToday, profoundReportWindow, profoundReportWindows, forWindow } from './report-window'

const w = (s: string, e: string) => profoundReportWindow({ startDate: s, endDate: e }, '2026-12-10')

describe('profoundReportWindow', () => {
  it('ends one day later, because Profound leaves the end date out', () => {
    expect(w('2026-11-10', '2026-12-09')).toEqual({ start_date: '2026-11-10', end_date: '2026-12-10' })
  })

  it('makes a one-day range a window Profound accepts', () => {
    expect(w('2026-12-07', '2026-12-07')).toEqual({ start_date: '2026-12-07', end_date: '2026-12-08' })
  })

  it('never ends after today', () => {
    expect(w('2026-12-01', '2026-12-10')).toEqual({ start_date: '2026-12-01', end_date: '2026-12-10' })
    expect(w('2026-12-01', '2026-12-31')).toEqual({ start_date: '2026-12-01', end_date: '2026-12-10' })
  })

  it('is null when the range holds no finished day', () => {
    expect(w('2026-12-10', '2026-12-10')).toBeNull() // today alone
    expect(w('2026-12-31', '2027-01-02')).toBeNull() // wholly in the future
    expect(w('2026-12-05', '2026-12-01')).toBeNull() // reversed
  })

  it('is null for the year to date on 1 January', () => {
    expect(profoundReportWindow({ startDate: '2027-01-01', endDate: '2027-01-01' }, '2027-01-01')).toBeNull()
  })

  it('leaves the year to date as it was on any other day', () => {
    expect(profoundReportWindow({ startDate: '2026-01-01', endDate: '2026-12-10' }, '2026-12-10'))
      .toEqual({ start_date: '2026-01-01', end_date: '2026-12-10' })
  })

  it('carries over month, year and leap-day ends', () => {
    expect(profoundReportWindow({ startDate: '2026-02-28', endDate: '2026-02-28' }, '2026-12-10')?.end_date).toBe('2026-03-01')
    expect(profoundReportWindow({ startDate: '2024-02-28', endDate: '2024-02-28' }, '2026-12-10')?.end_date).toBe('2024-02-29')
    expect(profoundReportWindow({ startDate: '2026-12-30', endDate: '2026-12-31' }, '2027-02-01')?.end_date).toBe('2027-01-01')
  })

  describe('today', () => {
    afterEach(() => vi.useRealTimers())

    it('defaults to the current US Eastern date', () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-10T23:30:00Z'))
      expect(profoundReportWindow({ startDate: '2026-12-01', endDate: '2026-12-31' })?.end_date).toBe('2026-12-10')
    })
  })
})

describe('forWindow', () => {
  it('sends nothing for a null window', async () => {
    const send = vi.fn(async () => [1])
    await expect(forWindow(null, send)).resolves.toEqual([])
    expect(send).not.toHaveBeenCalled()
  })

  it('sends the window it is given', async () => {
    const win = { start_date: '2026-12-01', end_date: '2026-12-08' }
    await expect(forWindow(win, async (x) => [x.end_date])).resolves.toEqual(['2026-12-08'])
  })
})

describe('profoundReportWindows', () => {
  const ws = (m: [string, string], c: [string, string]) =>
    profoundReportWindows({ startDate: m[0], endDate: m[1] }, { startDate: c[0], endDate: c[1] }, '2026-12-10')
  const win = (s: string, e: string) => ({ start_date: s, end_date: e })

  it('a range ending before today: both windows gain their last day', () => {
    expect(ws(['2026-12-03', '2026-12-09'], ['2026-11-26', '2026-12-02'])).toEqual({ current: win('2026-12-03', '2026-12-10'), prior: win('2026-11-26', '2026-12-03') })
  })

  it('a range ending today: the comparison drops the day the current one lost', () => {
    expect(ws(['2026-12-01', '2026-12-10'], ['2026-11-21', '2026-11-30'])).toEqual({ current: win('2026-12-01', '2026-12-10'), prior: win('2026-11-21', '2026-11-30') })
  })

  it('a range ending in the future: the comparison drops every day the current one lost', () => {
    expect(ws(['2026-12-01', '2026-12-31'], ['2026-10-31', '2026-11-30'])).toEqual({ current: win('2026-12-01', '2026-12-10'), prior: win('2026-10-31', '2026-11-09') })
  })

  it('today alone: both are null', () => {
    expect(ws(['2026-12-10', '2026-12-10'], ['2026-12-09', '2026-12-09'])).toEqual({ current: null, prior: null })
  })

  it('previous year', () => {
    expect(ws(['2026-12-01', '2026-12-10'], ['2025-12-01', '2025-12-10'])).toEqual({ current: win('2026-12-01', '2026-12-10'), prior: win('2025-12-01', '2025-12-10') })
  })

  it('no comparison (compare equal to main): both windows are equal', () => {
    const { current, prior } = ws(['2026-12-01', '2026-12-10'], ['2026-12-01', '2026-12-10'])
    expect(prior).toEqual(current)
  })
})

describe('profoundToday', () => {
  const at = (iso: string) => profoundToday(new Date(iso))

  it('is the US Eastern date, which is behind UTC until midnight Eastern', () => {
    expect(at('2026-12-11T02:43:00Z')).toBe('2026-12-10')
    expect(at('2026-12-11T04:59:59Z')).toBe('2026-12-10')
    expect(at('2026-12-11T05:00:00Z')).toBe('2026-12-11')
  })

  it('handles daylight saving: midnight Eastern is 04:00 UTC in summer', () => {
    expect(at('2026-07-02T03:59:59Z')).toBe('2026-07-01')
    expect(at('2026-07-02T04:00:00Z')).toBe('2026-07-02')
  })

  it('is the Eastern date at the turn of the year', () => {
    expect(at('2027-01-01T02:00:00Z')).toBe('2026-12-31')
  })

  it('defaults to now', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-11T02:43:00Z'))
    try {
      expect(profoundToday()).toBe('2026-12-10')
    } finally {
      vi.useRealTimers()
    }
  })
})
