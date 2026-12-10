import { describe, expect, it, vi, afterEach } from 'vitest'
import { profoundReportWindow, forWindow } from './report-window'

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

    it('defaults to the current UTC date', () => {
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
