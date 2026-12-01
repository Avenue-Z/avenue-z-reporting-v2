// The kit section swap with analysis boxes (#539, spec 2026-11-30 section 4.3a). kit-swap.tsx's redrawnSections, plus the
// tab's boxes: each kit section awaits the old section and chartBoxesFor together and hands both to a synchronous
// redraw. Made once per section and kept, so the element a render returns always has the same component and React never
// remounts the block. kit-swap.tsx itself is not edited, so the tiles and posts kits are untouched.
import type { ReactNode } from 'react'
import type { ChartKind } from '@/lib/organic-social/chart-boxes'
import type { OrganicSocialCtx } from '../ctx'
import { chartBoxesFor, type ChartBoxes } from './chart-box'
import type { KitFor, Section } from './kit-swap'

/** `kinds` may depend on the section, so a section reads (and on a failed read logs) only its own boxes. */
export function redrawnSectionsWithBoxes<P>(
  kinds: readonly ChartKind[] | ((section: Section) => readonly ChartKind[]),
  ctxOf: (props: P) => OrganicSocialCtx,
  redraw: (node: ReactNode, boxes: ChartBoxes) => ReactNode,
): { kitSectionFor: (section: Section) => Section; kitFor: KitFor } {
  const made = new Map<Section, Section>()
  function kitSectionFor(section: Section): Section {
    let kitted = made.get(section)
    if (!kitted) {
      const own = typeof kinds === 'function' ? kinds(section) : kinds
      kitted = async (props: never) => {
        const [node, boxes] = await Promise.all([section(props), chartBoxesFor(ctxOf(props as P), own)])
        return redraw(node, boxes)
      }
      made.set(section, kitted)
    }
    return kitted
  }
  return { kitSectionFor, kitFor: (section) => (typeof section === 'function' ? kitSectionFor(section as Section) : undefined) }
}
