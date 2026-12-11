import type { IsoWindow } from '@/lib/aeo/cited-urls'

export type ReportWindow = { start_date: string; end_date: string }

const DAY_MS = 86_400_000
const shiftDay = (iso: string, days: number): string => new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10)
const nextDay = (iso: string): string => shiftDay(iso, 1)

// en-CA writes a date as YYYY-MM-DD.
const EASTERN_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })

/**
 * Today as Profound counts it. A date without a zone is midnight US Eastern to Profound (daylight saving included), so
 * its day turns over at 05:00 UTC in winter and 04:00 in summer, not at 00:00 UTC. In between, the UTC date is a day it
 * has not reached and it answers 422 for it ("must be before today").
 */
export const profoundToday = (now: Date = new Date()): string => EASTERN_DATE.format(now)

/**
 * The dates to send Profound for an inclusive range. Its visibility and citations reports leave `end_date` out, so
 * an end of 7 Dec is midnight at the start of the 7th and drops that day; the end is sent as the next day instead. It
 * is never after today (Profound's today, US Eastern: it answers 422 for a later end), and it must be after the start
 * (422 when they are equal). Null means the range holds no finished day (today alone, wholly in the future, or
 * reversed), and the caller sends nothing. The answer stream is sent the range as given, not through this.
 */
export function profoundReportWindow(
  range: IsoWindow,
  today: string = profoundToday(),
): ReportWindow | null {
  const end = nextDay(range.endDate) < today ? nextDay(range.endDate) : today
  return range.startDate < end ? { start_date: range.startDate, end_date: end } : null
}

/**
 * The current and comparison windows for two inclusive ranges, covering equal numbers of finished days. A current range
 * that reaches today loses its unfinished days to the cut at today, so the comparison drops as many last days, or a
 * raw count (citations) would show a fall that did not happen.
 */
export function profoundReportWindows(
  main: IsoWindow,
  compare: IsoWindow,
  today: string = profoundToday(),
): { current: ReportWindow | null; prior: ReportWindow | null } {
  const unfinished = Math.max(0, Math.round((Date.parse(nextDay(main.endDate)) - Date.parse(today)) / DAY_MS))
  return {
    current: profoundReportWindow(main, today),
    prior: profoundReportWindow({ startDate: compare.startDate, endDate: shiftDay(compare.endDate, -unfinished) }, today),
  }
}

/** Runs `send` on a window, or answers no rows without sending anything when the range has none. */
export const forWindow = <T>(w: ReportWindow | null, send: (w: ReportWindow) => Promise<T[]>): Promise<T[]> =>
  w ? send(w) : Promise.resolve([])
