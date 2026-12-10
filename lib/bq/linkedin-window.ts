import { getClientBySlug } from '@/lib/db/queries'
import { bqEnabled, logBqFallback } from './backend'
import { BqUnavailable } from './errors'
import type { AdsWindow } from './googleads-window'
import { LI_TABLES, linkedinHistoryFrom } from './linkedin'
import { clipTo, isLate, oldestThrough, resolveIso } from './window'

/**
 * The part of `dateRange` the LinkedIn marts can answer exactly (C10), as metaWindow does for Meta. Since C10 a
 * LinkedIn miss on BigQuery is never served live, so a range ending today (This Week, Month, Quarter, Year) ends
 * on the older of the two marts' newest days for the account, a range starting before the account floor starts
 * on it, and the notice says so. An account whose history nobody verified is unavailable rather than served as
 * zeros. Switched off, or for a client that does not run LinkedIn (the Overview asks for every client), the range
 * is untouched and nothing is logged.
 */
export async function linkedinWindow(slug: string, dateRange: string): Promise<AdsWindow> {
  if (!bqEnabled('linkedin', slug)) return { dateRange, notice: null }
  let range: { startDate: string; endDate: string }, floor: string, newest: { through: string; table: string }, account: string
  try {
    range = resolveIso(dateRange)
    // A lookup failure is unavailable like any other: never an unclipped range.
    const accountId = (await getClientBySlug(slug))?.linkedinConfig?.linkedinAdAccountId
    if (!accountId) return { dateRange, notice: null }
    account = accountId
    const from = linkedinHistoryFrom(account)
    if (!from) throw new BqUnavailable('unsupported', `LinkedIn account ${account} has no verified mart history`)
    floor = from
    newest = await oldestThrough(LI_TABLES, account)
  } catch (err) {
    logBqFallback('linkedin', slug, err, 'none')
    return { dateRange: null, notice: { kind: 'unavailable' } }
  }
  if (isLate(newest.through)) {
    logBqFallback('linkedin', slug, new BqUnavailable('stale', `${newest.table} holds account ${account} through ${newest.through}`), 'none')
  }
  return clipTo(dateRange, range.startDate, range.endDate, floor, newest.through)
}
