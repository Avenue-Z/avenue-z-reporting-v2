// The kit walker helper with boxes (#539, spec 2026-11-30 section 4.3a): each kit section awaits the old section and the
// tab's boxes together, and is made once per section, as kit-swap.tsx's redrawnSections.
import { describe, expect, test, vi } from 'vitest'
import type { ReactNode } from 'react'
import { FIXTURE_ORGANIC_SOCIAL_CTX } from './__fixtures__/organic-social-ctx'
import type { OrganicSocialCtx } from '../ctx'

const boxes = vi.hoisted(() => ({ calls: [] as { ctx: unknown; kinds: unknown }[], resolve: null as null | ((v: unknown) => void) }))
vi.mock('./chart-box', () => ({
  chartBoxesFor: (ctx: unknown, kinds: unknown) => {
    boxes.calls.push({ ctx, kinds })
    return new Promise((r) => { boxes.resolve = r })
  },
}))

import { redrawnSectionsWithBoxes } from './kit-boxes'

const CTX: OrganicSocialCtx = { ...FIXTURE_ORGANIC_SOCIAL_CTX, chartBoxes: { role: 'INTERNAL_ADMIN', email: null, preview: false } }

describe('redrawnSectionsWithBoxes', () => {
  test('one kit section per section, kept, so React never remounts the block', () => {
    const { kitSectionFor, kitFor } = redrawnSectionsWithBoxes(['followers'], (p: OrganicSocialCtx) => p, (n) => n)
    const section = async () => null
    expect(kitSectionFor(section)).toBe(kitSectionFor(section))
    expect(kitFor(section)).toBe(kitSectionFor(section))
    expect(kitFor('div')).toBeUndefined()
  })

  test('the kinds can depend on the section, so each section reads only its own boxes', async () => {
    boxes.calls = []
    const a = async () => 'a', b = async () => 'b'
    const { kitSectionFor } = redrawnSectionsWithBoxes((s) => (s === a ? ['followers'] : ['engagements']), (p: OrganicSocialCtx) => p, (n) => n)
    void kitSectionFor(a)(CTX as never); void kitSectionFor(b)(CTX as never)
    await Promise.resolve()
    expect(boxes.calls.map((c) => c.kinds)).toEqual([['followers'], ['engagements']])
    boxes.resolve!({})
  })

  test('the old section and the box read start together; redraw gets the node and the boxes', async () => {
    boxes.calls = []
    let sectionResolve: (v: ReactNode) => void = () => {}
    const section = vi.fn<(p: { ctx: OrganicSocialCtx }) => Promise<ReactNode>>(() => new Promise<ReactNode>((r) => { sectionResolve = r }))
    const redraw = vi.fn((node: ReactNode, b: unknown) => ({ node, b }) as unknown as ReactNode)
    const { kitSectionFor } = redrawnSectionsWithBoxes(['ytd-followers', 'ytd-views'], (p: { ctx: OrganicSocialCtx }) => p.ctx, redraw)
    const out = kitSectionFor(section as never)({ ctx: CTX } as never)
    await Promise.resolve()
    expect(section).toHaveBeenCalledWith({ ctx: CTX })
    expect(boxes.calls).toEqual([{ ctx: CTX, kinds: ['ytd-followers', 'ytd-views'] }])
    const map = { 'ytd-views': { node: 'b', clientHas: true } }
    sectionResolve('old')
    boxes.resolve!(map)
    expect(await out).toEqual({ node: 'old', b: map })
  })
})
