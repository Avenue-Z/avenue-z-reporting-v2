// lib/profound/sentiment.ts
// FB-065: brand Sentiment Insights sourced from Profound's own API, replacing
// the in-house Glean call that guessed tone from article headlines.
//
// Tina's original ask + example (a Profound export) called for: a sentiment
// KPI pill, Positive/Negative themes side-by-side, and (positive side) the
// sources cited per theme. Profound is where that analysis actually lives, so
// we pull it instead of regenerating it. Tina's v1 flag was that the card was
// static ("doesn't change when a new date range or model is selected"): this
// fetch is reactive to the date range (start/end) AND the model picker. The
// card renders the current period only, pill and themes with no prior-period
// comparison: the only caller passes compareRange=null and the UI never
// renders a delta, so there is no comparison-period path here.
// See memory project-sentiment-insights-profound-source.
//
// Endpoint: POST /v2/reports/sentiment (Profound answers 422 sentiment_v1_date_range_unsupported on the v1 report
// for any window ending on or after 2026-07-09, which emptied this card for every client; reproduced 2026-12-08).
// The v2 report covers Sentiment-type prompts only, and every metric is a percent:
//   - group_by []        -> positive_sentiment / negative_sentiment shares   -> the pill
//   - group_by ['claim'] -> each claim's polarity shares, `occurrence` (the share of answers making the claim) and
//                           up to 5 `cited_websites`                            -> the Positive / Negative lists
// Claims, not v2 themes, fill the lists: a claim is one polar statement ("Prohibitively Expensive Services"), while a
// v2 theme ("Client Fit") groups positive and negative claims, so splitting themes by polarity leaves Negative empty.
// v2 has no count metric, so the card shows each claim's share of answers instead of a mention count.
// Model scoping uses the report's `model` filter with Profound's display names, which Profound echoes back and
// applies (verified live: ChatGPT alone matches ChatGPT's row of a group_by ['model'] call).
// v2 has no sentiment before PROFOUND_SENTIMENT_FROM (2026-07-14): a window wholly before it is not sent, and one that
// starts before it is marked partial so the card can say what it covers.

import { cached } from '@/lib/cache'
import { parseDateRange } from '@/lib/ga4/client'
import { modelKeyOf, type AEOModel } from '@/lib/peec/models'
import { profoundPost, getCategoryId } from './client'
import {
  positiveShare,
  claimRowsToThemes,
  selectedProfoundModels,
  sentimentCoverage,
  type SentimentV2ClaimRow,
  type ProfoundSentimentTheme,
  type SentimentCoverage,
} from './sentiment-normalize'

const SENTIMENT_V2 = '/v2/reports/sentiment'
/** Claims per page: the v2 report's maximum. */
const CLAIM_PAGE = 50
/** Page cap, so a cursor that never ends cannot loop: 500 claims (Avenue Z had 34 over 30 days, 2026-12-08). */
export const CLAIM_MAX_PAGES = 10
/** Claims per list on the card. */
const THEMES_PER_SIDE = 8

type SentimentV2Resp<Row> = { info?: { next_cursor?: string | null } | null; data?: Row[] | null }
type ShareRow = { positive_sentiment?: number | null; negative_sentiment?: number | null }

export type { ProfoundSentimentTheme }

export type ProfoundSentiment = {
  /** Share of classified mentions that are positive, 0-100. null when the
   *  period/model selection has no classified sentiment (no fake 0%). */
  positivePct: number | null
  /** Percentage-point change in positivePct vs the comparison period, or null
   *  when no comparison period is active / prior has no data. */
  positivePctDelta: number | null
  positiveThemes: ProfoundSentimentTheme[]
  negativeThemes: ProfoundSentimentTheme[]
  /** How much of the window Profound's v2 sentiment covers (it starts on PROFOUND_SENTIMENT_FROM): 'none' is never
   *  asked about, 'partial' is shown with a note. */
  coverage: SentimentCoverage
}

function resolveAsset(): string {
  const asset = process.env.PROFOUND_AI_YOUR_BRAND ?? process.env.PEEC_AI_YOUR_BRAND ?? ''
  if (!asset) throw new Error('Missing env var: PROFOUND_AI_YOUR_BRAND (brand asset name for Profound sentiment)')
  return asset
}

/** Every claim row for the window, following the cursor up to CLAIM_MAX_PAGES. */
async function fetchClaims(base: Record<string, unknown>, clientSlug: string | null | undefined): Promise<SentimentV2ClaimRow[]> {
  const rows: SentimentV2ClaimRow[] = []
  let cursor: string | null = null
  for (let page = 0; page < CLAIM_MAX_PAGES; page++) {
    const resp = (await profoundPost(SENTIMENT_V2, {
      ...base,
      group_by: ['claim'],
      metrics: ['positive_sentiment', 'negative_sentiment', 'occurrence'],
      include_cited_websites: true,
      limit: CLAIM_PAGE,
      sort: { field: 'occurrence', dir: 'desc' },
      ...(cursor ? { cursor } : {}),
    })) as unknown as SentimentV2Resp<SentimentV2ClaimRow>
    rows.push(...(resp.data ?? []))
    cursor = resp.info?.next_cursor ?? null
    // Rows come most frequent first, so once both lists are full a later page cannot change the card.
    const { positiveThemes, negativeThemes } = claimRowsToThemes(rows, THEMES_PER_SIDE)
    if (!cursor || (positiveThemes.length === THEMES_PER_SIDE && negativeThemes.length === THEMES_PER_SIDE)) return rows
  }
  console.warn(`[profound] sentiment claims stopped at ${CLAIM_MAX_PAGES} pages slug=${clientSlug ?? 'default'}: lists show the most frequent claims fetched`)
  return rows
}

/**
 * Resolve the Profound category id + brand asset for a call. Client-row
 * values (clients.profound_category_id / clients.peec_your_brand) are the
 * source of truth (#138 P6/P7: the card used to be gated on a hardcoded
 * 'avenue-z' slug and always read Avenue Z's env vars, which would silently
 * cross-leak into a second Profound client's report). Falls back to the
 * legacy env vars only when no clientSlug is given. A named client with no
 * profoundCategoryId or peecYourBrand throws: the env values belong to another
 * client.
 */
async function resolveProfoundConfig(
  clientSlug: string | null | undefined,
): Promise<{ categoryId: string; asset: string }> {
  if (clientSlug) {
    // A named client uses only its own row: the env category and brand belong to another client. peec_your_brand is the
    // brand name Profound is asked about as well as Peec's, so it must stay set when a client moves off Peec.
    const { getClientBySlug } = await import('@/lib/db/queries')
    const config = await getClientBySlug(clientSlug)
    if (!config?.profoundCategoryId) throw new Error(`[profound] no Profound category configured for ${clientSlug}`)
    if (!config.peecYourBrand) throw new Error(`[profound] no brand name (peec_your_brand) configured for ${clientSlug}`)
    return { categoryId: config.profoundCategoryId, asset: config.peecYourBrand }
  }
  return { categoryId: await getCategoryId(), asset: resolveAsset() }
}

async function getProfoundSentimentImpl(
  // #138 P6/P7: threaded through from PR Influence so brand/category resolve
  // per client and the cache key below carries a client dimension. null/
  // undefined keeps the legacy env-only path (see resolveProfoundConfig).
  clientSlug: string | null | undefined,
  dateRange: string,
  // Accepted for call-site/cache-key compatibility only: the card is
  // pill-only for the current period (#138 P10), so this is never read.
  // The only caller (SentimentInsightsSection) always passes null, and the
  // UI never renders a delta.
  _compareRange: string | null,
  models: AEOModel[] | null,
): Promise<ProfoundSentiment> {
  const { categoryId, asset } = await resolveProfoundConfig(clientSlug)
  const selected = selectedProfoundModels(models)
  const { startDate, endDate } = parseDateRange(dateRange)
  const coverage = sentimentCoverage(startDate, endDate)
  // Wholly before Profound's v2 sentiment starts: it has nothing, so it is not asked, and the card says when it starts.
  if (coverage === 'none') return { positivePct: null, positivePctDelta: null, positiveThemes: [], negativeThemes: [], coverage }

  const base: Record<string, unknown> = {
    category_id: categoryId,
    asset,
    start_date: startDate,
    end_date: endDate,
    ...(selected ? { filter: { field: 'model', op: 'in', value: [...selected] } } : {}),
  }

  const [overall, claims] = await Promise.all([
    profoundPost(SENTIMENT_V2, { ...base, group_by: [], metrics: ['positive_sentiment', 'negative_sentiment'] }) as unknown as Promise<SentimentV2Resp<ShareRow>>,
    fetchClaims(base, clientSlug),
  ])

  // A window with no classified answers comes back as `data: []`, which leaves the pill null, never 0%.
  const row = overall.data?.[0]
  const positive = row?.positive_sentiment
  const negative = row?.negative_sentiment
  const positivePct = Number.isFinite(positive) && Number.isFinite(negative) ? positiveShare(positive as number, negative as number) : null

  return {
    positivePct,
    // No prior-period comparison for this card (see param comment above).
    positivePctDelta: null,
    ...claimRowsToThemes(claims, THEMES_PER_SIDE),
    coverage,
  }
}

/**
 * Cache-key tag builder for getProfoundSentiment, exported so it can be unit
 * tested directly (see sentiment.test.ts). Keyed on client + dateRange +
 * compareRange + the selected-model key, so the pill and themes are cached
 * per (client, period, model selection) exactly like the rest of the AEO tab.
 *
 * #138 P7: `client` was added because Profound sentiment used to be a single-
 * account (Avenue Z) feed with no client dimension in the cache key at all.
 * Once a second client is wired to Profound, two clients hitting the same
 * (dateRange, compareRange, models) would have collided on one cache entry
 * and served each other's sentiment data. `clientSlug ?? 'default'` keeps the
 * legacy no-slug call path (env-only resolution) on its own stable key too.
 */
export function sentimentCacheTags(
  args: readonly [string | null | undefined, string, string | null, AEOModel[] | null],
): { client: string; dateRange: string; compareRange: string; models: string } {
  const [clientSlug, dateRange, compareRange, models] = args
  return {
    client: clientSlug ?? 'default',
    dateRange,
    compareRange: compareRange ?? 'none',
    models: modelKeyOf(models),
  }
}

/**
 * Cached entry point. One-hour TTL.
 *
 * IMPORTANT: bump `version` whenever anything downstream of the cache changes
 * shape or logic (fetch params, filter rules, response mapping). The cache
 * key is (vendor, fn, version, today, ...args); missing a bump serves stale
 * results across deploys under the same key. v1 -> v2 landed alongside the
 * paginated /v1/prompts/answers fetch that replaced the bounded 2000-sample.
 * v2 -> v3 landed alongside the clientSlug parameter (#138 P6/P7): same
 * fetch/filter/mapping logic, but the cache key now carries a client
 * dimension so a second Profound client cannot collide with Avenue Z's key.
 * v3 -> v4: the /v2/reports/sentiment report, claims with a share of answers
 * instead of themes with a mention count (the result's shape changed).
 * v4 -> v5: the result carries `coverage`, and Claude and Copilot are asked for.
 */
export const getProfoundSentiment = cached(
  'profound',
  'getProfoundSentiment',
  getProfoundSentimentImpl,
  {
    version: 'v5-profound-sentiment-v2-coverage',
    ttlSeconds: 3600,
    extractTags: sentimentCacheTags,
  },
)
