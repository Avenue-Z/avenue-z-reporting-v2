// AI crawler visits per page, from Profound's bot traffic report, for the
// Content Impact "AI crawler visits vs. human visits" chart.
//
// POST /v2/reports/bots, one row per page, counting only Profound's AI bot
// types (assistant, training, agent). Search-engine indexers (Googlebot,
// Bingbot, Meta's web indexer) are left out: the chart is about AI crawlers.
// Non-page paths (robots.txt, sitemaps, WordPress internals, static files) are
// dropped. The site is the client's `domain` column; a client without one, or a
// site our Profound account can't see (403), is "not connected", not an error.
// A range that starts before Profound's first tracked day is clamped to it, so
// the chart never reads untracked days as "no visits".
import { cached } from '@/lib/cache'
import { getClientBySlug } from '@/lib/db/queries'
import { urlJoinKey } from '@/lib/url'

const URL_BOTS = 'https://api.tryprofound.com/v2/reports/bots'
const REQUEST_TIMEOUT_MS = 15_000

/** Profound bot types counted as AI crawlers. `index` (search engines) is left out. */
export const AI_BOT_TYPES = ['ai_assistant', 'ai_training', 'ai_agent'] as const
/** Rows per request (Profound's maximum is 50,000). */
export const PAGE_LIMIT = 50_000
/** Bounds the paging loop; past this many pages the least-crawled paths are left out (and logged). */
export const MAX_PAGES = 4

const AI_FILTER = [{ field: 'bot_type', operator: 'in', value: [...AI_BOT_TYPES] }]

type BotsRow = { metrics: number[]; dimensions: (string | null)[] }

export type ProfoundCrawlerVisits =
  /** `from` is the start actually measured: the requested start, or Profound's first tracked day if later. */
  | { status: 'ok'; domain: string; byPath: Record<string, number>; from: string }
  /** Profound's tracking of this site starts after the requested range ends. */
  | { status: 'not-tracked-yet'; trackedFrom: string }
  | { status: 'not-connected' }

const NON_PAGE_PREFIXES = ['/sitemap', '/wp-json', '/wp-content', '/wp-includes', '/wp-admin', '/feed', '/xmlrpc.php']
const NON_PAGE_EXTENSION = /\.(txt|xml|json|js|mjs|css|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|eot|mp4|webm|mp3|pdf|zip|gz|php|env|ya?ml|ini|log|bak|sql|key)$/

/** True for paths that aren't pages a person reads: robots.txt, sitemaps, WordPress internals, feeds, static files. */
export function isNonPagePath(key: string): boolean {
  if (NON_PAGE_PREFIXES.some((p) => key === p || key.startsWith(`${p}/`) || key.startsWith(p + '_') || key.startsWith(p + '.'))) return true
  if (key.endsWith('/feed')) return true
  return NON_PAGE_EXTENSION.test(key)
}

/** Visits per page keyed by urlJoinKey, so `/page` and `/page/` count as one page. Non-page paths are dropped. */
export function crawlerVisitsByPath(rows: BotsRow[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rows) {
    const key = urlJoinKey(r.dimensions[0])
    const count = r.metrics[0]
    if (!key || isNonPagePath(key) || typeof count !== 'number' || !Number.isFinite(count)) continue
    out[key] = (out[key] ?? 0) + count
  }
  return out
}

async function postBots(clientSlug: string, domain: string, key: string, body: Record<string, unknown>): Promise<{ info?: { total_rows?: number }; data: BotsRow[] } | 'forbidden'> {
  const res = await fetch(URL_BOTS, {
    method: 'POST',
    headers: { 'X-API-Key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ domain, filters: AI_FILTER, ...body }),
    cache: 'no-store', // the cached() wrapper below keeps the small per-page result
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (res.status === 403) return 'forbidden'
  if (!res.ok) {
    console.error(`[profound] crawler visits ${clientSlug} (${domain}): ${res.status}`, (await res.text()).slice(0, 300))
    throw new Error(`Profound crawler visits failed for ${clientSlug}: ${res.status}`)
  }
  const json = (await res.json()) as { info?: { total_rows?: number }; data?: BotsRow[] }
  if (!Array.isArray(json.data)) throw new Error(`Profound crawler visits for ${clientSlug}: response has no data array`)
  return { info: json.info, data: json.data }
}

async function getProfoundCrawlerVisitsImpl(clientSlug: string, startDate: string, endDate: string): Promise<ProfoundCrawlerVisits> {
  const domain = (await getClientBySlug(clientSlug))?.domain
  if (!domain) return { status: 'not-connected' }
  const key = process.env.PROFOUND_AI_ACCESS_TOKEN
  if (!key) throw new Error('Missing env var: PROFOUND_AI_ACCESS_TOKEN')

  // First day Profound has AI crawler data for this site (end_date omitted = now).
  const first = await postBots(clientSlug, domain, key, {
    start_date: '2020-01-01',
    metrics: ['count'],
    dimensions: ['date'],
    date_interval: 'day',
    order_by: { date: 'asc' },
    pagination: { limit: 1 },
  })
  if (first === 'forbidden') return { status: 'not-connected' }
  const trackedFrom = first.data[0]?.dimensions[0]?.slice(0, 10) ?? null
  if (trackedFrom && trackedFrom > endDate) return { status: 'not-tracked-yet', trackedFrom }
  const from = trackedFrom && trackedFrom > startDate ? trackedFrom : startDate

  const rows: BotsRow[] = []
  for (let pageNo = 0; pageNo < MAX_PAGES; pageNo++) {
    const page = await postBots(clientSlug, domain, key, {
      start_date: from,
      end_date: `${endDate} 23:59:59`, // a bare date is midnight, which would drop the last day
      metrics: ['count'],
      dimensions: ['path'],
      order_by: { count: 'desc', path: 'asc' }, // path breaks ties so offset paging is stable
      pagination: { limit: PAGE_LIMIT, offset: pageNo * PAGE_LIMIT },
    })
    if (page === 'forbidden') return { status: 'not-connected' }
    rows.push(...page.data)
    const total = page.info?.total_rows
    if (page.data.length < PAGE_LIMIT || (typeof total === 'number' && rows.length >= total)) {
      return { status: 'ok', domain, byPath: crawlerVisitsByPath(rows), from }
    }
  }
  console.warn(`[profound] crawler visits ${clientSlug}: stopped at ${MAX_PAGES * PAGE_LIMIT} paths; least-crawled paths left out`)
  return { status: 'ok', domain, byPath: crawlerVisitsByPath(rows), from }
}

export const getProfoundCrawlerVisits = cached('profound', 'getProfoundCrawlerVisits', getProfoundCrawlerVisitsImpl, {
  version: 'v2',
  extractTags: ([slug]) => ({ client: slug }),
  // One chart on the page: a Profound outage shouldn't mark Content Impact down,
  // and a failure is replayed for a minute instead of re-sent on every render.
  healthCritical: false,
  negativeTtlSeconds: 60,
})
