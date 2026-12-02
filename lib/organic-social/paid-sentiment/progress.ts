// lib/organic-social/paid-sentiment/progress.ts
// The staff status bar (spec 4, D21): how far a run is, from its stored steps only, never a timer. Pure, so the server and
// the browser compute the same bar.

export type PhaseName = 'read' | 'label' | 'propose' | 'tag' | 'examples' | 'takeaways' | 'finish'
export const PHASE_WEIGHTS: Record<PhaseName, number> = { read: 5, label: 45, propose: 5, tag: 30, examples: 5, takeaways: 5, finish: 5 }
/** The phases in the order a run moves through them (the status bar's stages). */
export const PHASE_ORDER: readonly PhaseName[] = ['read', 'label', 'propose', 'tag', 'examples', 'takeaways', 'finish']
const BY_NUMBER = PHASE_ORDER

export type ProgressStep = { phase: number; status: string; size: number }

/** Phases are created one after another, so every phase below the highest one present is complete (one with no steps
 *  too: every label stored). The highest fills by comments in finished steps over comments planned. */
export function progressOf(steps: ProgressStep[]): { percent: number; phase: PhaseName; done: number; total: number } {
  const top = steps.reduce((m, s) => Math.max(m, s.phase), 0)
  if (top === 0) return { percent: PHASE_WEIGHTS.read + PHASE_WEIGHTS.label, phase: 'propose', done: 0, total: 0 }
  let percent = 0
  for (let p = 0; p < top; p++) percent += PHASE_WEIGHTS[BY_NUMBER[p]]
  const current = steps.filter((s) => s.phase === top)
  const total = current.reduce((t, s) => t + s.size, 0)
  const done = current.filter((s) => s.status === 'done').reduce((t, s) => t + s.size, 0)
  const allDone = current.every((s) => s.status === 'done')
  const share = allDone ? 1 : total === 0 ? 0 : done / total
  percent += PHASE_WEIGHTS[BY_NUMBER[top]] * share
  return { percent: Math.round(percent), phase: BY_NUMBER[top], done, total }
}

const n = (x: number) => x.toLocaleString('en-US')

/** The words line under the bar. */
export function phaseLine(p: { phase: PhaseName; done: number; total: number }): string {
  switch (p.phase) {
    case 'read': return 'Reading the comment sheet'
    case 'label': return `Labelling comments: ${n(p.done)} of ${n(p.total)}`
    case 'propose': return 'Finding themes'
    case 'tag': return `Tagging comments: ${n(p.done)} of ${n(p.total)}`
    case 'examples': return 'Choosing examples'
    case 'takeaways': return 'Writing takeaways'
    case 'finish': return 'Saving the draft'
  }
}
