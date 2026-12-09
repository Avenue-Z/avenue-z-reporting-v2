// ─── Peec Agent Analytics Client ─────────────────────────────────────────────
//
// Reads AI bot crawl data from the Peec customer API.
// Uses the CUSTOMER key (skc-) — separate from the brand-visibility pitch key.
//
// ACTUAL API shape (verified live against Avenue Z project):
//
//   GET /customer/v1/agent-analytics/logs?project_id=...&start_date=...&end_date=...
//     Returns { data: RawLog[], totalCount: number }
//     Each log entry: bot_id, timestamp, request_method, request_host,
//       request_path, response_status, user_agent, client_ip, referer
//
//   GET /customer/v1/agent-analytics/visits?project_id=...&start_date=...&end_date=...
//     Returns { data: [{ visits: N }], totalCount: 1 }
//     Only aggregate total — NOT per-bot breakdown.
//
//   GET /customer/v1/agent-analytics/bots (no project filter)
//     Returns a STATIC CATALOG of known AI bots — NOT per-project visit data.
//     Used only to enrich bot display names.
//
// The /logs endpoint is the authoritative source for all per-bot analytics.
// We aggregate logs client-side to produce per-bot stats, top paths, etc.
//
// Env vars:
//   PEEC_AI_CUSTOMER_TOKEN                          — skc- key (shared)
//   PEEC_AI_CUSTOMER_PROJECT_ID_{SLUG_UPPER}        — per-client project ID
//     e.g. PEEC_AI_CUSTOMER_PROJECT_ID_AVENUE_Z=or_043ae735-...
// ─────────────────────────────────────────────────────────────────────────────

import { getClientBySlug } from '@/lib/db/queries'
import { cached } from '@/lib/cache'
import { peecFetch } from '@/lib/peec/client'

// ── Config / auth ─────────────────────────────────────────────────────────────

const BASE_URL = 'https://api.peec.ai/customer/v1'

function getCustomerToken(): string {
  const t = process.env.PEEC_AI_CUSTOMER_TOKEN
  if (!t) throw new Error('Missing env var: PEEC_AI_CUSTOMER_TOKEN')
  return t
}

// Project IDs come from the database — not secrets, no per-client env var needed.
async function getProjectId(clientSlug: string): Promise<string> {
  const config = await getClientBySlug(clientSlug)
  if (!config) throw new Error(`Unknown client: ${clientSlug}`)
  if (!config.peecCustomerProjectId) {
    throw new Error(`peecCustomerProjectId not configured for client: ${clientSlug}. Add it to the database.`)
  }
  return config.peecCustomerProjectId
}

// ── Raw API types ─────────────────────────────────────────────────────────────

interface RawLog {
  bot_id:           string
  timestamp:        string    // "2026-05-21 23:26:39.626"
  request_method:   string
  request_host:     string
  request_path:     string
  response_status:  number
  user_agent?:      string
  client_ip?:       string
  referer?:         string
}

interface RawBotCatalog {
  id:        string
  provider?: string
  type?:     string   // "training" | "retrieval" | "search" | ...
}

// ── Exported types ────────────────────────────────────────────────────────────

export interface AgentBot {
  botId:        string
  botName:      string        // human-readable display name
  provider:     string | null
  botType:      string | null // "training" | "retrieval" | "search"
  totalVisits:  number
  uniquePages:  number
  successRate:  number        // fraction of visits returning 2xx (0–1)
  lastSeen:     string | null
}

export interface BotVisit {
  botId:          string
  path:           string
  visitCount:     number
  responseStatus: number
  lastVisit:      string | null
}

export interface AgentAnalyticsData {
  bots:                  AgentBot[]
  topPaths:              { path: string; visits: number; status: number }[]
  totalBotVisits:        number
  uniquePagesVisited:    number
  errorPageHits:         number    // visits returning 4xx or 5xx
  redirectHits:          number    // visits returning 3xx
  robotsTxtHits:         number    // visits to /robots.txt
  highValuePageBotHits:  number    // visits to non-utility pages
  /** map of bot_id -> total visit count */
  visitsByBot: Record<string, number>
  /** The raw window: start/end dates used for this query */
  window: { startDate: string; endDate: string }
}

// ── Friendly display names (augmented by /bots catalog at runtime) ───────────

const STATIC_BOT_NAMES: Record<string, string> = {
  'OAI-SearchBot':          'OpenAI SearchBot',
  'GPTBot':                 'GPTBot',
  'Claude-User':            'Claude (User)',
  'ClaudeBot':              'Claude (Crawler)',
  'PerplexityBot':          'PerplexityBot',
  'Googlebot':              'Googlebot',
  'Bingbot':                'Bingbot',
  'CCBot':                  'Common Crawl',
  'Applebot':               'Applebot',
  'DuckDuckBot':            'DuckDuckBot',
  'meta-externalagent':     'Meta AI',
  'Bytespider':             'ByteDance / TikTok',
  'Amazonbot':              'Amazonbot',
  'Ai2Bot':                 'Allen Institute AI',
  'Ai2Bot-Dolma':           'Allen Institute AI (Dolma)',
}

// ── HTTP helpers ──────────────────────────────────────────────────────────────

async function agentGet<T>(
  path: string,
  params: Record<string, string> = {},
): Promise<T> {
  const token = getCustomerToken()
  const url   = new URL(`${BASE_URL}${path}`)
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))

  // Through the shared Peec request (lib/peec/client.ts, peecFetch): its slot cap, per-attempt timeout and 429 retry
  // (#722). A failure throws the shared `Peec.AI API error <status>: <path>`; the body goes to the `[peec]` log line.
  return peecFetch<T>(path, url.toString(), {
    headers: { 'X-API-Key': token },
    next:    { revalidate: 3600 },
  })
}

// ── Date helpers ──────────────────────────────────────────────────────────────

function isoDate(d: Date): string {
  return d.toISOString().split('T')[0]
}

function last30Days(): { start_date: string; end_date: string } {
  const end   = new Date()
  const start = new Date()
  start.setDate(start.getDate() - 29)
  return { start_date: isoDate(start), end_date: isoDate(end) }
}

// ── Bot catalog (non-blocking — enriches display names) ──────────────────────

let _botCatalog: Map<string, RawBotCatalog> | null = null
/** After a failed catalog call, loads skip it until this time (epoch ms), so a failing Peec is not asked on every load. */
let _botCatalogRetryAt = 0
const BOT_CATALOG_RETRY_MS = 60_000

async function getBotCatalog(projectId: string): Promise<Map<string, RawBotCatalog>> {
  if (_botCatalog) return _botCatalog
  if (Date.now() < _botCatalogRetryAt) return new Map()
  try {
    // /bots requires project_id — returns top-level array of known bot objects
    const res = await agentGet<{ data?: RawBotCatalog[] } | RawBotCatalog[]>(
      '/agent-analytics/bots',
      { project_id: projectId },
    )
    const arr = Array.isArray(res) ? res : (res.data ?? [])
    _botCatalog = new Map(arr.map((b) => [b.id, b]))
  } catch {
    // Non-fatal — fall back to STATIC_BOT_NAMES display names. A failure (a 429 burst, a timeout) used to stick as an
    // empty catalog for the life of the instance; now it is kept for BOT_CATALOG_RETRY_MS, then a load asks again.
    _botCatalogRetryAt = Date.now() + BOT_CATALOG_RETRY_MS
    return new Map()
  }
  return _botCatalog
}

function botDisplayName(botId: string, catalog: Map<string, RawBotCatalog>): string {
  return STATIC_BOT_NAMES[botId] ?? catalog.get(botId)?.provider ?? botId
}

// ── Core aggregation ──────────────────────────────────────────────────────────

const LOW_VALUE_PATHS = new Set([
  '/robots.txt', '/sitemap.xml', '/sitemap_index.xml',
  '/sitemap', '/favicon.ico', '/humans.txt',
])

function isLowValue(path: string): boolean {
  return LOW_VALUE_PATHS.has(path) || path.startsWith('/sitemap')
}

// ── Main export ───────────────────────────────────────────────────────────────

async function getAgentAnalyticsImpl(clientSlug: string): Promise<AgentAnalyticsData> {
  const projectId = await getProjectId(clientSlug)
  const { start_date, end_date } = last30Days()

  // Fetch logs and the bot catalog in parallel
  const [logsResult, catalog] = await Promise.all([
    agentGet<{ data?: RawLog[] } | RawLog[]>(
      '/agent-analytics/logs',
      { project_id: projectId, start_date, end_date, limit: '10000' },
    ),
    getBotCatalog(projectId),
  ])

  const logs: RawLog[] = Array.isArray(logsResult)
    ? logsResult
    : (logsResult.data ?? [])

  // ── Aggregate per-bot stats ─────────────────────────────────────────────────
  const botMap: Record<string, {
    visits:       number
    pages:        Set<string>
    ok:           number   // 2xx
    lastSeen:     string
  }> = {}

  // ── Aggregate per-path stats ────────────────────────────────────────────────
  const pathMap: Record<string, { visits: number; status: number }> = {}

  let errorPageHits        = 0
  let redirectHits         = 0
  let robotsTxtHits        = 0
  let highValuePageBotHits = 0

  for (const log of logs) {
    const { bot_id, request_path, response_status, timestamp } = log

    // Per-bot
    if (!botMap[bot_id]) {
      botMap[bot_id] = { visits: 0, pages: new Set(), ok: 0, lastSeen: timestamp }
    }
    botMap[bot_id].visits++
    botMap[bot_id].pages.add(request_path)
    if (response_status >= 200 && response_status < 300) botMap[bot_id].ok++
    if (timestamp > botMap[bot_id].lastSeen) botMap[bot_id].lastSeen = timestamp

    // Per-path (use latest response_status seen for a path)
    if (!pathMap[request_path]) pathMap[request_path] = { visits: 0, status: response_status }
    pathMap[request_path].visits++
    pathMap[request_path].status = response_status

    // Derived counters
    if (response_status >= 400)                          errorPageHits++
    if (response_status >= 300 && response_status < 400) redirectHits++
    if (request_path === '/robots.txt')                  robotsTxtHits++
    if (!isLowValue(request_path))                       highValuePageBotHits++
  }

  // ── Build bots array ────────────────────────────────────────────────────────
  const bots: AgentBot[] = Object.entries(botMap)
    .map(([botId, stats]) => ({
      botId,
      botName:     botDisplayName(botId, catalog),
      provider:    catalog.get(botId)?.provider ?? null,
      botType:     catalog.get(botId)?.type     ?? null,
      totalVisits: stats.visits,
      uniquePages: stats.pages.size,
      successRate: stats.visits > 0 ? stats.ok / stats.visits : 0,
      lastSeen:    stats.lastSeen || null,
    }))
    .sort((a, b) => b.totalVisits - a.totalVisits)

  // ── Top 10 paths ────────────────────────────────────────────────────────────
  const topPaths = Object.entries(pathMap)
    .map(([path, d]) => ({ path, visits: d.visits, status: d.status }))
    .sort((a, b) => b.visits - a.visits)
    .slice(0, 10)

  const visitsByBot: Record<string, number> = {}
  for (const b of bots) visitsByBot[b.botId] = b.totalVisits

  return {
    bots,
    topPaths,
    totalBotVisits:       logs.length,
    uniquePagesVisited:   new Set(logs.map((l) => l.request_path)).size,
    errorPageHits,
    redirectHits,
    robotsTxtHits,
    highValuePageBotHits,
    visitsByBot,
    window: { startDate: start_date, endDate: end_date },
  }
}

// ── Robots.txt status derivation ──────────────────────────────────────────────
//
// Derive AEO robots.txt status from real bot behavior:
//   pass    = bots are visiting AND getting 2xx on content pages
//   warn    = bots are visiting but all/most hits are 3xx redirects
//   fail    = bots are hitting 4xx/5xx
//   pending = no bot visits at all

export const getAgentAnalytics = cached(
  'peec',
  'getAgentAnalytics',
  getAgentAnalyticsImpl,
  {
    // v3: `byPath` removed (the crawler chart reads Profound now); a new version
    // keeps old entries, which still carry it, from being served.
    version: 'v3',
    extractTags: ([clientSlug]) => ({ client: clientSlug }),
  },
)

export function deriveRobotsTxtStatus(
  data: AgentAnalyticsData,
): 'pass' | 'fail' | 'warn' | 'pending' {
  if (data.totalBotVisits === 0) return 'pending'
  if (data.errorPageHits > data.totalBotVisits * 0.5)    return 'fail'
  if (data.redirectHits  >= data.totalBotVisits * 0.8)   return 'warn'
  if (data.highValuePageBotHits > 0)                     return 'pass'
  return 'warn'
}
