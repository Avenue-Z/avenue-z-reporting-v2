import { cached } from '@/lib/cache'
import { bqRows, martRef } from './client'
import { BqUnavailable } from './errors'

const ISO = /^\d{4}-\d{2}-\d{2}$/

async function tableNewestImpl(table: string): Promise<string | null> {
  const rows = await bqRows(`select cast(max(event_date) as string) as d from ${martRef(table)}`, {})
  return (rows[0]?.d as string | null | undefined) ?? null
}

async function accountNewestImpl(table: string, account: string): Promise<string | null> {
  const rows = await bqRows(
    `select cast(max(event_date) as string) as d from ${martRef(table)} where cast(ACCOUNT_ID as string) = @account`,
    { account },
  )
  return (rows[0]?.d as string | null | undefined) ?? null
}

// Health-critical: no source serves a miss live since C10, so a failed lookup is a part that is down.
const opts = { ttlSeconds: 3600, version: 'v1' } as const
const tableNewest = cached('bigquery', 'martFreshThrough', tableNewestImpl, opts)
const accountNewest = cached('bigquery', 'martAccountFreshThrough', accountNewestImpl, opts)

/**
 * Marts with no row for a day the account had nothing to report: Google Ads leaves out a conversion row for a
 * day with no conversions (Renaissance has no conversion rows on 79 of 215 days since May). Their account's
 * newest day comes from the dense mart pulled with them: the connector's one `pull()` per account and window
 * queries all seven Google Ads tables, so a failed pull writes none of them.
 */
const ACCOUNT_DAY_FROM: Record<string, string> = {
  mart_googleads_conversion_action: 'mart_googleads_campaign_performance',
  mart_googleads_keyword_conversion: 'mart_googleads_keyword_performance',
  mart_googleads_geo_conversion: 'mart_googleads_geo_performance',
}

/**
 * The newest day `table` holds for one account (marts end at yesterday after the 08:00 UTC nightly): the older
 * of the table's own newest day (a build that stopped) and the account's (a pull that failed for it while the
 * other accounts loaded). Null when either is missing or not a YYYY-MM-DD day.
 * An account with nothing to report on its newest days reads as behind: never served short as complete.
 */
export async function freshThrough(table: string, account: string): Promise<string | null> {
  const [all, mine] = await Promise.all([
    tableNewest(table),
    accountNewest(ACCOUNT_DAY_FROM[table] ?? table, account),
  ])
  if (typeof all !== 'string' || !ISO.test(all) || typeof mine !== 'string' || !ISO.test(mine)) return null
  return mine < all ? mine : all
}

/** Throws `stale` unless the account's rows in `table` reach endDate, so a partial range is never served. */
export async function assertCovers(table: string, account: string, endDate: string): Promise<void> {
  const through = await freshThrough(table, account)
  if (!through || endDate > through) {
    throw new BqUnavailable('stale', `${table} holds account ${account} through ${through ?? 'nothing'}; range ends ${endDate}`)
  }
}
