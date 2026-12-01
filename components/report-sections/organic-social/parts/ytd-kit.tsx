// The YTD Review's design kit part version (plan docs/superpowers/plans/2026-11-23-os-design-phase1.md, Task 6):
// ytd-review@5 (from @2, the team's sheet). Each graph sits in a kit card; a line (two or more months) is the shared
// LineChart, shaded and frameless; a one-month year is the kit's count columns in place of the bar chart.
//
// @2 (ytd-review-sheet.tsx) and @1 (ytd-review.tsx), which @2 falls back to when a year has no sheet, build their cards
// with plain functions, so the tree they return holds the ChartCard, LineChart and BarChart elements themselves. So @5
// awaits the real @2 section and redraws only those three in that tree (kitYtd). The client read, the sheet read, the
// Dash months, the notes, the gap lines, the logs and the fallback cards are the old code, not a copy of it. Unpublished:
// pinned per client, never promoted into the shared template or frozen into a snapshot.
//
// ytd-review@6 is @4 (ytd-review-locked.tsx, the locked-months YTD that Renaissance pins) on the same kit walk: @4 builds
// its block with @2's ytdReviewBlock, so its tree holds the same ChartCard, LineChart, BarChart and notes panel.
import { ytdReviewV4 } from './ytd-review-locked'
import { Fragment, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { ChartCard } from '@/components/charts/chart-card'
import { LineChart } from '@/components/charts/line-chart'
import { BarChart } from '@/components/charts/bar-chart'
import type { OrganicSocialCtx } from '../ctx'
import type { ChartKind } from '@/lib/organic-social/chart-boxes'
import { CountColumns } from '../design/charts'
import { SlCard } from '../design/frames'
import { ChartBoxCell } from '../design/chart-box'
import kit from '../design/kit.module.css'
import cb from '../design/chart-box.module.css'
import { YtdNotesPanel } from '../ytd-notes-panel'
import { YtdReviewSection } from './ytd-review'
import { ytdReviewV2 } from './ytd-review-sheet'
import { kitOf } from './kit-swap'
import { redrawnSectionsWithBoxes } from './kit-boxes'
import type { ChartBoxes } from './chart-box'

type El = ReactElement<Record<string, unknown>>

/** The two YTD boxes (#539), by the card title both versions draw (ytd-review-sheet.tsx:73-74, ytd-review.tsx:53-54). */
const KINDS = ['ytd-followers', 'ytd-views'] as const satisfies readonly ChartKind[]
const KIND_OF_TITLE: Record<string, (typeof KINDS)[number]> = { 'Follower Growth, Year to Date': 'ytd-followers', 'Views, Year to Date': 'ytd-views' }
/** The row both versions draw the two cards in, and @2's column around each card (ytd-review-sheet.tsx:72,89; ytd-review.tsx:52). */
const ROW = 'grid gap-5 lg:grid-cols-2'
const COLUMN = 'space-y-2'

const titleOf = (node: ReactNode): string | null => {
  if (!isValidElement(node) || node.type !== ChartCard) return null
  return String((node as El).props.title)
}
const boxOfTitle = (title: string | null, boxes: ChartBoxes) => (title !== null && KIND_OF_TITLE[title] ? boxes[KIND_OF_TITLE[title]] : undefined)
const withClass = (el: El, extra: string) => ({ className: el.props.className ? `${String(el.props.className)} ${extra}` : extra })

/** One element of a returned YTD tree in kit form. Only host elements and fragments are walked into; the notes panel
 *  gets the kit look for its controls (round 3), and any other component (a fallback card) is left exactly as it is.
 *  With boxes (#539), each card's SlCard gets its box, and the row, @2's columns and each card's export block get the
 *  classes that line the two cards up (design/chart-box.module.css); with none, the tree is exactly as before. */
function kitYtd(node: ReactNode, boxes: ChartBoxes): ReactNode {
  if (Array.isArray(node)) return node.map((n) => kitYtd(n, boxes))
  if (!isValidElement(node)) return node
  const el = node as El
  const p = el.props
  const key = el.key ?? undefined
  const anyBox = KINDS.some((k) => boxes[k])
  if (el.type === ChartCard) {
    const box = boxOfTitle(String(p.title), boxes)
    return <SlCard key={key} title={String(p.title)} {...(box ? { box: <ChartBoxCell box={box} /> } : {})}>{kitYtd(p.children as ReactNode, boxes)}</SlCard>
  }
  if (el.type === LineChart) return cloneElement(el, { shaded: true, frameless: true })
  if (el.type === BarChart) {
    const { data, xKey, yKeys } = p as { data: Record<string, unknown>[]; xKey: string; yKeys: { key: string; label?: string }[] }
    // The YTD bars are always one series; anything else is left as the old chart rather than guessed at.
    if (yKeys.length !== 1) return el
    const y = yKeys[0]
    return <CountColumns key={key} aria={`${y.label ?? y.key} by month`}
      points={data.map((d) => ({ label: String(d[xKey]), value: d[y.key] == null ? null : Number(d[y.key]) }))} />
  }
  if (el.type === YtdReviewSection) return <KitYtdV1Section key={key} ctx={(p as { ctx: OrganicSocialCtx }).ctx} boxes={boxes} />
  // The notes panel's controls take the kit's pill, buttons and fields (round 3); what it shows and does is the same.
  if (el.type === YtdNotesPanel) return cloneElement(el, { look: 'kit' })
  if (typeof el.type === 'string' || el.type === Fragment) {
    const kids = p.children as ReactNode
    // The alignment classes, only when a box exists (spec 2026-11-30 section 4.4).
    let extra: { className: string } | undefined
    if (anyBox && el.type === 'div') {
      if (p.className === ROW) extra = withClass(el, cb.ytdRow)
      else if (p.className === COLUMN) extra = withClass(el, cb.ytdCol)
      else if ('data-export-block' in p) {
        const title = titleOf(kids)
        if (title !== null) extra = withClass(el, boxOfTitle(title, boxes) ? cb.ytdBlock : cb.ytdBlockAlone)
      }
    }
    if (kids === undefined) return extra ? cloneElement(el, extra) : el
    return Array.isArray(kids) ? cloneElement(el, extra, ...kids.map((k) => kitYtd(k, boxes))) : cloneElement(el, extra, kitYtd(kids, boxes))
  }
  return el
}

/** A YTD section's answer in kit form: the block inside the kit's colours. A fallback card, the empty card or nothing
 *  passes through as it is; @2's fallback to @1 becomes @1's kit form. */
function kitYtdBlock(node: ReactNode, boxes: ChartBoxes): ReactNode {
  if (isValidElement(node) && node.type === 'section') return <div className={`${kit.root} ${kit.tight}`}>{kitYtd(node, boxes)}</div>
  return kitYtd(node, boxes)
}

/** @1's section (the no-sheet fallback) in kit form. It is reached from inside the walk, not through the section swap, so
 *  the walk hands it the two boxes the outer section already read (one read, and one log line per box on a failure). */
async function KitYtdV1Section({ ctx, boxes }: { ctx: OrganicSocialCtx; boxes: ChartBoxes }) {
  return kitYtdBlock(await YtdReviewSection({ ctx }), boxes)
}

/** Each section's kit form, made once per section (kit-boxes.tsx), so a re-render never remounts the block. The YTD
 *  sections take `{ ctx }`. */
const { kitFor } = redrawnSectionsWithBoxes(KINDS, (p: { ctx: OrganicSocialCtx }) => p.ctx, kitYtdBlock)

/** The YTD Review from the team's sheet (with @1 as its no-sheet fallback), on the design kit. */
export const ytdReviewV5 = kitOf(ytdReviewV2, 5, kitFor)

/** The locked-months YTD Review (@4) on the design kit. */
export const ytdReviewV6 = kitOf(ytdReviewV4, 6, kitFor)
