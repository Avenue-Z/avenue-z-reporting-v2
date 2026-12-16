import { brandKey, matchClientName } from '@/lib/aeo/client-match'

// One authoritative "you" for the v2 visibility tables and trends. A configured client brand name is the only authority
// when set, matched by the rule every Peec and Profound tile uses (matchClientName, #653): the name spelled exactly as
// configured, else the one case or spacing variant, else nobody; never a substring. Only without a configured name does
// the provider's own flag decide.
export function resolveYou(brands: readonly { name: string; isOwn: boolean }[], yourBrand: string): string | null {
  const configured = yourBrand.trim()
  if (configured !== '') {
    const chosen = matchClientName(brands.map((b) => b.name), yourBrand)
    if (chosen === null) {
      const alike = Array.from(new Set(brands.map((b) => b.name).filter((n) => brandKey(n) === brandKey(configured))))
      console.warn(alike.length > 1
        ? `[aeo-v2] several brands match the client: ${alike.join(', ')}; none is spelled "${yourBrand}", so none is the client`
        : `[aeo-v2] no tracked brand is named "${configured}"`)
    }
    return chosen
  }
  const own = Array.from(new Set(brands.filter((b) => b.isOwn).map((b) => b.name)))
  if (own.length === 0) return null
  // Several own brands: the first (best-ranked).
  if (own.length > 1) console.warn(`[aeo-v2] several brands match the client: ${own.join(', ')}; using ${own[0]}`)
  return own[0]
}
