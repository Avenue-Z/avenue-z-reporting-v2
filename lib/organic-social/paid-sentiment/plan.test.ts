import { describe, expect, it } from 'vitest'
import { planLabels, topThemes } from './plan'
import type { PaidComment } from './types'

const c = (cid: number, text: string): PaidComment => ({ cid, interactionId: `i${cid}`, commentAt: '2026-11-03T10:00:00Z', text, textHash: `h:${text}`, cut: false })

describe('planLabels (spec 7.1 phase 1, D17)', () => {
  it('only comments with no stored label, identical texts once, in batches of 100 in cid order', () => {
    const cs = Array.from({ length: 250 }, (_, i) => c(i + 1, `text ${i + 1}`))
    cs.push(c(251, 'text 1')) // the same words as cid 1
    const stored = new Set(cs.slice(0, 60).map((x) => `${x.interactionId} ${x.textHash}`))
    const steps = planLabels(cs, stored)
    expect(steps.map((s) => [s.seq, (s.input as { cids: number[] }).cids.length, s.size])).toEqual([[1, 100, 100], [2, 91, 91]])
    expect((steps[0].input as { cids: number[] }).cids[0]).toBe(61)
    // cid 251 has cid 1's words, and cid 1 is stored, so 251 rides on the first unstored text with that hash: it is its own rep.
    expect((steps[1].input as { also: Record<string, number[]> }).also).toEqual({})
  })

  it('a second comment with the same words rides on the first', () => {
    const steps = planLabels([c(1, 'Same'), c(2, 'Other'), c(3, 'Same')], new Set())
    expect(steps).toEqual([{ phase: 1, seq: 1, kind: 'label', sentiment: null, size: 3, input: { cids: [1, 2], also: { 1: [3] } } }])
  })

  it('nothing to label gives no steps', () => {
    expect(planLabels([c(1, 'a')], new Set(['i1 h:a']))).toEqual([])
  })
})

describe('topThemes (D9)', () => {
  it('ranks by count, ties by list order, at most 5, and drops themes no comment has', () => {
    const list = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((key) => ({ key, title: `Theme ${key}` }))
    const tags = ['b', 'b', 'a', 'c', 'c', 'd', 'e', 'f', null, null, null]
    expect(topThemes(list, tags)).toEqual([
      { key: 'b', title: 'Theme b', count: 2 }, { key: 'c', title: 'Theme c', count: 2 }, { key: 'a', title: 'Theme a', count: 1 },
      { key: 'd', title: 'Theme d', count: 1 }, { key: 'e', title: 'Theme e', count: 1 },
    ])
  })
})
