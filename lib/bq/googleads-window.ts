import { getClientBySlug } from '@/lib/db/queries'
import { bqEnabled, logBqFallback } from './backend'
import { BqUnavailable } from './errors'
import { AW_PAGE_TABLES, awHistoryFrom } from './googleads'
import { clipTo, isLate, oldestThrough, resolveIso } from './window'

/**
 * Why the Google Ads numbers on screen are not the whole range asked for.
 * `clipped`: the range was cut to what the warehouse holds — `from` is the history floor when the start
 * moved, `through` the newest day when the end moved, `empty` when nothing of the range is left, `late` when
 * the end moved because the marts are behind schedule (not just because the range reaches today).
 * `unavailable`: BigQuery could not say what it holds, so nothing is shown.
 * `reach`: the sums are shown but reach and frequency are not, for a stale snapshot or a failed read (C4).
 */
export type AdsNotice =
  | { kind: 'clipped'; from: string | null; through: string | null; empty: boolean; late: boolean }
  | { kind: 'unavailable' }
  | { kind: 'reach'; reason: 'delayed' | 'unavailable' }

/** `dateRange` is what every Google Ads fetcher on the page is given; null means fetch nothing. */
export interface AdsWindow { dateRange: string | null; notice: AdsNotice | null }

/**
 * The part of `dateRange` the Google Ads marts can answer exactly for this client's account (C3). With the
 * source on BigQuery there is no live fallback: a range ending after the newest day the account's rows reach
 * in `tables` ends on the oldest of those days, a range starting before the account floor (awHistoryFrom)
 * starts on it, and the notice says so. Switched off, the range is untouched, and the database is not asked.
 * `tables` are the marts the page reads: the Paid Search page every one, the Overview only its own.
 */
export async function googleAdsWindow(slug: string, dateRange: string, tables: readonly string[] = AW_PAGE_TABLES): Promise<AdsWindow> {
  if (!bqEnabled('googleads', slug)) return { dateRange, notice: null }
  let range: { startDate: string; endDate: string }, floor: string, newest: { through: string; table: string }, accountId: string
  try {
    range = resolveIso(dateRange)
    // A lookup failure is unavailable like any other: never an unclipped range.
    const id = (await getClientBySlug(slug))?.paidSearchConfig?.googleAdsAccountId
    if (!id) throw new BqUnavailable('unsupported', `${slug} has no Google Ads account id`)
    accountId = id
    floor = awHistoryFrom(accountId)
    newest = await oldestThrough(tables, accountId)
  } catch (err) {
    logBqFallback('googleads', slug, err, 'none')
    return { dateRange: null, notice: { kind: 'unavailable' } }
  }
  if (isLate(newest.through)) {
    logBqFallback('googleads', slug, new BqUnavailable('stale', `${newest.table} holds account ${accountId} through ${newest.through}`), 'none')
  }
  return clipTo(dateRange, range.startDate, range.endDate, floor, newest.through)
}
