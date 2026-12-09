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

// Two wrappers over one cache entry each (same vendor, fn and version): they differ only in whether a failed
// lookup marks the page down. LinkedIn serves live on a miss, so its lookups are not health-critical.
const opts = { ttlSeconds: 3600, version: 'v1' } as const
const tableNewest = {
  critical: cached('bigquery', 'martFreshThrough', tableNewestImpl, opts),
  quiet: cached('bigquery', 'martFreshThrough', tableNewestImpl, { ...opts, healthCritical: false }),
}
const accountNewest = {
  critical: cached('bigquery', 'martAccountFreshThrough', accountNewestImpl, opts),
  quiet: cached('bigquery', 'martAccountFreshThrough', accountNewestImpl, { ...opts, healthCritical: false }),
}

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

export interface FreshnessOptions {
  /** False where a miss is served live (LinkedIn), so a failed lookup does not mark the page down. */
  healthCritical?: boolean
}

/**
 * The newest day `table` holds for one account (marts end at yesterday after the 08:00 UTC nightly): the older
 * of the table's own newest day (a build that stopped) and the account's (a pull that failed for it while the
 * other accounts loaded). Null when either is missing or not a YYYY-MM-DD day.
 * An account with nothing to report on its newest days reads as behind: never served short as complete.
 */
export async function freshThrough(table: string, account: string, { healthCritical = true }: FreshnessOptions = {}): Promise<string | null> {
  const which = healthCritical ? 'critical' : 'quiet'
  const [all, mine] = await Promise.all([
    tableNewest[which](table),
    accountNewest[which](ACCOUNT_DAY_FROM[table] ?? table, account),
  ])
  if (typeof all !== 'string' || !ISO.test(all) || typeof mine !== 'string' || !ISO.test(mine)) return null
  return mine < all ? mine : all
}

/** Throws `stale` unless the account's rows in `table` reach endDate, so a partial range is never served. */
export async function assertCovers(table: string, account: string, endDate: string, options?: FreshnessOptions): Promise<void> {
  const through = await freshThrough(table, account, options)
  if (!through || endDate > through) {
    throw new BqUnavailable('stale', `${table} holds account ${account} through ${through ?? 'nothing'}; range ends ${endDate}`)
  }
}
