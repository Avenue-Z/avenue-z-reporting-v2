import type { IsoWindow } from '@/lib/aeo/cited-urls'

export type ReportWindow = { start_date: string; end_date: string }

const nextDay = (iso: string): string => new Date(Date.parse(iso) + 86_400_000).toISOString().slice(0, 10)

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

/** Runs `send` on a window, or answers no rows without sending anything when the range has none. */
export const forWindow = <T>(w: ReportWindow | null, send: (w: ReportWindow) => Promise<T[]>): Promise<T[]> =>
  w ? send(w) : Promise.resolve([])
