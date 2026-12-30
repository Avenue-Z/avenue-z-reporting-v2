import { cached } from '@/lib/cache'
import { parseDateRange, deriveCompareRange } from '@/lib/ga4/client'
import type { DailyPoint, PeriodChange, TopicSource } from '@/lib/aeo/types'
import { buildPeriodChange } from '@/lib/aeo/period-change'
import { urlJoinKey } from '@/lib/url'
import { matchClientName } from '@/lib/aeo/client-match'
import { trendKey, trendRowsToShow, trendWindow } from '@/lib/aeo/trend-window'
import type { AEOModel } from '@/lib/peec/models'
import { profoundRows, type ProfoundNamedRow } from './rows'
import { profoundReportWindow, profoundReportWindows, forWindow, type ReportWindow } from './report-window'

const BASE_URL = 'https://api.tryprofound.com'

function getKey(): string {
  const key = process.env.PROFOUND_AI_ACCESS_TOKEN
  if (!key) throw new Error('Missing env var: PROFOUND_AI_ACCESS_TOKEN')
  return key
}

// --- Raw API types ---

type ProfoundRow = {
  metrics: number[]
  dimensions: (string | null)[]
}

type ProfoundResponse = {
  info: Record<string, unknown>
  data: ProfoundRow[]
}

// --- HTTP helpers ---

/**
 * Profound refuses with 429 "Too many concurrent report requests for this credential. Retry after 5 seconds." when one
 * credential has too many requests in flight, and the AEO Overview v2 page sends several at once. So profoundPost keeps
 * at most PROFOUND_MAX_IN_FLIGHT in flight per server instance (others queue, first come first served), and retries a
 * 429 after Retry-After (default 5 s, the wait Profound names; at least 1 s, at most 10 s), up to PROFOUND_429_RETRIES
 * times. Several instances can still overlap, which the retry covers. A slot covers one attempt only: it is given back
 * during the wait, so a slot never sits idle. Each attempt is cut off after PROFOUND_REQUEST_TIMEOUT_MS, so a hung
 * request always gives its slot back instead of blocking every later Profound call on the instance.
 */
export const PROFOUND_MAX_IN_FLIGHT = 3
export const PROFOUND_429_RETRIES = 3
export const PROFOUND_REQUEST_TIMEOUT_MS = 45_000
const RETRY_AFTER_DEFAULT_S = 5
const RETRY_AFTER_MIN_S = 1
const RETRY_AFTER_MAX_S = 10

let inFlight = 0
const waiting: (() => void)[] = []

async function withProfoundSlot<T>(run: () => Promise<T>): Promise<T> {
  if (inFlight >= PROFOUND_MAX_IN_FLIGHT) await new Promise<void>((resolve) => waiting.push(resolve))
  else inFlight++
  try {
    return await run()
  } finally {
    // Hand the slot straight to the next caller, or give it back.
    const next = waiting.shift()
    if (next) next()
    else inFlight--
  }
}

function retryAfterMs(res: Response): number {
  // Missing (Number(null) is 0) or an HTTP-date value falls back to the default.
  const raw = res.headers?.get('retry-after')
  const s = raw == null || raw.trim() === '' ? NaN : Number(raw)
  const wait = Number.isFinite(s) && s >= 0 ? s : RETRY_AFTER_DEFAULT_S
  return Math.min(Math.max(wait, RETRY_AFTER_MIN_S), RETRY_AFTER_MAX_S) * 1000
}

type Attempt = { retryInMs: number } | { data: ProfoundResponse }

export async function profoundPost(
  path: string,
  body: Record<string, unknown>,
  options?: { revalidate?: number | false },
): Promise<ProfoundResponse> {
  const revalidate = options?.revalidate ?? 3600
  for (let attempt = 0; ; attempt++) {
    const outcome = await withProfoundSlot(async (): Promise<Attempt> => {
      const res = await fetch(`${BASE_URL}${path}`, {
        method: 'POST',
        signal: AbortSignal.timeout(PROFOUND_REQUEST_TIMEOUT_MS),
        headers: { 'X-API-Key': getKey(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        // Pass { revalidate: false } to skip fetch-layer caching entirely (#138
        // P9): the outer cached() wrapper around the caller already persists the
        // small final result, and for a payload like /v1/prompts/answers that
        // exceeds Next's 2MB data-cache limit, this fetch-level revalidate never
        // actually caches anyway, so leaving it on is misleading, not harmful.
        // Smaller requests (visibility, citations, sentiment) keep the default.
        ...(revalidate === false ? {} : { next: { revalidate } }),
      })
      if (res.status === 429 && attempt < PROFOUND_429_RETRIES) {
        await res.text().catch(() => '')
        return { retryInMs: retryAfterMs(res) }
      }
      if (!res.ok) {
        const text = await res.text()
        console.error(`[profound] ${res.status} ${path}:`, text)
        throw new Error(`Profound API error ${res.status}: ${path}`)
      }
      return { data: (await res.json()) as ProfoundResponse }
    })
    if ('data' in outcome) return outcome.data
    // The wait happens outside the slot, so other requests keep going meanwhile.
    console.warn(`[profound] 429 ${path}: retry ${attempt + 1} of ${PROFOUND_429_RETRIES} in ${outcome.retryInMs}ms`)
    await new Promise((r) => setTimeout(r, outcome.retryInMs))
  }
}

export async function profoundGet(path: string): Promise<unknown> {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { 'X-API-Key': getKey() },
    next: { revalidate: 3600 },
  })
  if (!res.ok) {
    const text = await res.text()
    console.error(`[profound] ${res.status} ${path}:`, text)
    throw new Error(`Profound API error ${res.status}: ${path}`)
  }
  return res.json()
}

export async function getCategoryId(): Promise<string> {
  const envId = process.env.PROFOUND_CATEGORY_ID
  if (envId) return envId
  const res = await fetch(`${BASE_URL}/v1/org/categories`, {
    headers: { 'X-API-Key': getKey() },
    next: { revalidate: 86400 },
  })
  if (!res.ok) throw new Error(`Profound categories error ${res.status}`)
  const body = await res.json()
  const id = body.data?.[0]?.id
  if (!id) throw new Error('No Profound categories found — set PROFOUND_CATEGORY_ID env var')
  return id
}

// --- Exported types (same shapes as Peec for UI component parity) ---

export type WeeklyVisibility = {
  weekStart: string
  weekLabel: string
  visibility: number
}

export type BrandRanking = {
  rank: number
  name: string
  visibility: number
  visibilityDelta: number
  sov: number
  sovDelta: number
  sentiment: number
  sentimentDelta: number
  position: number
  positionDelta: number
  isYou?: boolean
  /**
   * False exactly when this brand has no row in the comparison window, true otherwise. Each window is its own top
   * 2,000 by visibility, so a brand can be in the current page and below the cap in the prior one (PR #624 review,
   * round 3). The deltas above are then 0 by construction, not measured, so every consumer that shows a change
   * shows `–` with "No comparison data" when `hasPrior === false` (spec 5.3: no prior value is `–`, never 0).
   * Optional so a cached entry written before this field existed still reads: `undefined` means "has a prior".
   */
  hasPrior?: boolean
}

export type TopDomain = {
  domain: string
  retrieved: number       // citation share %
  retrievedDelta: number
  citationRate: number    // raw citation count
  citationRateDelta: number
  citationCount: number   // raw citation count (mirrors Peec TopDomain.citationCount for cross-provider use)
  priorCitationCount: number  // FB-058: prior-period citation count (from priorCountMap), for §H.1 Citation Share delta; mirrors Peec TopDomain.priorCitationCount
  type: string
  /**
   * False exactly when this domain has no row in the comparison window, true otherwise. The deltas above stay 0
   * in that case (v1 parts render them as today), so a consumer that shows a delta must show `–` with "No
   * comparison data" when `hasPrior === false` (spec 5.3: no prior value is `–`, never 0). Optional so a cached
   * entry written before this field existed still reads: treat `undefined` as "has a prior" (the old behavior),
   * which is why adding it needed no cache `version` bump.
   */
  hasPrior?: boolean
}

export type DomainType = {
  type: string
  percentage: number
}

export type TrackedPrompt = {
  text: string
  sources: string[]
  visibility: number
  sov: number
  position: number
  /** Matches the Peec TrackedPrompt shape for cross-provider type compatibility.
   *  Profound does not currently fetch model-dimensioned prompt rows — always
   *  empty objects. The Winners/Losers compute uses these maps; with empty
   *  maps for both periods, the compute yields empty arrays, so Profound
   *  variant of Overview shows the empty-state cards. */
  positionByModel: Partial<Record<AEOModel, number>>
  priorPositionByModel: Partial<Record<AEOModel, number>>
  group: string
  topicSource: TopicSource
}

export type LLMBreakdown = {
  model: string
  visibility: number
  sov: number
  position: number
  ownDomainRetrieved: number
}

export type CompetitorAverages = {
  visibility: number
  sov: number
  sentiment: number
  position: number
}

export type ProfoundOverview = {
  weeklyVisibility: WeeklyVisibility[]
  competitorWeeklyVisibility: WeeklyVisibility[]
  dailyVisibility: DailyPoint[]
  competitorDailyVisibility: DailyPoint[]
  /** Set early in a year, while the trend shows all of last year (lib/aeo/trend-window.ts): that year. Else year to date. */
  trendLastYear?: number | null
  competitorAverages: CompetitorAverages
  brandRankings: BrandRanking[]
  topDomains: TopDomain[]
  totalCitations: number
  // Citations attributed to the client's own domain (normalized host match
  // against clients.domain). Used to compute Citation Share % on the Overview.
  yourBrandCitations: number
  yourBrandCitationsPrior: number
  totalCitationsPrior: number
  domainTypes: DomainType[]
  trackedPrompts: TrackedPrompt[]
  llmBreakdown: LLMBreakdown[]
  /** Profound exposes no per-model citation data (v1). Always empty — Citation
   *  Share renders `--` on the Profound tab when a model filter is active. */
  totalCitationsByModel: Partial<Record<AEOModel, number>>
  yourBrandCitationsByModel: Partial<Record<AEOModel, number>>
  periodChange: PeriodChange
}

// --- Normalization helpers ---

function normalizeModel(id: string): string {
  const s = (id ?? '').toLowerCase()
  if (s.includes('chatgpt') || s.includes('openai') || s === 'gpt') return 'ChatGPT'
  if (s.includes('perplexity')) return 'Perplexity'
  if (s.includes('gemini') || (s.includes('google') && !s.includes('search'))) return 'Gemini'
  if (s.includes('claude') || s.includes('anthropic')) return 'Claude'
  if (s.includes('copilot') || s.includes('bing')) return 'Copilot'
  return id.charAt(0).toUpperCase() + id.slice(1)
}

// Maps Profound's citation_category taxonomy (owned, competition, earned_media,
// pr_wire, earned_institutions, social, other) onto the shared DomainType labels
// the table colors/definitions key on. Legacy labels are kept for safety.
function normalizeDomainType(c: string | null | undefined): string {
  switch ((c ?? '').toLowerCase()) {
    case 'owned':
    case 'own':                 return 'Own'
    case 'competition':
    case 'competitor':          return 'Competitor'
    case 'earned_media':
    case 'pr_wire':
    case 'editorial':           return 'Editorial'
    case 'social':
    case 'ugc':                 return 'UGC'
    case 'earned_institutions':
    case 'institutional':       return 'Institutional'
    case 'reference':           return 'Reference'
    case 'corporate':           return 'Corporate'
    case 'other':               return 'Other'
    default:                    return c ? c.charAt(0).toUpperCase() + c.slice(1) : 'Other'
  }
}

function categorizePrompt(text: string): string {
  const t = text.toLowerCase()
  if (t.includes('seo') || t.includes('search engine optimization') || t.includes('organic search') || t.includes('keyword rank')) return 'SEO & Search'
  if (t.includes('pr ') || t.includes('public relations') || t.includes('media relations') || t.includes('press release') || t.includes('earned media')) return 'PR & Communications'
  if (t.includes('content') || t.includes('blog') || t.includes('copywriting') || t.includes('editorial')) return 'Content Marketing'
  if (t.includes('social media') || t.includes('instagram') || t.includes('tiktok') || t.includes('linkedin') || t.includes('facebook') || t.includes('twitter')) return 'Social Media'
  if (t.includes('paid') || t.includes('ppc') || t.includes('google ads') || t.includes('meta ads') || t.includes('advertising') || t.includes('sem ')) return 'Paid Media'
  if (t.includes('email') || t.includes('newsletter') || t.includes('drip')) return 'Email Marketing'
  if (t.includes('influencer') || t.includes('creator') || t.includes('ugc') || t.includes('ambassador')) return 'Influencer & Creator'
  if (t.includes('brand') || t.includes('reputation') || t.includes('awareness') || t.includes('identity')) return 'Brand & Reputation'
  if (t.includes('data') || t.includes('analytics') || t.includes('reporting') || t.includes('measurement') || t.includes('attribution')) return 'Analytics & Reporting'
  if (t.includes('ai ') || t.includes('artificial intelligence') || t.includes('machine learning') || t.includes('automation') || t.includes('aeo') || t.includes('answer engine') || t.includes('llm') || t.includes('chatgpt') || t.includes('generative')) return 'AI & Automation'
  if (t.includes('agency') || t.includes('firm') || t.includes(' hire') || t.includes('best ') || t.includes('top ') || t.includes('leading ')) return 'Agency Selection'
  return 'Digital Strategy'
}

// --- Reading report rows ---

type ReportBody = Record<string, unknown> & { dimensions: string[]; metrics: string[] }

/**
 * Profound returns a report's dimensions AND metrics in alphabetical order, not
 * the order requested (BRAND_METRICS comes back average_position,
 * share_of_voice, visibility_score), and names the order it used in
 * info.query. Every row is read by name through profoundRows, which throws when
 * info.query is missing or a row does not match it. A response whose info.query
 * lacks a column this request asked for is refused too, so a renamed column can
 * never read as 0.
 */
function namedRows(res: ProfoundResponse, req: ReportBody): ProfoundNamedRow[] {
  const rows = profoundRows(res)
  const query = res.info.query as { dimensions: unknown[]; metrics: unknown[] }
  const missing = [
    ...req.dimensions.filter((d) => !query.dimensions.includes(d)),
    ...req.metrics.filter((m) => !query.metrics.includes(m)),
  ]
  if (missing.length) throw new Error(`[profound] response info.query lacks requested column(s): ${missing.join(', ')}`)
  return rows
}

// --- Aggregation helpers ---

function groupByWeekFromRows(
  rows: ProfoundNamedRow[],
  filterFn: (asset: string) => boolean,
): WeeklyVisibility[] {
  const weekMap = new Map<string, { visSum: number; count: number }>()
  for (const row of rows) {
    const dateStr = row.dims.date
    const asset = row.dims.asset_name ?? ''
    if (!dateStr || !filterFn(asset)) continue
    const vis = (row.metrics.visibility_score ?? 0) * 100
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) continue
    const day = d.getUTCDay()
    const diff = day === 0 ? -6 : 1 - day
    const monday = new Date(d)
    monday.setUTCDate(d.getUTCDate() + diff)
    const key = monday.toISOString().split('T')[0]
    const e = weekMap.get(key)
    if (e) { e.visSum += vis; e.count += 1 }
    else weekMap.set(key, { visSum: vis, count: 1 })
  }
  return Array.from(weekMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, { visSum, count }]) => {
      const date = new Date(weekStart)
      const month = date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
      const day = date.getUTCDate()
      return { weekStart, weekLabel: `${month} ${day}`, visibility: visSum / count }
    })
}

function groupByDayFromRows(rows: ProfoundNamedRow[], filterFn: (asset: string) => boolean): DailyPoint[] {
  const dayMap = new Map<string, { sum: number; count: number }>()
  for (const row of rows) {
    const dateStr = row.dims.date
    const asset = row.dims.asset_name ?? ''
    if (!dateStr || !filterFn(asset)) continue
    const key = dateStr.slice(0, 10)
    const vis = (row.metrics.visibility_score ?? 0) * 100
    const e = dayMap.get(key)
    if (e) { e.sum += vis; e.count += 1 }
    else dayMap.set(key, { sum: vis, count: 1 })
  }
  return Array.from(dayMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, { sum, count }]) => ({ date, visibility: sum / count }))
}

/**
 * The client is ONE ranking, never a substring match: the visibility-sorted page can hold a more visible brand whose
 * name only contains the client's ("Brand Labs" for "Brand"), and a substring match marked both and handed the KPIs
 * and the synopsis the wrong one (PR #624 review, round 4). The rule is matchClientName, shared with Peec (#653): the
 * row spelled exactly as configured (round 5: "Brand" 18% beside a more visible "  BRAND " 60% must be "Brand"), else
 * the one case or spacing variant, else nobody. The model and prompt requests filter on the matched row's own name (#654).
 */
function markClient<T extends { name: string; isYou?: boolean }>(sorted: T[], yourBrand: string): T[] {
  const you = matchClientName(sorted.map((b) => b.name), yourBrand)
  const at = you === null ? -1 : sorted.findIndex((b) => b.name === you)
  return sorted.map((b, i) => ({ ...b, isYou: i === at }))
}

function buildBrandRankings(
  currentRows: ProfoundNamedRow[],
  priorRows: ProfoundNamedRow[],
  yourBrand: string,
): BrandRanking[] {
  const priorMap = new Map<string, ProfoundNamedRow>()
  for (const row of priorRows) {
    const name = row.dims.asset_name
    if (name) priorMap.set(name, row)
  }
  const rankings = (currentRows ?? [])
    .filter((row) => row.dims.asset_name)
    .map((row) => {
      const name = row.dims.asset_name!
      const vis = (row.metrics.visibility_score ?? 0) * 100
      const sov = (row.metrics.share_of_voice ?? 0) * 100
      const pos = row.metrics.average_position ?? 0
      const prior = priorMap.get(name)
      const priorVis = prior ? (prior.metrics.visibility_score ?? 0) * 100 : vis
      const priorSov = prior ? (prior.metrics.share_of_voice ?? 0) * 100 : sov
      const priorPos = prior ? (prior.metrics.average_position ?? 0) : pos
      return {
        name,
        visibility: vis,
        visibilityDelta: vis - priorVis,
        sov,
        sovDelta: sov - priorSov,
        sentiment: 0,
        sentimentDelta: 0,
        position: pos,
        positionDelta: pos - priorPos,
        hasPrior: prior !== undefined,
      }
    })
    .sort((a, b) => b.visibility - a.visibility)
  return markClient(rankings, yourBrand).map((b, i) => ({ ...b, rank: i + 1 }))
}

function buildTopDomains(currentRows: ProfoundNamedRow[], priorRows: ProfoundNamedRow[]): TopDomain[] {
  // Aggregate prior by domain (multiple rows per domain when citation_category dimension is present)
  const priorShareMap = new Map<string, number>()
  const priorCountMap = new Map<string, number>()
  for (const row of priorRows ?? []) {
    const domain = row.dims.hostname
    if (!domain) continue
    priorShareMap.set(domain, (priorShareMap.get(domain) ?? 0) + (row.metrics.citation_share ?? 0) * 100)
    priorCountMap.set(domain, (priorCountMap.get(domain) ?? 0) + (row.metrics.count ?? 0))
  }

  // Aggregate current by domain, keeping the type from the highest-share row
  type Agg = { citShare: number; count: number; type: string; maxShare: number }
  const aggMap = new Map<string, Agg>()
  for (const row of currentRows ?? []) {
    const domain = row.dims.hostname
    if (!domain) continue
    const type = normalizeDomainType(row.dims.citation_category)
    const citShare = (row.metrics.citation_share ?? 0) * 100
    const count = row.metrics.count ?? 0
    const e = aggMap.get(domain)
    if (e) {
      e.citShare += citShare
      e.count += count
      if (citShare > e.maxShare) { e.type = type; e.maxShare = citShare }
    } else {
      aggMap.set(domain, { citShare, count, type, maxShare: citShare })
    }
  }

  return Array.from(aggMap.entries())
    .map(([domain, { citShare, count, type }]) => ({
      domain,
      retrieved: citShare,
      retrievedDelta: citShare - (priorShareMap.get(domain) ?? citShare),
      citationRate: count,
      citationRateDelta: count - (priorCountMap.get(domain) ?? count),
      citationCount: count,
      priorCitationCount: priorCountMap.get(domain) ?? 0,
      type,
      hasPrior: priorShareMap.has(domain),
    }))
    .sort((a, b) => b.retrieved - a.retrieved)
}

// --- Main export ---

function emptyOverview(): ProfoundOverview {
  return {
    weeklyVisibility:           [],
    competitorWeeklyVisibility: [],
    dailyVisibility:            [],
    competitorDailyVisibility:  [],
    competitorAverages:         { visibility: 0, sov: 0, sentiment: 0, position: 0 },
    brandRankings:              [],
    topDomains:                 [],
    totalCitations:             0,
    yourBrandCitations:         0,
    yourBrandCitationsPrior:    0,
    totalCitationsPrior:        0,
    domainTypes:                [],
    trackedPrompts:             [],
    llmBreakdown:               [],
    totalCitationsByModel:      {},
    yourBrandCitationsByModel:  {},
    periodChange:               { visibilityMover: null, domainMover: null, competitorShift: null, promptOpportunity: null },
  }
}

async function getProfoundOverviewImpl(clientSlug?: string, dateRange?: string, compareMode: 'previous_period' | 'previous_year' = 'previous_period'): Promise<ProfoundOverview> {
  let yourBrand: string
  let categoryId: string
  let yourDomain: string | null = null

  if (clientSlug) {
    // Per-client mode: look up brand and category from DB. Do NOT fall back
    // to env vars when a slug is given — that would re-leak Avenue Z's
    // Profound data into other clients' reports (the pre-v2 behavior).
    const { getClientBySlug } = await import('@/lib/db/queries')
    const config = await getClientBySlug(clientSlug)
    if (!config?.profoundCategoryId) return emptyOverview()
    categoryId = config.profoundCategoryId
    yourBrand  = config.peecYourBrand ?? ''
    yourDomain = config.domain ?? null
  } else {
    // Legacy no-arg path. Kept for safety; all in-tree callers now pass a slug.
    yourBrand  = process.env.PROFOUND_AI_YOUR_BRAND ?? process.env.PEEC_AI_YOUR_BRAND ?? ''
    categoryId = await getCategoryId()
  }

  // Scope every metric to the page date range; compare deltas against the
  // previous period of equal length by default (matches the other AEO pages);
  // `compareMode` can select the same period last year instead.
  const range = dateRange ?? 'last_30_days'
  const mainDates = parseDateRange(range)
  const compareDates = deriveCompareRange(range, compareMode) ?? mainDates
  // Profound leaves a report's end date out, so each window is sent one day longer (profoundReportWindow); null is a
  // range with no finished day, and the reports for that window are not sent.
  const { current, prior } = profoundReportWindows(mainDates, compareDates)

  // FB-022 + FB-024: visibility trend chart is always YTD, pinned to TODAY
  // (Jan 1 of the current year through today's date), independent of the page
  // date picker. Earlier FB-022 used mainDates.endDate which still reacted to
  // custom historical ranges. Tina's literal ask: "make static to always show YTD."
  // Until the new year has four full weeks it draws last year instead (issue 882, trend-window.ts). The end is cut at
  // Profound's today (US Eastern).
  const trend = trendWindow()
  const ytd = profoundReportWindow(trend)

  const base = (dates: ReportWindow) => ({
    category_id: categoryId,
    ...dates,
    pagination: { limit: 2000 },
  })

  const BRAND_METRICS = ['visibility_score', 'share_of_voice', 'average_position']
  // The brand rankings ask for the highest visibility first. Without an order_by Profound sorts by average_position
  // desc (its info.query says so), so the 2,000-row page held the worst-positioned of ~4,400 mentioned brands and
  // left the client out of its own rankings (PR #607, finding 2; live 2 Dec 2026: Avenue Z 6th with this order).
  const RANKINGS_ORDER = { visibility_score: 'desc' }
  const DOMAIN_METRICS = ['citation_share', 'count']

  // Every response is read by column name (namedRows). A response that cannot be named rejects the whole
  // Overview rather than show numbers read from the wrong columns; the log names the client and the request.
  const report = (path: string, body: ReportBody) =>
    profoundPost(path, body).then((res) => {
      try {
        return namedRows(res, body)
      } catch (err) {
        console.error(`[profound] overview client=${clientSlug ?? '(env)'} ${path} dimensions=${body.dimensions.join(',')} metrics=${body.metrics.join(',')}: ${(err as Error).message}`)
        throw err
      }
    })

  // The client's model and prompt reports filter on one asset name. They are sent with the configured spelling, in
  // parallel with the rankings; when the ranking that matched is spelled differently (a case or spacing variant), they
  // are sent again with that row's own name, so the tables describe the row the rankings marked (#654). That holds
  // whether Profound's `is` filter ignores case or not.
  const brandFilter = (name: string) => (name ? { filters: [{ field: 'asset_name', operator: 'is', value: name }] } : {})
  const modelReport = (name: string) => forWindow(current, (w) => report('/v1/reports/visibility', { ...base(w), metrics: BRAND_METRICS, dimensions: ['model'], ...brandFilter(name) }))
  const promptReport = (name: string) => forWindow(current, (w) => report('/v1/reports/visibility', { ...base(w), metrics: BRAND_METRICS, dimensions: ['prompt'], ...brandFilter(name) }))

  const [
    currentBrandsRes,
    priorBrandsRes,
    weeklyRes,
    llmResConfigured,
    domainsRes,
    priorDomainsRes,
    domainTypesRes,
    promptsResConfigured,
    promptTopicsRes,
    trendRowsFetched,
  ] = await Promise.all([
    forWindow(current, (w) => report('/v1/reports/visibility', { ...base(w), metrics: BRAND_METRICS, dimensions: ['asset_name'], order_by: RANKINGS_ORDER })),
    forWindow(prior, (w) => report('/v1/reports/visibility', { ...base(w), metrics: BRAND_METRICS, dimensions: ['asset_name'], order_by: RANKINGS_ORDER })),
    forWindow(current, (w) => report('/v1/reports/visibility', { ...base(w), metrics: ['visibility_score'], dimensions: ['date', 'asset_name'], date_interval: 'day' })),
    modelReport(yourBrand),
    forWindow(current, (w) => report('/v1/reports/citations', { ...base(w), metrics: DOMAIN_METRICS, dimensions: ['hostname', 'citation_category'] })),
    forWindow(prior, (w) => report('/v1/reports/citations', { ...base(w), metrics: DOMAIN_METRICS, dimensions: ['hostname', 'citation_category'] })),
    forWindow(current, (w) => report('/v1/reports/citations', { ...base(w), metrics: ['citation_share'], dimensions: ['citation_category'] })),
    promptReport(yourBrand),
    forWindow(current, (w) => report('/v1/reports/visibility', { ...base(w), metrics: ['visibility_score'], dimensions: ['prompt', 'topic'] })),
    // FB-022: YTD trend for the visibility chart.
    forWindow(ytd, (w) => report('/v1/reports/visibility', { ...base(w), metrics: ['visibility_score'], dimensions: ['date', 'asset_name'], date_interval: 'day' })),
  ])

  // --- Brand rankings ---
  const brandRankings = buildBrandRankings(currentBrandsRes, priorBrandsRes, yourBrand)
  const matched = brandRankings.find((b) => b.isYou)?.name
  const [llmRes, promptsRes] = matched !== undefined && matched !== yourBrand
    ? await Promise.all([modelReport(matched), promptReport(matched)])
    : [llmResConfigured, promptsResConfigured]

  // --- Weekly visibility ---
  // The client's trend line by the rule every tile uses (matchClientName, #656 review), resolved once over the trend rows'
  // own asset names: never a substring, so a tracked "<client> Labs" is a competitor here too.
  const { rows: weeklyYTDRes, lastYear: trendLastYear } = trendRowsToShow(trendRowsFetched, (r) => r.dims.date, trend)
  const youTrend = matchClientName([...weeklyRes, ...weeklyYTDRes].map((r) => r.dims.asset_name ?? ''), yourBrand)
  const isYou = (asset: string) => youTrend !== null && asset === youTrend
  // FB-022: weeklyVisibility stays picker-range bound (demand-overview consumer).
  // dailyVisibility/competitorDailyVisibility are ALWAYS YTD for the trend chart.
  const weeklyVisibility           = groupByWeekFromRows(weeklyRes,    isYou)
  const competitorWeeklyVisibility = groupByWeekFromRows(weeklyRes,    (a) => !isYou(a))
  const dailyVisibility            = groupByDayFromRows(weeklyYTDRes,  isYou)
  const competitorDailyVisibility  = groupByDayFromRows(weeklyYTDRes,  (a) => !isYou(a))

  // --- Competitor averages ---
  const competitors = brandRankings.filter((b) => !b.isYou)
  const compCount = competitors.length || 1
  const competitorAverages: CompetitorAverages = {
    visibility: competitors.reduce((s, b) => s + b.visibility, 0) / compCount,
    sov:        competitors.reduce((s, b) => s + b.sov, 0) / compCount,
    sentiment:  0,
    position:   competitors.reduce((s, b) => s + b.position, 0) / compCount,
  }

  // --- Domains ---
  // Deltas compare the selected range against the compare period (previous period by
  // default; same period last year when `compareMode` is 'previous_year').
  const topDomains = buildTopDomains(domainsRes, priorDomainsRes)
  const totalCitations      = domainsRes.reduce((s, r) => s + (r.metrics.count ?? 0), 0)
  const totalCitationsPrior = priorDomainsRes.reduce((s, r) => s + (r.metrics.count ?? 0), 0)

  // Citation Share KPI: sum citations attributed to the client's own domain
  // (normalized host match) for both the current and prior period. Same math
  // as Peec — share of total tracked-domain citations belonging to the client.
  const yourDomainKey = urlJoinKey(yourDomain)
  const sumOwnCitations = (rows: ProfoundNamedRow[]) => {
    if (!yourDomainKey) return 0
    return rows.reduce((sum, r) =>
      urlJoinKey(r.dims.hostname) === yourDomainKey ? sum + (r.metrics.count ?? 0) : sum, 0)
  }
  const yourBrandCitations      = sumOwnCitations(domainsRes)
  const yourBrandCitationsPrior = sumOwnCitations(priorDomainsRes)

  // --- Domain types (aggregate Profound categories onto shared type labels) ---
  const totalShare = domainTypesRes.reduce((s, r) => s + (r.metrics.citation_share ?? 0), 0) || 1
  const typeShareMap = new Map<string, number>()
  for (const r of domainTypesRes) {
    if (!r.dims.citation_category) continue
    const type = normalizeDomainType(r.dims.citation_category)
    typeShareMap.set(type, (typeShareMap.get(type) ?? 0) + (r.metrics.citation_share ?? 0))
  }
  const domainTypes: DomainType[] = Array.from(typeShareMap.entries())
    .map(([type, share]) => ({ type, percentage: Math.round((share / totalShare) * 100) }))
    .sort((a, b) => b.percentage - a.percentage)

  // --- LLM breakdown ---
  const llmBreakdown: LLMBreakdown[] = llmRes
    .filter((r) => r.dims.model)
    .map((r) => ({
      model:             normalizeModel(r.dims.model!),
      visibility:        (r.metrics.visibility_score ?? 0) * 100,
      sov:               (r.metrics.share_of_voice ?? 0) * 100,
      position:          r.metrics.average_position ?? 0,
      ownDomainRetrieved: 0,
    }))
    .sort((a, b) => b.visibility - a.visibility)

  // --- Tracked prompts ---
  const promptTopic = new Map<string, string>()
  for (const r of promptTopicsRes) {
    const prompt = r.dims.prompt
    const topic = r.dims.topic
    if (prompt && topic) promptTopic.set(prompt, topic)
  }
  const trackedPrompts: TrackedPrompt[] = promptsRes
    .filter((r) => r.dims.prompt)
    .map((r) => ({
      text:        r.dims.prompt!,
      sources:     [],
      visibility:  (r.metrics.visibility_score ?? 0) * 100,
      sov:         (r.metrics.share_of_voice ?? 0) * 100,
      position:    r.metrics.average_position ?? 0,
      positionByModel:      {},
      priorPositionByModel: {},
      group:       promptTopic.get(r.dims.prompt!) ?? categorizePrompt(r.dims.prompt!),
      topicSource: (promptTopic.has(r.dims.prompt!) ? 'provider' : 'inferred') as TopicSource,
    }))
    .sort((a, b) => b.visibility - a.visibility)

  // --- Period change (selected range vs previous period) ---
  const brandsCurrent = buildBrandRankings(currentBrandsRes, [], yourBrand)
  const brandsPrior = buildBrandRankings(priorBrandsRes, [], yourBrand)
  const domainShare = (rows: ProfoundNamedRow[]) => {
    const m = new Map<string, number>()
    for (const r of rows) {
      const domain = r.dims.hostname
      if (!domain) continue
      m.set(domain, (m.get(domain) ?? 0) + (r.metrics.citation_share ?? 0) * 100)
    }
    return Array.from(m.entries()).map(([domain, share]) => ({ domain, share }))
  }
  const periodChange = buildPeriodChange({
    brandsCurrent: brandsCurrent.map((b) => ({ name: b.name, visibility: b.visibility, isYou: !!b.isYou })),
    brandsPrior:   brandsPrior.map((b) => ({ name: b.name, visibility: b.visibility, isYou: !!b.isYou })),
    domainsCurrent: domainShare(domainsRes),
    domainsPrior:   domainShare(priorDomainsRes),
    prompts: trackedPrompts.map((p) => ({ text: p.text, visibility: p.visibility })),
  })

  return {
    weeklyVisibility,
    competitorWeeklyVisibility,
    dailyVisibility,
    competitorDailyVisibility,
    trendLastYear,
    competitorAverages,
    brandRankings,
    topDomains,
    totalCitations,
    yourBrandCitations,
    yourBrandCitationsPrior,
    totalCitationsPrior,
    domainTypes,
    trackedPrompts,
    llmBreakdown,
    totalCitationsByModel: {},
    yourBrandCitationsByModel: {},
    periodChange,
  }
}

export const getProfoundOverview = cached(
  'profound',
  'getOverview',
  getProfoundOverviewImpl,
  {
    // v2 = post per-client refactor. Old v1 entries were populated with
    // Avenue Z's data regardless of caller; do not drop this without a
    // production cache flush.
    // v4 = overview now honors the page date range (dateRange arg); response shape
    //      flattened (brandRankings/topDomains/totalCitations replace the *ByRange
    //      records) and deltas compare vs the previous period, not prior year.
    // v5 = FB-022: visibility trend chart now uses a separate YTD fetch
    //      (dailyVisibility/competitorDailyVisibility), while weeklyVisibility
    //      stays picker-range bound for the demand-overview consumer.
    // v6 = every report column is read by name from info.query. Profound returns
    //      columns alphabetically, so v5 entries hold visibility/position read
    //      from each other's columns; they must not be served.
    // v7 = the brand rankings ask for the highest visibility first. v6 entries
    //      hold the 2,000 worst-positioned brands, without the client.
    // v8 = the client is one exact match on the configured name (round 4 on #624).
    //      v7 entries can mark a similar, more visible name ("Brand Labs") as the client.
    // v9 = the literal configured spelling wins over a variant that normalizes alike, and two such variants
    //      without it leave the client unidentified (round 5). v8 entries can mark the variant.
    // v10 = the model and prompt reports filter on the matched ranking's own spelling (#654), and the client rule is
    //       shared with Peec (#653). v9 entries for a case or spacing variant hold reports filtered on the configured spelling.
    // v11: the trend lines pick the client by matchClientName, not a substring (#656 review).
    // v12: every report window ends one day later, since Profound leaves the end date out; v11 entries miss each range's last day.
    // v13: early in a year the daily trend is last year, named by trendLastYear (issue 882).
    version: 'v13',
    keyPart: trendKey,
    extractTags: ([clientSlug]) => ({ client: clientSlug }),
  },
)
