/** Visibility (0-100) differences smaller than this are a tie. Visibility is a floating-point ratio, so two brands level
 *  in a period can differ in the last bits (PR #583 review, round 2). Real visibility steps are far larger: 1 answer in
 *  10,000 is 0.01 points. */
export const RANK_TIE_EPSILON = 1e-6

/**
 * The one ranking order for AEO Overview v2 (#651): visibility, highest first; a tie (within RANK_TIE_EPSILON) goes to
 * the name, in code-point order, so it never depends on the order a provider returned its rows. Section 02's table
 * numbers its rows by it, and the rank tile ranks both periods by it, so the two always show the client at one rank.
 */
export function byVisibility(a: { name: string; visibility: number }, b: { name: string; visibility: number }): number {
  const d = b.visibility - a.visibility
  if (Math.abs(d) > RANK_TIE_EPSILON) return d
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}
