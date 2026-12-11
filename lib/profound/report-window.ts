import type { IsoWindow } from '@/lib/aeo/cited-urls'

export type ReportWindow = { start_date: string; end_date: string }

const DAY_MS = 86_400_000
const shiftDay = (iso: string, days: number): string => new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10)
const nextDay = (iso: string): string => shiftDay(iso, 1)

/**
 * The dates to send Profound for an inclusive range. Its visibility and citations reports leave `end_date` out, so
 * an end of 7 Dec drops the 7th; the end is sent as the next day instead. It is never after today (Profound answers
 * 422 for a later end), and it must be after the start (422 when they are equal). Null means the range holds no
 * finished day (today alone, wholly in the future, or reversed), and the caller sends nothing. Days are UTC, as
 * Profound's are. The answer stream is sent the range as given, not through this.
 */
export function profoundReportWindow(
  range: IsoWindow,
  today: string = new Date().toISOString().slice(0, 10),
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
  today: string = new Date().toISOString().slice(0, 10),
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
