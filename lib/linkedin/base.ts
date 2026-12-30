import { smQuery, parseSmRows, DS_IDS } from '@/lib/supermetrics/client'
import { getClientBySlug } from '@/lib/db/queries'
import { parseDateRange, deriveCompareRange } from '@/lib/ga4/client'
import { bqEnabled, logBqFallback } from '@/lib/bq/backend'
import { readLinkedInMarts } from '@/lib/bq/linkedin'
import { BqUnavailable } from '@/lib/bq/errors'

type LiOpts = { filters?: string; settings?: Record<string, unknown>; maxRows?: number }

async function liveLinkedInQuery(accountId: string, envVar: string, fields: string[], dateRange: string, opts: LiOpts): Promise<Record<string, string>[]> {
  const apiKey = process.env[envVar]
  if (!apiKey) throw new Error(`Missing env var ${envVar}`)
  const { startDate, endDate } = parseDateRange(dateRange)
  const result = await smQuery({
    apiKey,
    dsId: DS_IDS.LINKEDIN,
    dsAccounts: accountId,
    fields,
    dateRange: `${startDate},${endDate}`,
    filters: opts.filters,
    settings: opts.settings,
    maxRows: opts.maxRows,
  })
  return parseSmRows(result)
}

export async function linkedinQuery(
  slug: string,
  fields: string[],
  dateRange: string,
  opts: LiOpts = {},
): Promise<Record<string, string>[]> {
  const client = await getClientBySlug(slug)
  const accountId = client?.linkedinConfig?.linkedinAdAccountId
  if (!accountId) throw new Error(`linkedin_config missing for ${slug}`)
  // On BigQuery there is no live fallback (C10): a miss throws and the part shows its error card. The page clips
  // its range to what the marts hold first (linkedinWindow). Reach and geography come from the by-range snapshots.
  if (bqEnabled('linkedin', slug)) {
    try {
      if (opts.filters || opts.settings) throw new BqUnavailable('unsupported', 'Supermetrics filters or settings have no mart equivalent')
      const { startDate, endDate } = parseDateRange(dateRange)
      return await readLinkedInMarts(accountId, fields, startDate, endDate, opts.maxRows)
    } catch (err) {
      logBqFallback('linkedin', slug, err, 'none')
      throw err
    }
  }
  const envVar = client.smApiKeyEnvVar
  if (!envVar) throw new Error(`sm_api_key_env_var missing for ${slug}`)
  return liveLinkedInQuery(accountId, envVar, fields, dateRange, opts)
}

export function resolveCompareIso(dateRange: string, compareRange: string | null): string | null {
  const r = deriveCompareRange(dateRange, compareRange)
  return r ? `${r.startDate},${r.endDate}` : null
}
