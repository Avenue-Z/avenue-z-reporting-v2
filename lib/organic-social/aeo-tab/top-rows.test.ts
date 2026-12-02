import { describe, expect, it } from 'vitest'
import { SORT_KEYS, TABLE_CAP, bestFirst, capRows, topBy } from './top-rows'

type R = { rank: number; retrievals: number; totalCitations: number; citationRate: number | null; citationShare: number; citationPosition: number | null }
const row = (rank: number, o: Partial<R> = {}): R => ({ rank, retrievals: 1000 - rank, totalCitations: 0, citationRate: null, citationShare: 0, citationPosition: null, ...o })
const ranks = (rs: { rank: number }[]) => rs.map((r) => r.rank)

describe('the sortable columns and their best direction', () => {
  it('the socials tables sort on three columns, URL Gaps on five, in the table\'s order', () => {
    expect(SORT_KEYS.socials).toEqual(['retrievals', 'totalCitations', 'citationRate'])
    expect(SORT_KEYS.gaps).toEqual(['citationShare', 'citationPosition', 'retrievals', 'totalCitations', 'citationRate'])
    expect(TABLE_CAP).toBe(50)
  })
  it('highest is best, except citation position, where 1 is best; missing values last; ties by rank', () => {
    const rs = [row(1, { citationPosition: 3, totalCitations: 5 }), row(2, { citationPosition: null, totalCitations: 9 }), row(3, { citationPosition: 1.5, totalCitations: 5 })]
    expect(ranks([...rs].sort(bestFirst('citationPosition')))).toEqual([3, 1, 2])
    expect(ranks([...rs].sort(bestFirst('totalCitations')))).toEqual([2, 1, 3])
    expect(ranks([row(1), row(2, { citationRate: 0.4 }), row(3)].sort(bestFirst('citationRate')))).toEqual([2, 1, 3])
  })
})

describe('topBy', () => {
  it('the best n by one column', () => {
    const rs = Array.from({ length: 10 }, (_, i) => row(i + 1, { totalCitations: i }))
    expect(ranks(topBy(rs, 'totalCitations', 3))).toEqual([10, 9, 8])
  })
})

describe('capRows', () => {
  it('a table at or under the cap is returned whole, in rank order', () => {
    const rs = Array.from({ length: 50 }, (_, i) => row(i + 1))
    expect(capRows(rs, SORT_KEYS.gaps)).toEqual(rs)
  })
  it('keeps the first 50 by rank plus the best 50 by every column, in rank order, and nothing else', () => {
    // 200 rows: ranks 1 to 50 are the table's top; 151 to 200 are the most cited; rank 120 alone has the best position.
    const rs = Array.from({ length: 200 }, (_, i) => row(i + 1, { totalCitations: i >= 150 ? i : 0, citationShare: i >= 150 ? i / 1000 : 0, citationPosition: i === 119 ? 1 : null }))
    const kept = ranks(capRows(rs, SORT_KEYS.gaps))
    expect(kept).toEqual([...Array.from({ length: 50 }, (_, i) => i + 1), 120, ...Array.from({ length: 50 }, (_, i) => i + 151)])
  })
  it('never keeps a row that is in no top 50', () => {
    const rs = Array.from({ length: 120 }, (_, i) => row(i + 1))
    expect(capRows(rs, SORT_KEYS.socials)).toHaveLength(50)
  })
  it('a cap of 0 keeps nothing', () => {
    expect(capRows([row(1)], SORT_KEYS.socials, 0)).toEqual([])
  })
})
