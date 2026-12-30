// The date windows of the AEO views that used to be "year to date" (issue 882). A year to date is empty on Jan 1, so those
// views went blank at New Year, from 7 PM New York on Dec 31 when the UTC year turns.
import { profoundToday } from '@/lib/profound/report-window'

/** The range for AEO figures that do not follow the page's date picker: the Executive Overview and Demand Overview cards,
 *  PR Influence's editorial domains and the report generator. Twelve months, so January is as full as December. */
export const AEO_REFERENCE_RANGE = 'last_365_days'

const DAY_MS = 86_400_000
/** Full Monday to Sunday weeks a new year needs before its own trend replaces last year's. */
const MIN_FULL_WEEKS = 4

export type TrendWindow = {
  /** Inclusive. Reaches back to last January while last year may still be shown. */
  startDate: string
  endDate: string
  /** The year in New York. */
  year: number
  /** Last year, while the new one is too short for a trend; null for the rest of the year. */
  lastYearCandidate: number | null
}

/**
 * The visibility trend chart's window. It is always year to date (FB-022, FB-024), except until the new year has four full
 * weeks (Feb 1 in 2027), when it also reaches over last year so trendRowsToShow can pick. The year turns at midnight New York.
 */
export function trendWindow(now: Date = new Date()): TrendWindow {
  const today = profoundToday(now) // US Eastern
  const year = Number(today.slice(0, 4))
  const jan1 = Date.UTC(year, 0, 1)
  const firstMonday = jan1 + ((8 - new Date(jan1).getUTCDay()) % 7) * DAY_MS
  const lastYearCandidate = Date.parse(today) < firstMonday + MIN_FULL_WEEKS * 7 * DAY_MS ? year - 1 : null
  // The UTC date is a day ahead of New York every evening; on Dec 31 it must not pull the new year in.
  const utcToday = now.toISOString().slice(0, 10)
  const yearEnd = `${year}-12-31`
  return { startDate: `${lastYearCandidate ?? year}-01-01`, endDate: utcToday < yearEnd ? utcToday : yearEnd, year, lastYearCandidate }
}

/** For the cache key of whatever draws the trend: it turns at midnight New York, the key's own date at midnight UTC (issue 885).
 *  Both parts are needed. The start is the same on either side of New Year, and the year on either side of Feb 1. */
export function trendKey(): string {
  const w = trendWindow()
  return `${w.year} from ${w.startDate}`
}

/**
 * The rows the chart draws: one year, never a mix. Early in a year that is last year, but only while it has more days of data
 * than this one, so a client tracked only since New Year gets its January and not an empty chart. `lastYear` names the year
 * for the chart's label; null means year to date.
 */
export function trendRowsToShow<T>(rows: T[], dateOf: (row: T) => string | null | undefined, w: TrendWindow): { rows: T[]; lastYear: number | null } {
  if (w.lastYearCandidate === null) return { rows, lastYear: null }
  const of = (year: number) => rows.filter((r) => dateOf(r)?.startsWith(`${year}-`))
  const days = (some: T[]) => new Set(some.map((r) => dateOf(r)!.slice(0, 10))).size
  const last = of(w.lastYearCandidate)
  const current = of(w.year)
  return days(last) > days(current) ? { rows: last, lastYear: w.lastYearCandidate } : { rows: current, lastYear: null }
}
