/** Case and spacing do not distinguish two brand names; anything else does. NFC only (canonical forms), not NFKC, so the
 *  match stays as close as possible to the exact `is` filters the providers' model and prompt requests send. */
export const brandKey = (s: string): string => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()

/**
 * The client among a provider's brand names, by one rule for Peec and Profound (PR #624 review, rounds 4 and 5; #653).
 * It is ONE name, never a substring match: "Renaissance Benefits" is not "Renaissance".
 * 1. The name spelled exactly as configured.
 * 2. Otherwise a case or spacing variant, only when exactly one distinct name normalizes to the configured one.
 * 3. Otherwise nobody: the client is unidentified, and the tiles say so.
 */
export function matchClientName(names: Iterable<string>, yourBrand: string): string | null {
  if (!yourBrand) return null
  const distinct = new Set(names)
  if (distinct.has(yourBrand)) return yourBrand
  const key = brandKey(yourBrand)
  if (key === '') return null
  const alike = Array.from(distinct).filter((n) => brandKey(n) === key)
  return alike.length === 1 ? alike[0] : null
}
