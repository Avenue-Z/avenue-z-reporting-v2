export type ReportWindow = { start_date: string; end_date: string }

const nextDay = (iso: string): string => new Date(Date.parse(iso) + 86_400_000).toISOString().slice(0, 10)

// en-CA writes a date as YYYY-MM-DD.
const EASTERN_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })

/** Today as Profound counts it: its day turns at midnight US Eastern, and it answers 422 for a later end date. */
export const profoundToday = (now: Date = new Date()): string => EASTERN_DATE.format(now)

/**
 * The dates to send Profound for an inclusive range. It leaves `end_date` out, so the end is sent as the next day, but never
 * after its today. It refuses a start that equals the end (422), so a range with no finished day is null: send nothing.
 * Taken from dev, where every report goes through this. Here only the year-to-date trend does.
 */
export function profoundReportWindow(range: { startDate: string; endDate: string }, today: string = profoundToday()): ReportWindow | null {
  const end = nextDay(range.endDate) < today ? nextDay(range.endDate) : today
  return range.startDate < end ? { start_date: range.startDate, end_date: end } : null
}
