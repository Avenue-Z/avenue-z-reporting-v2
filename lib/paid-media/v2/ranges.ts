// Comparison spans for the Paid Media pages (decision D13): exactly two
// comparisons, the previous period and the previous year. Compare logic is
// the shared deriveCompareRange; nothing is re-implemented here.
import { deriveCompareRange } from '@/lib/ga4/client'
import { resolveDateRange } from '@/lib/date-range'
import type { Level } from '@/lib/bq/paid-media'

/** ISO dates, inclusive. A span with end before start is EMPTY (see isEmptySpan). */
export interface Span { start: string; end: string }
export interface PaidRanges { current: Span; previous: Span; previousYear: Span }
export type Granularity = 'day' | 'week' | 'month'

const DAY_MS = 86_400_000

/** The one check for an empty span (end before start), as alignToFresh can produce. */
export function isEmptySpan(s: Span): boolean {
  return s.end < s.start
}

function toSpan(r: { startDate: string; endDate: string }): Span {
  return { start: r.startDate, end: r.endDate }
}

function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY_MS)
}

export function comparisonRanges(dateRange: string, compareRange: string | null): PaidRanges {
  const mode = !compareRange || compareRange === 'previous_year' ? 'previous_period' : compareRange
  const previous =
    deriveCompareRange(dateRange, mode) ?? deriveCompareRange(dateRange, 'previous_period')
  const previousYear = deriveCompareRange(dateRange, 'previous_year')
  if (!previous || !previousYear) {
    throw new Error(`comparisonRanges: cannot derive comparison spans from dateRange "${dateRange}"`)
  }
  return {
    current: toSpan(resolveDateRange(dateRange)),
    previous: toSpan(previous),
    previousYear: toSpan(previousYear),
  }
}

export function parseGranularity(v: string | undefined): Granularity {
  return v === 'week' || v === 'month' ? v : 'day'
}

/** The breakdown level from `?level=`; anything unknown is campaign. */
export function parseLevel(v: string | undefined): Level | 'market' {
  return v === 'ad_set' || v === 'ad' || v === 'market' ? v : 'campaign'
}

/** First day of the bucket holding `isoDate`; weeks start Monday. */
export function bucketStart(isoDate: string, g: Granularity): string {
  if (g === 'day') return isoDate
  if (g === 'month') return `${isoDate.slice(0, 7)}-01`
  const dow = new Date(`${isoDate}T00:00:00Z`).getUTCDay() // 0 = Sunday
  return addDays(isoDate, dow === 0 ? -6 : 1 - dow)
}

/**
 * Cut the current span to the data's freshness and shorten both comparison
 * spans by the same number of days from their ends, so a short current range
 * is never compared with a full prior one. A freshThrough before the current
 * start leaves an empty span (end before start), flagged truncated.
 */
export function alignToFresh(
  r: PaidRanges,
  freshThrough: string | null,
): PaidRanges & { truncated: boolean } {
  if (!freshThrough || freshThrough >= r.current.end) return { ...r, truncated: false }
  const cut = daysBetween(freshThrough, r.current.end)
  const shorten = (s: Span): Span => ({ start: s.start, end: addDays(s.end, -cut) })
  return {
    current: { start: r.current.start, end: freshThrough },
    previous: shorten(r.previous),
    previousYear: shorten(r.previousYear),
    truncated: true,
  }
}
