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
/** Rows requested, busiest paths first (Profound's maximum per request is 50,000). */
export const ROW_LIMIT = 50_000
/** Paths kept after filtering, busiest first. Together with MAX_PATH_BYTES this keeps
 *  the cached result under Next's 2 MB data-cache limit (real paths average about 52
 *  bytes); a bigger result isn't cached at all and every render would re-query Profound. */
export const MAX_PATHS = 15_000
/** Byte budget for the kept paths. Paths come from bot requests, so a scanner can
 *  send long junk URLs; the budget bounds the size, not just the count. */
export const MAX_PATH_BYTES = 1_200_000
/** Longer paths (in UTF-8 bytes) are junk (probes, encoded payloads), not pages a person reads. */
export const MAX_PATH_LENGTH = 512

const AI_FILTER = [{ field: 'bot_type', operator: 'in', value: [...AI_BOT_TYPES] }]

type BotsRow = { metrics: number[]; dimensions: (string | null)[] }

export type ProfoundCrawlerVisits =
  /** `from` is the start actually measured: the requested start, or Profound's first tracked day if later. */
  | { status: 'ok'; domain: string; byPath: Record<string, number>; from: string }
  /** Profound's tracking of this site starts after the requested range ends. */
  | { status: 'not-tracked-yet'; trackedFrom: string }
  | { status: 'not-connected' }

const NON_PAGE_PREFIXES = ['/sitemap', '/wp-json', '/wp-content', '/wp-includes', '/wp-admin', '/feed', '/xmlrpc.php']
// `.php` isn't listed: some sites serve their pages as .php. WordPress's own
// scripts (wp-login.php, wp-cron.php, ...) are matched by WP_SCRIPT instead.
const NON_PAGE_EXTENSION = /\.(txt|xml|json|js|mjs|css|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|eot|mp4|webm|mp3|pdf|zip|gz|env|ya?ml|ini|log|bak|sql|key)$/
const WP_SCRIPT = /(^|\/)wp-[a-z-]+\.php$/

/** True for paths that aren't pages a person reads: robots.txt, sitemaps, WordPress internals, feeds, static files. */
export function isNonPagePath(key: string): boolean {
  if (NON_PAGE_PREFIXES.some((p) => key === p || key.startsWith(`${p}/`) || key.startsWith(p + '_') || key.startsWith(p + '.'))) return true
  if (key.endsWith('/feed')) return true
  return NON_PAGE_EXTENSION.test(key) || WP_SCRIPT.test(key)
}

/** Visits per page keyed by urlJoinKey, so `/page` and `/page/` count as one page.
 *  Non-page and over-long paths are dropped; the busiest pages are kept, up to
 *  `maxPaths` pages and MAX_PATH_BYTES of JSON. */
export function crawlerVisitsByPath(rows: BotsRow[], maxPaths = MAX_PATHS): Record<string, number> {
  return busiestPages(rows, maxPaths).byPath
}

function busiestPages(rows: BotsRow[], maxPaths: number): { byPath: Record<string, number>; trimmed: boolean } {
  const merged = new Map<string, number>()
  for (const r of rows) {
    const key = urlJoinKey(r.dimensions[0])
    const count = r.metrics[0]
    if (!key || Buffer.byteLength(key) > MAX_PATH_LENGTH || isNonPagePath(key) || typeof count !== 'number' || !Number.isFinite(count)) continue
    merged.set(key, (merged.get(key) ?? 0) + count)
  }
  const entries = [...merged].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
  const out: Record<string, number> = {}
  let kept = 0
  let bytes = 0
  for (const [key, count] of entries) {
    bytes += Buffer.byteLength(JSON.stringify(key)) + String(count).length + 2 // "key":count, in UTF-8 bytes
    if (kept >= maxPaths || bytes > MAX_PATH_BYTES) break
    out[key] = count
    kept++
  }
  return { byPath: out, trimmed: kept < entries.length }
}

async function postBots(clientSlug: string, domain: string, key: string, body: Record<string, unknown>): Promise<{ info?: { total_rows?: number }; data: BotsRow[] } | 'forbidden'> {
  const res = await fetch(URL_BOTS, {
    method: 'POST',
    headers: { 'X-API-Key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ domain, filters: AI_FILTER, ...body }),
    cache: 'no-store', // the cached() wrapper below keeps the trimmed per-page result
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

  const page = await postBots(clientSlug, domain, key, {
    start_date: from,
    end_date: `${endDate} 23:59:59`, // a bare date is midnight, which would drop the last day
    metrics: ['count'],
    dimensions: ['path'],
    order_by: { count: 'desc', path: 'asc' }, // busiest first; path makes ties deterministic
    pagination: { limit: ROW_LIMIT },
  })
  if (page === 'forbidden') return { status: 'not-connected' }
  const { byPath, trimmed } = busiestPages(page.data, MAX_PATHS)
  const total = page.info?.total_rows
  if (trimmed || (typeof total === 'number' && total > page.data.length)) {
    console.warn(`[profound] crawler visits ${clientSlug} (${domain}): ${total ?? page.data.length} paths, kept the ${Object.keys(byPath).length} busiest pages`)
  }
  return { status: 'ok', domain, byPath, from }
}

export const getProfoundCrawlerVisits = cached('profound', 'getProfoundCrawlerVisits', getProfoundCrawlerVisitsImpl, {
  version: 'v3',
  extractTags: ([slug]) => ({ client: slug }),
  // One chart on the page: a Profound outage shouldn't mark Content Impact down,
  // and a failure is replayed for a minute instead of re-sent on every render.
  healthCritical: false,
  negativeTtlSeconds: 60,
})
