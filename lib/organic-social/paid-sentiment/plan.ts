// lib/organic-social/paid-sentiment/plan.ts
// Which steps each phase needs (spec 2026-12-02-paid-ads-sentiment-design.md, 7.1, D9, D14, D17, D19). Pure parts here; the
// worker reads the stores and calls these. The same comments and stores always give the same steps.
import { LABEL_BATCH } from './jobs'
import type { StepInput } from './store'
import type { PaidComment } from './types'

/** Phase 1: one step per 100 comments that have no stored label, in cid order. A comment whose words match an earlier
 *  unlabelled comment rides on it (`also`), so identical texts are sent once. `size` counts every comment a step covers. */
export function planLabels(comments: PaidComment[], stored: Set<string>): StepInput[] {
  const reps: PaidComment[] = []
  const also: Record<number, number[]> = {}
  const repByHash = new Map<string, number>()
  for (const c of comments) {
    if (stored.has(`${c.interactionId} ${c.textHash}`)) continue
    const rep = repByHash.get(c.textHash)
    if (rep !== undefined) { (also[rep] ??= []).push(c.cid); continue }
    repByHash.set(c.textHash, c.cid)
    reps.push(c)
  }
  const steps: StepInput[] = []
  for (let i = 0; i < reps.length; i += LABEL_BATCH) {
    const cids = reps.slice(i, i + LABEL_BATCH).map((c) => c.cid)
    const a: Record<number, number[]> = {}
    for (const cid of cids) if (also[cid]) a[cid] = also[cid]
    steps.push({ phase: 1, seq: steps.length + 1, kind: 'label', sentiment: null, size: cids.length + Object.values(a).reduce((t, x) => t + x.length, 0), input: { cids, also: a } })
  }
  return steps
}

/** D9: themes ranked by how many comments carry them, ties in the list's order, at most 5, none with no comment. */
export function topThemes(list: { key: string; title: string }[], tags: (string | null)[]): { key: string; title: string; count: number }[] {
  const count = new Map<string, number>()
  for (const t of tags) if (t !== null) count.set(t, (count.get(t) ?? 0) + 1)
  return list.map((t, i) => ({ ...t, count: count.get(t.key) ?? 0, i }))
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count || a.i - b.i)
    .slice(0, 5)
    .map(({ key, title, count: n }) => ({ key, title, count: n }))
}
