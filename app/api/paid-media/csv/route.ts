// One Paid Media table as CSV (pilot A11). Staff only in phase 1. It takes the page's own params and calls the page's own
// loaders, so the rows match the table exactly. Numbers are raw; a missing number is an empty cell.
import { type NextRequest } from 'next/server'
import { auth } from '@/auth'
import { toCsv } from '@/lib/csv'
import { viewerForRole } from '@/lib/organic-social/reporting-months'
import type { Level } from '@/lib/bq/paid-media'
import { getClientBySlug } from '@/lib/db/queries'
import { getChannelTab, getExecSummary } from '@/lib/paid-media/v2/data'
import { metricValue } from '@/lib/paid-media/v2/metrics'
import { comparisonRanges, parseGranularity } from '@/lib/paid-media/v2/ranges'
import { breakdownCsvTable, channelsCsvTable, trendCsvTable } from '@/lib/paid-media/v2/tables'
import { usesPaidMediaV2 } from '@/lib/paid-media/v2/tabs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TABLES = ['channels', 'trend', 'breakdown'] as const
const LEVELS = ['campaign', 'ad_set', 'ad', 'market'] as const
const CHANNELS = ['meta', 'google-ads'] as const
type Table = (typeof TABLES)[number]
const SLUG = /^[a-z0-9-]+$/
const NO_STORE = { 'Cache-Control': 'no-store' }

const text = (status: number, body: string) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...NO_STORE } })
const oneOf = <T extends string>(set: readonly T[], v: string | null): v is T => v !== null && (set as readonly string[]).includes(v)

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user || viewerForRole(session.user.role) !== 'team') return text(403, 'Forbidden')

  const q = req.nextUrl.searchParams
  const table = q.get('table')
  if (!oneOf(TABLES, table)) return text(400, 'Unknown table')
  const levelParam = q.get('level')
  if (levelParam !== null && !oneOf(LEVELS, levelParam)) return text(400, 'Unknown level')
  const channelParam = q.get('channel')
  if (channelParam !== null && !oneOf(CHANNELS, channelParam)) return text(400, 'Unknown channel')

  const slug = q.get('client') ?? ''
  const client = SLUG.test(slug) ? await getClientBySlug(slug) : null
  if (!client || !usesPaidMediaV2(client, 'internal')) return text(404, 'Not found')
  // A channel tab exists only for a channel the config lists (as the sidebar and the page show it).
  if (channelParam && !client.paidMediaConfig?.channels.includes(channelParam)) return text(404, 'Not found')

  const dateRange = q.get('dateRange') || 'last_30_days'
  const compareRange = q.get('compareRange') || null
  const grain = parseGranularity(q.get('grain') ?? undefined)
  let ranges
  try {
    ranges = comparisonRanges(dateRange, compareRange)
  } catch {
    return text(400, 'Unknown date range')
  }

  let out: { header: string[]; rows: (string | null)[][] }
  if (table === 'channels' || (table === 'trend' && !channelParam)) {
    const s = await getExecSummary(client, ranges, grain, new Date().toISOString().slice(0, 10))
    out = table === 'channels' ? channelsCsvTable(s) : trendCsvTable(s.trend)
  } else {
    if (!channelParam) return text(400, 'A channel is required')
    const level = (levelParam ?? 'campaign') as Level | 'market'
    const campaign = q.get('campaign') ?? ''
    const adset = q.get('adset') ?? ''
    const t = await getChannelTab(client, channelParam, ranges, grain, { level, ...(campaign ? { campaignId: campaign } : {}), ...(adset ? { adSetId: adset } : {}) })
    out = table === 'breakdown'
      ? breakdownCsvTable(channelParam, t.breakdown)
      : trendCsvTable(t.trend.map((b) => ({ bucket: b.bucket, spend: b.current.spend, revenue: b.current.revenue, purchases: b.current.purchases, roas: metricValue('roas', b.current), cpa: metricValue('cpa', b.current) })))
  }

  const name = `${client.slug}-paid-media-${table satisfies Table}-${ranges.current.start}-${ranges.current.end}.csv`
  return new Response(toCsv(out.header, out.rows), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, ...NO_STORE },
  })
}
