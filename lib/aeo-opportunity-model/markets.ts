// The countries the tool covers, one row each (spec 2026-12-15 4.1). A plain module with no server import: the browser reads it
// too. Profound's codes are proven by request (docs/findings/2026-12-15-aeo-profound-countries.md): it takes and answers UK where
// its docs describe alpha-3. Ahrefs' and Peec's UK and Canada codes are from their docs, not yet proven by request (spec section 2).
// To add a country, prove its Profound code by request first, read the other two in the vendors' docs, then add a row here.
import { z } from 'zod'

/** Our codes are Peec's. The pitch sets the country, so staff see it and never pick it. */
export const MARKET_CODES = ['US', 'GB', 'CA'] as const
export type MarketCode = (typeof MARKET_CODES)[number]
const REGIONS = ['USA', 'UK', 'CAN'] as const
export type ProfoundRegion = (typeof REGIONS)[number]

type Market = {
  name: string
  /** Profound's `regions` code, and the record of the country in the evidence and a saved version. */
  profound: ProfoundRegion
  ahrefs: string
  /** The words under Ahrefs in the source list. */
  ahrefsScope: string
  /** The first month Profound has for the country, or null when there is no limit to name. */
  firstProfoundMonth: string | null
}

export const MARKETS: Record<MarketCode, Market> = {
  US: { name: 'United States', profound: 'USA', ahrefs: 'us', ahrefsScope: 'U.S. average monthly search volume', firstProfoundMonth: null },
  GB: { name: 'United Kingdom', profound: 'UK', ahrefs: 'gb', ahrefsScope: 'UK average monthly search volume', firstProfoundMonth: '2026-01' },
  CA: { name: 'Canada', profound: 'CAN', ahrefs: 'ca', ahrefsScope: 'Canada average monthly search volume', firstProfoundMonth: '2026-01' },
}

export const marketSchema = z.enum(MARKET_CODES)
export const regionSchema = z.enum(REGIONS)

/** A Peec project's country as one of ours. None set reads as the U.S., as it always has. Null: not covered. */
export function marketOf(country: string | null | undefined): MarketCode | null {
  if (!country) return 'US'
  return MARKET_CODES.find((code) => code === country) ?? null
}

/** The country evidence was read for, from the Profound region it records. */
export const marketOfRegion = (region: ProfoundRegion): MarketCode => MARKET_CODES.find((code) => MARKETS[code].profound === region)!

/** A stored code's name for a list read straight from the database. A code this build doesn't know shows as it is. */
export function marketName(code: string): string {
  const known = MARKET_CODES.find((own) => own === code)
  return known ? MARKETS[known].name : code
}
