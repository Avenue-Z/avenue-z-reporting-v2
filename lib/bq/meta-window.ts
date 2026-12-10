import { getClientBySlug } from '@/lib/db/queries'
import { bqEnabled, logBqFallback } from './backend'
import { BqUnavailable } from './errors'
import type { AdsNotice, AdsWindow } from './googleads-window'
import { META_PAGE_TABLES, metaAccount, metaHistoryFrom } from './meta'
import { clipTo, daysBefore, isLate, oldestThrough, resolveIso } from './window'

/**
 * The part of `dateRange` the Meta marts can answer exactly (C2), as googleAdsWindow does for Google Ads.
 * The history floor is per account; an account whose history nobody verified is unavailable rather than
 * served as zeros. The newest day is the oldest of `tables`' newest days for the account (separate connector
 * jobs), so every part of the page ends on the same day: the Meta page reads the creative and geo marts, the
 * Overview the creative mart only. Switched off, or for a client that does not run Meta (the Overview asks
 * for every client), the range is untouched and nothing is logged.
 *
 * A rolling preset (Last N Days) cut at its end keeps its N days: its start moves back with its end. The reach
 * snapshot stores each rolling preset as N days ending the day before its pull, and until the nightly lands
 * (00:00 to about 08:00 UTC) the marts end on that same day. So the window is exactly yesterday's stored row,
 * and the sums and reach cover the same days. Clipping the end alone left it a day short of every stored row,
 * and reach read "—" on every rolling preset, the page default included (finding 10, #513). A selection the
 * marts end before is not moved: it stays empty.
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
  // Only a selection the marts reach is moved: one they end before stays empty rather than showing days wholly
  // outside it (Thomas, #739).
  const n = /^last_(\d+)_days$/.exec(dateRange)
  const shift = n && range.endDate > newest.through && newest.through >= range.startDate
  const start = shift ? daysBefore(newest.through, Number(n[1]) - 1) : range.startDate
  return clipTo(dateRange, start, range.endDate, floor, newest.through)
}

/**
 * Whether `dateRange` is a preset whose end the window moved (the history floor untouched). Such a window has a
 * stored reach row once the snapshot and the marts are in step, so a miss is a wait, not a custom range: the
 * reach tiles say "waiting on today's snapshot" (finding 10). A custom range never has one, whatever the clip.
 */
export function presetCut(dateRange: string, notice: AdsNotice | null): boolean {
  return !/[,:]/.test(dateRange) && notice?.kind === 'clipped' && notice.through != null && notice.from == null && !notice.empty
}
