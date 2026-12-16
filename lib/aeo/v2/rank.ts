import { brandKey } from '@/lib/aeo/client-match'

/** Visibility (0-100) as ranks compare it: rounded to 1e-6 points. Visibility is a floating-point ratio, so two brands
 *  level in a period can differ in the last bits (PR #583 review, round 2); rounding makes a tie exact, and so transitive,
 *  which an epsilon comparison is not (#656 review). Real visibility steps are far larger: 1 answer in 10,000 is 0.01. */
export const rankValue = (visibility: number): number => Math.round(visibility * 1e6)

/**
 * The display order for AEO Overview v2 (#651): visibility, highest first. Tied brands are listed by name (case and spacing
 * ignored, then the raw name), so the order never depends on the order a provider returned its rows. The order decides only
 * where a row is listed; tied brands share their rank number (competitionRank).
 */
export function byVisibility(a: { name: string; visibility: number }, b: { name: string; visibility: number }): number {
  const d = rankValue(b.visibility) - rankValue(a.visibility)
  if (d !== 0) return d
  return brandKey(a.name).localeCompare(brandKey(b.name), 'en') || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
}

/**
 * Competition ranking ("1, 1, 3"): one more than the number of brands strictly ahead, so tied brands share a rank and a
 * name never decides one (#656 review). Section 02's table and the rank tile both use it, so they always show the client
 * at one rank, and a steady tie never reads as a move.
 */
export function competitionRank(visibility: number, all: readonly number[]): number {
  const v = rankValue(visibility)
  return 1 + all.filter((o) => rankValue(o) > v).length
}

/** Brands in byVisibility order, each with its competition rank. */
export function rankBrands<T extends { name: string; visibility: number }>(rows: readonly T[]): (T & { rank: number })[] {
  const all = rows.map((r) => r.visibility)
  return [...rows].sort(byVisibility).map((r) => ({ ...r, rank: competitionRank(r.visibility, all) }))
}
