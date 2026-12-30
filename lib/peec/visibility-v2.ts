// AEO Overview v2, section 02 (Peec): the per-brand table (Visibility, Share of voice, Used as a source %) and the
// year-to-date visibility trend per brand. Window, project and "your brand" resolve exactly as getPeecOverviewImpl does;
// the metric math is the same aggregateBrandRows + aggToMetrics v1's brand table uses, so the two pages agree.
import { cached } from '@/lib/cache'
import { parseDateRange, deriveCompareRange } from '@/lib/ga4/client'
import { resolveYou } from '@/lib/aeo/v2/you'
import { rankBrands } from '@/lib/aeo/v2/rank'
import { trendKey, trendRowsToShow, trendWindow } from '@/lib/aeo/trend-window'
import type { DailyPoint } from '@/lib/aeo/types'
import type { BrandRowV2, BrandTrend, CompareMode, VisibilityV2 } from '@/lib/aeo/v2/types'
import {
  distinctAnswersByBrand,
  multiRowBrands,
  usedAsSourceByBrand,
  type DomainShareRow,
} from '@/lib/aeo/v2/used-as-source'
import {
  aggregateBrandRows,
  aggToMetrics,
  fetchAllRows,
  withDataFilled,
  peecPost,
  type ApiBrandRow,
  type ApiDomainRow,
} from './client'
import { getPeecRoster, type PeecRosterBrand } from './roster'

const DOMAIN_LIMIT = 10_000
const YTD_MAX_ROWS = 50_000
const CHAT_PAGES_MAX = 5
const CHAT_MAX_ROWS = CHAT_PAGES_MAX * DOMAIN_LIMIT
const DOMAIN_PAGES_MAX = 5
const DOMAIN_MAX_ROWS = DOMAIN_PAGES_MAX * DOMAIN_LIMIT

export function buildPeecBrandRows(
  current: ApiBrandRow[],
  prior: ApiBrandRow[],
  used: Map<string, number | null>,
  usedPrior: Map<string, number | null>,
  you: string | null,
): BrandRowV2[] {
  const currentAgg = aggregateBrandRows(current)
  const priorAgg = aggregateBrandRows(prior)
  const rows = Array.from(currentAgg.entries())
    .map(([id, agg]) => {
      const curr = aggToMetrics(agg)
      const p = priorAgg.get(id)
      const prev = p ? aggToMetrics(p) : null
      return {
        name: agg.name,
        isYou: agg.name === you,
        visibility: curr.visibility,
        visibilityPrior: prev ? prev.visibility : null,
        sov: curr.sov,
        sovPrior: prev ? prev.sov : null,
        usedAsSource: used.get(agg.name) ?? null,
        // A brand with no prior row is new this period: no prior in any column.
        usedAsSourcePrior: p ? (usedPrior.get(agg.name) ?? null) : null,
      }
    })
  // One rank rule with the rank tile (#651): tied brands share a rank (#656 review), listed by name.
  return rankBrands(rows)
}

/** Brands with a comparison-window row and no selected-window row: their prior visibility, for the rank KPI's prior rank. */
export function buildPeecPriorOnly(current: ApiBrandRow[], prior: ApiBrandRow[]): { name: string; visibilityPrior: number }[] {
  const currentIds = new Set(aggregateBrandRows(current).keys())
  return Array.from(aggregateBrandRows(prior).entries())
    .filter(([id]) => !currentIds.has(id))
    .map(([, agg]) => ({ name: agg.name, visibilityPrior: aggToMetrics(agg).visibility }))
}

function buildTrend(rows: ApiBrandRow[], you: string | null): BrandTrend[] {
  const byBrand = new Map<string, Map<string, { c: number; t: number }>>()
  for (const r of rows) {
    if (!r.date) continue
    const day = r.date.slice(0, 10)
    const days = byBrand.get(r.brand.name) ?? new Map<string, { c: number; t: number }>()
    const e = days.get(day)
    if (e) { e.c += r.visibility_count; e.t += r.visibility_total } else days.set(day, { c: r.visibility_count, t: r.visibility_total })
    byBrand.set(r.brand.name, days)
  }
  return Array.from(byBrand.entries()).map(([name, days]) => {
    const points: DailyPoint[] = Array.from(days.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .filter(([, { t }]) => t > 0)
      .map(([date, { c, t }]) => ({ date, visibility: (c / t) * 100 }))
    return { name, isYou: name === you, points }
  }).filter((t) => t.points.length > 0)
}

const toShareRows = (rows: ApiDomainRow[]): DomainShareRow[] =>
  rows.map((r) => ({ domain: r.domain, answers: r.retrieved_chat_count, totalAnswers: r.total_chat_count }))

/** One window's Used as a source % per brand name; a per-answer pull runs only for brands with several matching rows. */
async function usedForWindow(
  roster: PeecRosterBrand[],
  window: { start_date: string; end_date: string },
  pid: string,
  clientSlug: string,
  signal: AbortSignal,
): Promise<Map<string, number | null>> {
  // Paged like the chat_id pull below, so a brand past the first 10,000 domains still gets its value. At the cap no brand is
  // measured (an empty map, so null), never a fabricated 0 or a partial figure: a brand's rows are its tracked domains and any
  // subdomain of one, so a matching row read only proves the brand was reached (Thomas, PR #587 round 4; #589's rule).
  const data: ApiDomainRow[] = []
  let domainsCapped = false
  for (let offset = 0; ; offset += DOMAIN_LIMIT) {
    const page = await peecPost<{ data: ApiDomainRow[] }>('/reports/domains', { ...window, limit: DOMAIN_LIMIT, offset }, pid, signal)
    const batch = page.data ?? []
    data.push(...batch)
    if (batch.length < DOMAIN_LIMIT) break
    if (data.length >= DOMAIN_MAX_ROWS) { domainsCapped = true; break }
  }
  if (domainsCapped) {
    console.warn(`[peec] domains report hit ${DOMAIN_MAX_ROWS} rows for ${clientSlug}; no brand has a Used as a source for this window`)
    return new Map()
  }
  const rows = toShareRows(data)
  const multi = multiRowBrands(roster, rows)
  let distinct: Map<string, number> | undefined
  if (multi.length > 0) {
    const values = Array.from(new Set(multi.flatMap((m) => m.domains)))
    const chatRows: { domain: string; chat?: { id: string } }[] = []
    let capped = false
    for (let offset = 0; ; offset += DOMAIN_LIMIT) {
      const page = await peecPost<{ data: ApiDomainRow[] }>('/reports/domains', {
        ...window,
        dimensions: ['chat_id'],
        filters: [{ field: 'domain', operator: 'in', values }],
        limit: DOMAIN_LIMIT,
        offset,
      }, pid, signal)
      const batch = page.data ?? []
      chatRows.push(...batch)
      if (batch.length < DOMAIN_LIMIT) break
      if (chatRows.length >= CHAT_MAX_ROWS) { capped = true; break }
    }
    if (capped) console.warn(`[peec] chat_id rows hit ${CHAT_MAX_ROWS} for ${clientSlug}; distinct answers unavailable`)
    else distinct = distinctAnswersByBrand(multi, chatRows)
  }
  return usedAsSourceByBrand(roster, rows, distinct)
}

/** Raised when a Peec v2 pull passes PEEC_V2_DEADLINE_MS. The rank tile shows its unavailable state; section 02 its error card. */
export class PeecDeadlineError extends Error {
  constructor(clientSlug: string, ms: number) {
    super(`[peec] visibility v2 for ${clientSlug} passed its ${ms / 1000}s deadline`)
    this.name = 'PeecDeadlineError'
  }
}

/**
 * The whole v2 pull (brands, year-to-date pages, domains and chats pages, roster) must finish within this, or it is
 * abandoned: one slow Peec call degrades the rank tile and section 02 instead of holding them open (#652). Cold pulls
 * measured read-only on 4 Dec 2026 (year to date near its largest) took 15 to 35 s, so 60 s leaves room without letting
 * a stuck request run for the platform's whole time limit. It is not lowered to the PDF export's 40 s ready budget (#656
 * review): this pull is shared with section 02 on the live page, a rejected pull is not cached, and a cold 35 s pull cut
 * at 30 s would fail every view. The rank tile waits this long when section 02 or 04 shares the pull, else 30 s
 * (rankTileWaitMs, peec-ai/index.tsx).
 */
export const PEEC_V2_DEADLINE_MS = 60_000

/** Rejects with the signal's reason once it aborts; for a call that takes no signal (the shared, cached roster). */
function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(
      (v) => { signal.removeEventListener('abort', onAbort); resolve(v) },
      (e) => { signal.removeEventListener('abort', onAbort); reject(e) },
    )
  })
}

async function getPeecVisibilityV2Impl(clientSlug: string, dateRange: string, compareMode: CompareMode): Promise<VisibilityV2> {
  const deadline = new AbortController()
  const timer = setTimeout(() => {
    console.error(`[peec] visibility v2 deadline passed slug=${clientSlug} range=${dateRange} after=${PEEC_V2_DEADLINE_MS}ms`)
    deadline.abort(new PeecDeadlineError(clientSlug, PEEC_V2_DEADLINE_MS))
  }, PEEC_V2_DEADLINE_MS)
  try {
    return await pullPeecVisibilityV2(clientSlug, dateRange, compareMode, deadline.signal)
  } finally {
    clearTimeout(timer)
  }
}

async function pullPeecVisibilityV2(clientSlug: string, dateRange: string, compareMode: CompareMode, signal: AbortSignal): Promise<VisibilityV2> {
  const { getClientBySlug } = await import('@/lib/db/queries')
  const config = await getClientBySlug(clientSlug)
  const pid = config?.peecCustomerProjectId
  if (!pid) throw new Error(`[peec] no Peec project configured for ${clientSlug}`)
  const yourBrand = config?.peecYourBrand ?? ''

  const mainDates = parseDateRange(dateRange)
  const compareDates = deriveCompareRange(dateRange, compareMode) ?? mainDates
  const current = { start_date: mainDates.startDate, end_date: mainDates.endDate }
  const prior = { start_date: compareDates.startDate, end_date: compareDates.endDate }
  const trend = trendWindow()
  const ytd = { start_date: trend.startDate, end_date: trend.endDate }

  const [roster, currentRes, priorRes, trendRowsFetched] = await Promise.all([
    untilAborted(getPeecRoster(pid), signal),
    peecPost<{ data: ApiBrandRow[] }>('/reports/brands', { ...current }, pid, signal).then(withDataFilled),
    peecPost<{ data: ApiBrandRow[] }>('/reports/brands', { ...prior }, pid, signal).then(withDataFilled),
    fetchAllRows({ ...ytd, dimensions: ['date'] }, pid, YTD_MAX_ROWS, undefined, signal),
  ])
  const [used, usedPrior] = await Promise.all([
    usedForWindow(roster, current, pid, clientSlug, signal),
    usedForWindow(roster, prior, pid, clientSlug, signal),
  ])

  const { rows: ytdRows, lastYear: trendLastYear } = trendRowsToShow(trendRowsFetched, (r) => r.date, trend)
  if (trendRowsFetched.length >= YTD_MAX_ROWS) console.warn(`[peec] YTD trend rows hit ${YTD_MAX_ROWS} for ${clientSlug}; the chart may be truncated`)
  // The client comes from every tracked brand (the roster, plus any brand the reports name that it lacks), never from the
  // selected window alone: a client with no row this window is still the client, and keeps its year-to-date line. Brands with a
  // row this window come first in visibility-rank order, so several matches resolve to the best-ranked one.
  const ownByName = new Map(roster.map((b) => [b.name, b.isOwn]))
  const visByName = new Map(Array.from(aggregateBrandRows(currentRes.data ?? []).values()).map((agg) => [agg.name, aggToMetrics(agg).visibility]))
  const names = new Set([...roster.map((b) => b.name), ...visByName.keys(), ...ytdRows.map((r) => r.brand.name)])
  const ranked = Array.from(names)
    .map((name) => ({ name, isOwn: ownByName.get(name) ?? false, visibility: visByName.get(name) ?? -1 }))
    .sort((a, b) => b.visibility - a.visibility)
  const you = resolveYou(ranked, yourBrand)

  return {
    roster: roster.map((b) => b.name),
    brands: buildPeecBrandRows(currentRes.data ?? [], priorRes.data ?? [], used, usedPrior, you),
    priorOnly: buildPeecPriorOnly(currentRes.data ?? [], priorRes.data ?? []),
    trend: buildTrend(ytdRows, you),
    trendLastYear,
    usedAsSourceBasis: 'answers',
    you,
  }
}

export const getPeecVisibilityV2 = cached('peec', 'getVisibilityV2', getPeecVisibilityV2Impl, {
  // v4: priorOnly (brands with a comparison row and none this window), for the rank KPI's prior rank (PR #642 round 5).
  // v5: ties ranked by name (#651) and the client by the shared exact-first rule (#653).
  // v6: tied brands share a rank (#656 review).
  // v7: absent position/share-of-voice fields on rows Peec sends without a mention count as 0, not NaN.
  // v8: early in a year the trend is last year, named by trendLastYear (issue 882).
  version: 'v8',
  keyPart: trendKey,
  healthCritical: false,
  extractTags: ([clientSlug]) => ({ client: clientSlug }),
})
