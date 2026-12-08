import { describe, expect, it } from 'vitest'
import { byVisibility, competitionRank, rankBrands, rankValue } from './rank'

describe('rank (#651, #656 review)', () => {
  it('a tie is exact and transitive: values within the rounding are one value', () => {
    const [a, b, c] = [50, 50 + 0.4e-6, 50 + 0.8e-6]
    // An epsilon of 1e-6 called a~b and b~c ties but a, c apart. Rounded, a and b tie and c is ahead of both.
    expect(rankValue(a)).toBe(rankValue(b))
    expect(rankValue(c)).toBeGreaterThan(rankValue(b))
    expect(competitionRank(a, [a, b, c])).toBe(2)
    expect(competitionRank(b, [a, b, c])).toBe(2)
    expect(competitionRank(c, [a, b, c])).toBe(1)
  })

  it('a tie rebuilt in floating point is a tie', () => {
    expect(rankValue((7 / 90) * 100)).toBe(rankValue((3 / 90) * 100 - (3 / 90 - 7 / 90) * 100))
  })

  it('tied brands share a rank and are listed by name, ignoring case', () => {
    const rows = [{ name: 'Zeta', visibility: 10 }, { name: 'iPullRank', visibility: 10 }, { name: 'Top', visibility: 40 }]
    expect(rankBrands(rows).map((b) => [b.name, b.rank])).toEqual([['Top', 1], ['iPullRank', 2], ['Zeta', 2]])
  })

  it('names equal ignoring case fall back to the raw name, so the order is total', () => {
    const a = { name: 'acme', visibility: 1 }
    const b = { name: 'Acme', visibility: 1 }
    expect(byVisibility(a, b)).toBe(-byVisibility(b, a))
    expect(byVisibility(a, b)).not.toBe(0)
  })
})
