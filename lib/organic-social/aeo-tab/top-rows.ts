// lib/organic-social/aeo-tab/top-rows.ts
// The top 50 rows of an AEO Informed Social table (feedback 2026-12-01: "top 50 on the AEO Informed Social, across all those different
// tables"; spec docs/superpowers/specs/2026-12-01-aeo-tab-1201-feedback.md, section 4.4). The server sends each table the rows that are in
// the first 50 by the table's own order OR in the best 50 by any column a viewer can sort on, and the table then shows at most 50 of them.
// So whichever column is sorted, the viewer sees that column's real top 50 (Jasmine, 16:16: a row strong on one metric can sit low in the
// list), and the browser never receives the rest. Measured 2026-12-01 on staging: October YTD URL Gaps 932 rows (598 KB) become 153 (106 KB).
// Pure: the server section and the browser table both import it.

/** A table's sortable columns, in the order the table draws them (aeo-table.tsx). */
export const SORT_KEYS = {
  socials: ['retrievals', 'totalCitations', 'citationRate'],
  gaps: ['citationShare', 'citationPosition', 'retrievals', 'totalCitations', 'citationRate'],
} as const

export type SortKey = (typeof SORT_KEYS)['gaps'][number]
export const TABLE_CAP = 50

type Rankable = { rank: number }
const valueOf = (r: Rankable, key: SortKey): number | null => (r as unknown as Record<SortKey, number | null>)[key]

/** Each column's best direction: highest first, except Citation position, where 1 is best. A missing value is last; ties keep rank order. */
export function bestFirst(key: SortKey) {
  return (a: Rankable, b: Rankable): number => {
    const x = valueOf(a, key), y = valueOf(b, key)
    if (x === null || y === null) return x === y ? a.rank - b.rank : x === null ? 1 : -1
    return (key === 'citationPosition' ? x - y : y - x) || a.rank - b.rank
  }
}

/** The best `n` rows by one column. */
export function topBy<T extends Rankable>(rows: readonly T[], key: SortKey, n: number): T[] {
  return [...rows].sort(bestFirst(key)).slice(0, Math.max(0, n))
}

/** The rows in the first `cap` by rank or in the best `cap` by any of `keys`, in rank order. A table at or under the cap is returned whole. */
export function capRows<T extends Rankable>(rows: readonly T[], keys: readonly SortKey[], cap: number = TABLE_CAP): T[] {
  if (cap <= 0) return []
  const byRank = [...rows].sort((a, b) => a.rank - b.rank)
  if (byRank.length <= cap) return byRank
  const keep = new Set<T>(byRank.slice(0, cap))
  for (const key of keys) for (const r of topBy(byRank, key, cap)) keep.add(r)
  return byRank.filter((r) => keep.has(r))
}
