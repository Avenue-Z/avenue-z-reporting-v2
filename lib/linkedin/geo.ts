import { linkedinQuery } from './base'
import type { LinkedInGeoRow } from './types'
import { REACH_STATE_KEY, type ReachState } from '@/lib/bq/reach'

export function transformLinkedInGeo(rows: Record<string, string>[]): LinkedInGeoRow[] {
  const num = (r: Record<string, string>, id: string) => Number(r[id] || 0)
  return rows
    .map((r): LinkedInGeoRow => ({
      region: r.memberRegion,
      spend: num(r, 'spend'),
      impressions: num(r, 'impressions'),
      clicks: num(r, 'clicks'),
      leads: num(r, 'oneClickLeads'),
    }))
    .sort((a, b) => b.spend - a.spend)
    .slice(0, 15)
}

/** The top regions, or, on BigQuery, why there are none for this window (lib/bq/reach: a custom range, stale, failed). */
export async function getLinkedInGeoRows(slug: string, dateRange: string): Promise<LinkedInGeoRow[] | ReachState> {
  const rows = await linkedinQuery(slug, ['memberRegion', 'spend', 'impressions', 'clicks', 'oneClickLeads'], dateRange, { maxRows: 500 })
  return (rows[0]?.[REACH_STATE_KEY] as ReachState | undefined) ?? transformLinkedInGeo(rows)
}
