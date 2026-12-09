import { resolveDateRange } from '@/lib/date-range'

export interface OverviewWindow {
  /** What every channel on the Overview is fetched over; null when the channels share no day (fetch nothing). */
  dateRange: string | null
  /** The shared days, when they are fewer than the page's range; null when the page range is shown whole. */
  shared: { start: string; end: string } | null
}

/**
 * The days every channel on the Paid Media Overview can show (#461 finding 1, #466 finding 2). On BigQuery a
 * channel's own range is cut to what its marts hold (googleAdsWindow, metaWindow), and blending channels cut
 * to different days would add, say, 7 days of Paid Search to 3 days of Meta under a 7-day label. So every
 * channel, its prior period and the trend are fetched over the days they all cover, and the page says which.
 * A channel that fetches nothing (null) is left out: it does not report, so the blend blanks as it always has.
 * With every source off BigQuery each channel's range is the page's, which comes back untouched and unparsed,
 * so a malformed range the page rendered before still renders (#643 review).
 */
export function overviewWindow(dateRange: string, channelRanges: Array<string | null>): OverviewWindow {
  // Nothing narrowed (every source off BigQuery): hand the range back without parsing it.
  if (channelRanges.every((r) => r == null || r === dateRange)) return { dateRange, shared: null }
  const page = resolveDateRange(dateRange)
  let start = page.startDate
  let end = page.endDate
  for (const r of channelRanges) {
    if (r == null) continue
    const c = resolveDateRange(r)
    if (c.startDate > start) start = c.startDate
    if (c.endDate < end) end = c.endDate
  }
  if (start === page.startDate && end === page.endDate) return { dateRange, shared: null }
  return { dateRange: start > end ? null : `custom:${start},${end}`, shared: { start, end } }
}
