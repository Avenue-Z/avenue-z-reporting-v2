import { describe, expect, it } from 'vitest'
import { MARKET_CODES, MARKETS, marketName, marketOf, marketOfRegion, marketSchema, regionSchema } from './markets'

describe('markets', () => {
  it('keeps the U.S. row exactly as the tool has always used it', () => {
    expect(MARKETS.US).toEqual({
      name: 'United States', profound: 'USA', ahrefs: 'us', ahrefsScope: 'U.S. average monthly search volume', firstProfoundMonth: null,
    })
  })

  // Profound answers UK, not the alpha-3 GBR (docs/findings/2026-12-15-aeo-profound-countries.md).
  it('holds the UK and Canada codes each vendor takes', () => {
    expect(MARKETS.GB).toEqual({ name: 'United Kingdom', profound: 'UK', ahrefs: 'gb', ahrefsScope: 'UK average monthly search volume', firstProfoundMonth: '2026-01' })
    expect(MARKETS.CA).toEqual({ name: 'Canada', profound: 'CAN', ahrefs: 'ca', ahrefsScope: 'Canada average monthly search volume', firstProfoundMonth: '2026-01' })
    expect(MARKET_CODES).toEqual(['US', 'GB', 'CA'])
  })

  // The Ahrefs batch splitter measures a request's length with one country code.
  it('has one code per vendor per country, and every Ahrefs code is two letters', () => {
    const rows = MARKET_CODES.map((code) => MARKETS[code])
    expect(new Set(rows.map((row) => row.profound)).size).toBe(rows.length)
    expect(new Set(rows.map((row) => row.ahrefs)).size).toBe(rows.length)
    for (const row of rows) expect(row.ahrefs).toMatch(/^[a-z]{2}$/)
  })

  it('reads a Peec country: none is the U.S., an unsupported one is nothing', () => {
    expect([null, undefined, '', 'US', 'GB', 'CA'].map(marketOf)).toEqual(['US', 'US', 'US', 'US', 'GB', 'CA'])
    // Not a country here, including the names every object carries.
    expect(['DE', 'us', 'UK', 'USA', 'toString', '__proto__'].map(marketOf)).toEqual([null, null, null, null, null, null])
  })

  it('maps a Profound region back to its country', () => {
    for (const code of MARKET_CODES) expect(marketOfRegion(MARKETS[code].profound)).toBe(code)
  })

  it('accepts only its own codes', () => {
    expect(['US', 'GB', 'CA'].every((code) => marketSchema.safeParse(code).success)).toBe(true)
    expect(['UK', 'USA', 'DE', '', null].some((code) => marketSchema.safeParse(code).success)).toBe(false)
    expect(['USA', 'UK', 'CAN'].every((code) => regionSchema.safeParse(code).success)).toBe(true)
    expect(['GBR', 'US', 'GB', '', null].some((code) => regionSchema.safeParse(code).success)).toBe(false)
  })

  it('names a stored code, and shows one it does not know as it is', () => {
    expect(['US', 'GB', 'CA', 'DE'].map(marketName)).toEqual(['United States', 'United Kingdom', 'Canada', 'DE'])
  })
})
