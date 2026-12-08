// AI crawler visits per page, from Profound's bot traffic report, for the
// Content Impact "AI crawler visits vs. human visits" chart.
//
// POST /v2/reports/bots, one row per page, counting only Profound's AI bot
// types (assistant, training, agent). Search-engine indexers (Googlebot,
// Bingbot, Meta's web indexer) are left out: the chart is about AI crawlers.
// The site is the client's `domain` column; a client without one, or a site
// our Profound account can't see (403), is "not connected", not an error.
import { cached } from '@/lib/cache'
import { getClientBySlug } from '@/lib/db/queries'
import { urlJoinKey } from '@/lib/url'

const URL_BOTS = 'https://api.tryprofound.com/v2/reports/bots'
const REQUEST_TIMEOUT_MS = 15_000

/** Profound bot types counted as AI crawlers. `index` (search engines) is left out. */
export const AI_BOT_TYPES = ['ai_assistant', 'ai_training', 'ai_agent'] as const
/** Rows per request (Profound's maximum is 50,000). */
export const PAGE_LIMIT = 50_000
/** Bounds the paging loop: past this many pages the result is marked incomplete. */
export const MAX_PAGES = 4

type BotsRow = { metrics: number[]; dimensions: (string | null)[] }

export type ProfoundCrawlerVisits =
  | { status: 'ok'; byPath: Record<string, number>; complete: boolean }
  | { status: 'not-connected' }

/** Visits per page keyed by urlJoinKey, so `/page` and `/page/` count as one page. */
export function crawlerVisitsByPath(rows: BotsRow[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rows) {
    const key = urlJoinKey(r.dimensions[0])
    const count = r.metrics[0]
    if (!key || typeof count !== 'number' || !Number.isFinite(count)) continue
    out[key] = (out[key] ?? 0) + count
  }
  return out
}

async function getProfoundCrawlerVisitsImpl(clientSlug: string, startDate: string, endDate: string): Promise<ProfoundCrawlerVisits> {
  const domain = (await getClientBySlug(clientSlug))?.domain
  if (!domain) return { status: 'not-connected' }
  const key = process.env.PROFOUND_AI_ACCESS_TOKEN
  if (!key) throw new Error('Missing env var: PROFOUND_AI_ACCESS_TOKEN')

  const rows: BotsRow[] = []
  for (let pageNo = 0; pageNo < MAX_PAGES; pageNo++) {
    const res = await fetch(URL_BOTS, {
      method: 'POST',
      headers: { 'X-API-Key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain,
        start_date: startDate,
        // A bare date means midnight, which would drop the range's last day.
        end_date: `${endDate} 23:59:59`,
        metrics: ['count'],
        dimensions: ['path'],
        filters: [{ field: 'bot_type', operator: 'in', value: [...AI_BOT_TYPES] }],
        order_by: { count: 'desc' },
        pagination: { limit: PAGE_LIMIT, offset: pageNo * PAGE_LIMIT },
      }),
      cache: 'no-store', // the cached() wrapper below keeps the small per-page result
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (res.status === 403) return { status: 'not-connected' }
    if (!res.ok) {
      console.error(`[profound] crawler visits ${clientSlug} (${domain}): ${res.status}`, (await res.text()).slice(0, 300))
      throw new Error(`Profound crawler visits failed for ${clientSlug}: ${res.status}`)
    }
    const json = (await res.json()) as { info?: { total_rows?: number }; data?: BotsRow[] }
    if (!Array.isArray(json.data)) throw new Error(`Profound crawler visits for ${clientSlug}: response has no data array`)
    rows.push(...json.data)
    const total = json.info?.total_rows
    if (json.data.length < PAGE_LIMIT || (typeof total === 'number' && rows.length >= total)) {
      return { status: 'ok', byPath: crawlerVisitsByPath(rows), complete: true }
    }
  }
  console.warn(`[profound] crawler visits ${clientSlug}: stopped at ${MAX_PAGES * PAGE_LIMIT} pages; least-crawled pages left out`)
  return { status: 'ok', byPath: crawlerVisitsByPath(rows), complete: false }
}

export const getProfoundCrawlerVisits = cached('profound', 'getProfoundCrawlerVisits', getProfoundCrawlerVisitsImpl, {
  version: 'v1',
  extractTags: ([slug]) => ({ client: slug }),
})
