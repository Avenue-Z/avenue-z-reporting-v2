import { getClientBySlug } from '@/lib/db/queries'
import { bqEnabled, logBqFallback } from './backend'
import { BqUnavailable } from './errors'
import type { AdsWindow } from './googleads-window'
import { META_PAGE_TABLES, metaAccount, metaHistoryFrom } from './meta'
import { clipTo, isLate, oldestThrough, resolveIso } from './window'

/**
 * The part of `dateRange` the Meta marts can answer exactly (C2), as googleAdsWindow does for Google Ads.
 * The history floor is per account; an account whose history nobody verified is unavailable rather than
 * served as zeros. The newest day is the oldest of `tables`' newest days for the account (separate connector
 * jobs), so every part of the page ends on the same day: the Meta page reads the creative and geo marts, the
 * Overview the creative mart only. Switched off, or for a client that does not run Meta (the Overview asks
 * for every client), the range is untouched and nothing is logged.
 */
export async function metaWindow(slug: string, dateRange: string, tables: readonly string[] = META_PAGE_TABLES): Promise<AdsWindow> {
  if (!bqEnabled('meta', slug)) return { dateRange, notice: null }
  let range: { startDate: string; endDate: string }, floor: string, newest: { through: string; table: string }, account: string
  try {
    range = resolveIso(dateRange)
    const accountId = (await getClientBySlug(slug))?.metaConfig?.metaAdAccountId
    if (!accountId) return { dateRange, notice: null }
    account = metaAccount(accountId)
    const from = metaHistoryFrom(account)
    if (!from) throw new BqUnavailable('unsupported', `Meta account ${account} has no verified mart history`)
    floor = from
    newest = await oldestThrough(tables, account)
  } catch (err) {
    logBqFallback('meta', slug, err, 'none')
    return { dateRange: null, notice: { kind: 'unavailable' } }
  }
  if (isLate(newest.through)) {
    logBqFallback('meta', slug, new BqUnavailable('stale', `${newest.table} holds account ${account} through ${newest.through}`), 'none')
  }
  return clipTo(dateRange, range.startDate, range.endDate, floor, newest.through)
}
