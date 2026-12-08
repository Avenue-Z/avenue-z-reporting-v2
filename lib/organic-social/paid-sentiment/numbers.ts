// lib/organic-social/paid-sentiment/numbers.ts
// Every number on the Paid pill, from stored counts only (spec 2026-12-02-paid-ads-sentiment-design.md, section 6, D3, D4,
// D10). Pure. Shares are whole percents; a change is the relative change in whole percent; no comparison is null, never
// Infinity.

export type PaidCounts = { n: number; pos: number; neu: number; neg: number }
/** Last month: an approved run's counts, or a delivered deck's history row (whole percents, count nullable). */
export type PaidPrevious = { kind: 'run'; counts: PaidCounts } | { kind: 'history'; n: number | null; pos: number; neu: number; neg: number } | null
export type Tile = { value: number; change: number | null }

const rel = (now: number, prev: number | null | undefined): number | null =>
  prev === null || prev === undefined || prev === 0 ? null : Math.round(100 * (now / prev - 1))

export function paidTiles(now: PaidCounts, prev: PaidPrevious): { comments: Tile; positive: Tile; neutral: Tile; negative: Tile } {
  const share = (c: number) => (now.n === 0 ? 0 : (100 * c) / now.n)
  const prevShare = (k: 'pos' | 'neu' | 'neg'): number | null => {
    if (!prev) return null
    if (prev.kind === 'run') return prev.counts.n === 0 ? null : (100 * prev.counts[k]) / prev.counts.n
    return prev[k]
  }
  const tile = (k: 'pos' | 'neu' | 'neg'): Tile => {
    const s = share(now[k])
    if (now.n === 0) return { value: 0, change: null }
    // Against a history row (whole percents) this month's share is rounded first, as the Brand pill does (R2-14).
    const base = prev?.kind === 'history' ? Math.round(s) : s
    return { value: Math.round(s), change: rel(base, prevShare(k)) }
  }
  const prevN = prev?.kind === 'run' ? prev.counts.n : prev?.kind === 'history' ? prev.n : null
  return { comments: { value: now.n, change: rel(now.n, prevN) }, positive: tile('pos'), neutral: tile('neu'), negative: tile('neg') }
}

const day = (iso: string, timeZone: string) => new Intl.DateTimeFormat('en-US', { timeZone, month: 'long', day: 'numeric' }).format(new Date(iso))

/** The deck's sentence, from the first and last comment days in the zone, so a partly covered month says so (E2). */
export function paidSentence(n: number, firstAt: string, lastAt: string, timeZone: string): string {
  const count = `${n.toLocaleString('en-US')} ${n === 1 ? 'comment' : 'comments'}`
  return `In an analysis of ${count} from ${day(firstAt, timeZone)} through ${day(lastAt, timeZone)}, the following sentiment and themes were identified.`
}
