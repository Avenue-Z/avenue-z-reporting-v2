// The kit section swap with analysis boxes (#539, spec 2026-11-30 section 4.3a). kit-swap.tsx's redrawnSections, plus the
// tab's boxes: each kit section awaits the old section and chartBoxesFor together and hands both to a synchronous
// redraw. Made once per section and kept, so the element a render returns always has the same component and React never
// remounts the block. kit-swap.tsx itself is not edited, so the tiles and posts kits are untouched.
import type { ReactNode } from 'react'
import type { ChartKind } from '@/lib/organic-social/chart-boxes'
import type { OrganicSocialCtx } from '../ctx'
import { chartBoxesFor, type ChartBoxes } from './chart-box'
import type { KitFor, Section } from './kit-swap'

/** `kinds` may depend on the section, so a section reads (and on a failed read logs) only its own boxes. `extraKinds`, when
 *  given, adds the boxes a section draws on some tabs only (YouTube's extra graphs, spec 2026-12-14-youtube-tab-design.md
 *  4.3), read in the same request; without it every section reads exactly its own kinds, as before. */
export function redrawnSectionsWithBoxes<P>(
  kinds: readonly ChartKind[] | ((section: Section) => readonly ChartKind[]),
  ctxOf: (props: P) => OrganicSocialCtx,
  redraw: (node: ReactNode, boxes: ChartBoxes) => ReactNode,
  extraKinds?: (ctx: OrganicSocialCtx, section: Section) => readonly ChartKind[],
): { kitSectionFor: (section: Section) => Section; kitFor: KitFor } {
  const made = new Map<Section, Section>()
  function kitSectionFor(section: Section): Section {
    let kitted = made.get(section)
    if (!kitted) {
      const own = typeof kinds === 'function' ? kinds(section) : kinds
      kitted = async (props: never) => {
        const ctx = ctxOf(props as P)
        const more = extraKinds?.(ctx, section) ?? []
        const [node, boxes] = await Promise.all([section(props), chartBoxesFor(ctx, more.length ? [...own, ...more] : own)])
        return redraw(node, boxes)
      }
      made.set(section, kitted)
    }
    return kitted
  }
  return { kitSectionFor, kitFor: (section) => (typeof section === 'function' ? kitSectionFor(section as Section) : undefined) }
}
