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

/** Our AEOModel -> Profound's model display name. Claude and Copilot have no
 *  Profound sentiment data, so selecting them yields an honest empty result
 *  rather than a fallback to all-models. The v2 report's `model` filter takes
 *  these names (verified live 2026-12-08: it is echoed back and applied). */
export const PROFOUND_MODEL_BY_AEO: Record<AEOModel, string | null> = {
  ChatGPT:    'ChatGPT',
  Perplexity: 'Perplexity',
  Gemini:     'Google Gemini',
  Google:     'Google AI Overviews',
  Claude:     null,
  Copilot:    null,
}

/** Resolve the active model filter to the set of Profound model names to keep.
 *  null  -> no filter (aggregate every model).
 *  Set   -> keep only these Profound model names. May be EMPTY when the only
 *           selected models are ones Profound does not track (Claude/Copilot),
 *           which correctly yields zero data instead of silently widening to all. */
export function selectedProfoundModels(models: AEOModel[] | null | undefined): Set<string> | null {
  if (!models || models.length === 0) return null
  const set = new Set<string>()
  for (const m of models) {
    const name = PROFOUND_MODEL_BY_AEO[m]
    if (name) set.add(name)
  }
  return set
}

/** Positive share of classified sentiment, 0-100. null when nothing is
 *  classified (positive + negative === 0), so the card can render "no data"
 *  rather than a misleading 0%. */
export function positiveShare(positive: number, negative: number): number | null {
  const total = positive + negative
  if (total <= 0) return null
  return (positive / total) * 100
}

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
    const urls = [...new Set((row.cited_websites ?? []).filter((s): s is string => typeof s === 'string' && s.length > 0))].map(sourceUrl)
    const theme = { title, share: finiteOr0(row.occurrence), urls }
    if (positive > negative) positiveThemes.push(theme)
    else if (negative > positive) negativeThemes.push(theme)
  }
  positiveThemes.sort((a, b) => b.share - a.share)
  negativeThemes.sort((a, b) => b.share - a.share)
  return { positiveThemes: positiveThemes.slice(0, topN), negativeThemes: negativeThemes.slice(0, topN) }
}
