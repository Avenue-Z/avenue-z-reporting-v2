// lib/profound/sentiment-normalize.ts
// FB-065: pure parsing + normalization for Profound sentiment responses.
// Dependency-free (no DB / network / framework imports) so it is unit testable
// in isolation. lib/profound/sentiment.ts composes these with the cached fetch.

import type { AEOModel } from '@/lib/peec/models'

export type ProfoundSentimentTheme = {
  title: string   // Profound's claim label, e.g. "Prohibitively Expensive Services"
  share: number   // percent (0-100) of the period's sentiment answers that made this claim (v2 `occurrence`)
  urls: string[]  // sites Profound lists as cited for this claim (v2 `cited_websites`, at most 5)
}

/** One row of /v2/reports/sentiment grouped by `claim`, with the fields we read. Live (Avenue Z, 2026-11-07..12-06):
 *  `{ claim: { id, name }, positive_sentiment: 100, negative_sentiment: 0, occurrence: 25.46, cited_websites:
 *  ['avenuez.com/ai-lab/', ...] }`. Every metric is a percent; `occurrence` is the claim's answers over all answers. */
export type SentimentV2ClaimRow = {
  claim?: { name?: string | null } | null
  positive_sentiment?: number | null
  negative_sentiment?: number | null
  occurrence?: number | null
  cited_websites?: (string | null)[] | null
}

/** Our AEOModel -> the model name the v2 report's `model` filter takes. Verified live 2026-12-08: the filter is
 *  echoed back and applied; "Claude" and "Microsoft Copilot" are accepted, while "Anthropic Claude", "Copilot" and
 *  "Gemini" are refused with 422 "Unknown model". A model a category does not track returns an empty card, never
 *  every model's numbers (Avenue Z's category covers ChatGPT, Google Gemini and Google AI Overviews). */
export const PROFOUND_MODEL_BY_AEO: Record<AEOModel, string> = {
  ChatGPT:    'ChatGPT',
  Perplexity: 'Perplexity',
  Gemini:     'Google Gemini',
  Google:     'Google AI Overviews',
  Claude:     'Claude',
  Copilot:    'Microsoft Copilot',
}

/** Resolve the active model filter to the Profound model names to keep: null for no filter (every model). */
export function selectedProfoundModels(models: AEOModel[] | null | undefined): Set<string> | null {
  if (!models || models.length === 0) return null
  return new Set(models.map((m) => PROFOUND_MODEL_BY_AEO[m]))
}

/** The first day Profound's v2 sentiment report has data: live 2026-12-08 on Avenue Z's category, 2026-07-13 and every
 *  earlier day (2025, March and June 2026 included) return `data: []`, and 2026-07-14 has data. Profound rebuilt
 *  Sentiment in June 2026; v1, which held the older dates, refuses any window ending on or after 2026-07-09. */
export const PROFOUND_SENTIMENT_FROM = '2026-07-14'

/** How much of a window ('YYYY-MM-DD' bounds, inclusive) Profound's v2 sentiment covers. */
export type SentimentCoverage = 'all' | 'partial' | 'none'

export function sentimentCoverage(startDate: string, endDate: string): SentimentCoverage {
  if (endDate < PROFOUND_SENTIMENT_FROM) return 'none'
  return startDate < PROFOUND_SENTIMENT_FROM ? 'partial' : 'all'
}

/** Positive share of classified sentiment, 0-100. null when nothing is
 *  classified (positive + negative === 0), so the card can render "no data"
 *  rather than a misleading 0%. */
export function positiveShare(positive: number, negative: number): number | null {
  const total = positive + negative
  if (total <= 0) return null
  return (positive / total) * 100
}

/** Sites shown per theme: the card's footer promises up to 5, and the schema puts no maximum on `cited_websites`. */
const MAX_SOURCES = 5

const finiteOr0 = (n: number | null | undefined): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0)

/** Profound lists cited sites without a scheme ('avenuez.com/ai-lab/'); a link needs one. */
export function sourceUrl(site: string): string {
  return /^https?:\/\//i.test(site) ? site : `https://${site}`
}

/** Split claim rows into the card's Positive and Negative lists by dominant polarity (exact ties and nameless rows
 *  are dropped), each sorted by share of answers, descending, and capped to topN. Live claims are 100/0 polar;
 *  the polarity test still guards a mixed one. */
export function claimRowsToThemes(
  rows: SentimentV2ClaimRow[],
  topN = 8,
): { positiveThemes: ProfoundSentimentTheme[]; negativeThemes: ProfoundSentimentTheme[] } {
  const positiveThemes: ProfoundSentimentTheme[] = []
  const negativeThemes: ProfoundSentimentTheme[] = []
  for (const row of rows) {
    const title = (row.claim?.name ?? '').trim()
    if (!title) continue
    const positive = finiteOr0(row.positive_sentiment)
    const negative = finiteOr0(row.negative_sentiment)
    const urls = [...new Set((row.cited_websites ?? []).filter((s): s is string => typeof s === 'string' && s.length > 0))].slice(0, MAX_SOURCES).map(sourceUrl)
    const theme = { title, share: finiteOr0(row.occurrence), urls }
    if (positive > negative) positiveThemes.push(theme)
    else if (negative > positive) negativeThemes.push(theme)
  }
  positiveThemes.sort((a, b) => b.share - a.share)
  negativeThemes.sort((a, b) => b.share - a.share)
  return { positiveThemes: positiveThemes.slice(0, topN), negativeThemes: negativeThemes.slice(0, topN) }
}
