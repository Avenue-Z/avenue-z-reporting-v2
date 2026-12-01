// The KPI Check-In's design kit part version (plan docs/superpowers/plans/2026-11-23-os-design-phase1.md, Task 9):
// kpi-check-in@2 (from @1). Each platform sits in a kit card; the rings keep their look and colours (decision (d); the
// artifact has no rings), and the start line, the staff notes and the released-month rule behave as in @1.
//
// It awaits the real @1 section (kpi-check-in.tsx) and walks the tree it returns, including both views a staff member's
// PrintAsClient carries (the live view, and the client view the PDF prints): only each platform card's frame becomes the
// kit's card. So the sheet reads, the rows, the start line, the notes, the logs and the fallback cards are @1's code, not
// a copy of it. Unpublished: pinned per client, never promoted into the shared template or frozen into a snapshot.
import { Fragment, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { CHANNELS, type DashChannel } from '@/lib/organic-social/metrics'
import type { ChartKind } from '@/lib/organic-social/chart-boxes'
import kit from '../design/kit.module.css'
import { ChartItem } from '../design/chart-box'
import type { OrganicSocialCtx } from '../ctx'
import { kpiCheckInV1 } from './kpi-check-in'
import { PrintAsClient } from './print-as-client'
import { kitOf } from './kit-swap'
import { redrawnSectionsWithBoxes } from './kit-boxes'
import type { ChartBoxes } from './chart-box'

type El = ReactElement<Record<string, unknown>>

/** @1's platform card frame (kpi-check-in.tsx, the card inside each platform's block). kpi-kit.test.tsx counts these
 *  against the kit cards, so a change to @1's card that this no longer matches fails there. */
const OLD_CARD = 'rounded-lg border border-white/[0.06] bg-bg-surface px-6 py-5'

/** One box per platform card (#539), Overview's kpi-<channel>. */
const KIND_OF = Object.fromEntries(CHANNELS.map((c) => [c, `kpi-${c.toLowerCase()}`])) as Record<DashChannel, ChartKind>
const KPI_KINDS: readonly ChartKind[] = CHANNELS.map((c) => KIND_OF[c])

/** One element of a returned KPI tree in kit form. Only host elements, fragments and PrintAsClient are walked into; any
 *  other component (the rings, a fallback card) is left exactly as it is. A platform's block (kpi-check-in.tsx:96, keyed
 *  by its channel) gets that platform's analysis box after its card, inside the block, so the box never leaves the
 *  card's PDF page (#539); with no box the block is exactly as before. */
function kitKpi(node: ReactNode, boxes: ChartBoxes): ReactNode {
  if (Array.isArray(node)) return node.map((n) => kitKpi(n, boxes))
  if (!isValidElement(node)) return node
  const el = node as El
  const p = el.props
  if (el.type === PrintAsClient) return cloneElement(el, { live: kitKpi(p.live as ReactNode, boxes), client: kitKpi(p.client as ReactNode, boxes) })
  if (typeof el.type === 'string' || el.type === Fragment) {
    const swapped = el.type === 'div' && p.className === OLD_CARD ? { className: kit.card } : undefined
    const kids = p.children as ReactNode
    const kind = el.type === 'div' && 'data-export-block' in p && el.key !== null ? KIND_OF[el.key as DashChannel] : undefined
    const box = kind ? boxes[kind] : undefined
    if (kids === undefined) return swapped ? cloneElement(el, swapped) : el
    if (!Array.isArray(kids)) return cloneElement(el, swapped, kitKpi(kids, boxes))
    const walked = kids.map((k) => kitKpi(k, boxes))
    if (!box) return cloneElement(el, swapped, ...walked)
    // The card and its box as one item (frames.module.css .item: 12px apart, and a box hidden in the PDF leaves no gap),
    // in the card's place: the block is space-y-6, which spaces every child but the last, so the card stays last in it.
    const at = kids.findIndex((k) => isValidElement(k) && (k as El).props.className === OLD_CARD)
    if (at === -1) return cloneElement(el, swapped, ...walked)
    walked[at] = <ChartItem key="analysis-item" card={walked[at]} box={box} block={false} />
    return cloneElement(el, swapped, ...walked)
  }
  return el
}

/** The section's answer in kit form: the block, or a staff member's two views, inside the kit's colours. A fallback
 *  card or nothing passes through as it is. */
function kitKpiBlock(node: ReactNode, boxes: ChartBoxes): ReactNode {
  if (isValidElement(node) && (node.type === 'section' || node.type === PrintAsClient)) return <div className={`${kit.root} ${kit.tight}`}>{kitKpi(node, boxes)}</div>
  return node
}

/** Each section's kit form, made once per section (kit-boxes.tsx), so a re-render never remounts the block. Anything
 *  else (null off Overview) passes through. The KPI section takes `{ ctx }`. */
const { kitFor } = redrawnSectionsWithBoxes(KPI_KINDS, (p: { ctx: OrganicSocialCtx }) => p.ctx, kitKpiBlock)

/** The KPI Check-In, each platform in a kit card. */
export const kpiCheckInV2 = kitOf(kpiCheckInV1, 2, kitFor)
