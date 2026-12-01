// The analysis box under a design kit chart (#539, spec docs/superpowers/specs/2026-11-30-os-phase3-analysis-boxes.md,
// section 4.4), in the layout Social Listening got in #518: the card, then its box under it, outside it, 12px apart
// (frames.module.css .item and .box, reused; frames.tsx is not edited). Server-safe.
import type { ReactNode } from 'react'
import type { ChartBox } from '../parts/chart-box'
import f from './frames.module.css'
import kit from './kit.module.css'

/** A box's cell. Hidden in the PDF when a client would see nothing in it this month: the server cannot tell a PDF render
 *  from a page render, and a staff export would otherwise keep an empty cell, and its gap, under the chart. It carries the
 *  kit root: the box (Social Listening's SlAnalysis) takes its colours from the kit's variables, and nothing above an
 *  Organic Social chart sets them, so the app's own --muted (#1a1a1a) won and its text drew near-black on black. And
 *  `tight` (line height normal), which the KPI and YTD wrappers already give their boxes but the trend graphs' do not
 *  (trends-kit.tsx withBox), so every box's header row matches the Social Listening editor (issue #563). */
export function ChartBoxCell({ box }: { box: ChartBox }) {
  return <div className={`${f.box} ${kit.root} ${kit.tight}`} {...(box.clientHas ? {} : { 'data-export-hide': '' })}>{box.node}</div>
}

/** A card and its box. `block` makes the two one unbreakable PDF block (a trend graph that prints no annotation list,
 *  decision D2); without it they page separately. */
export function ChartItem({ card, box, block }: { card: ReactNode; box: ChartBox; block: boolean }) {
  return (
    <div className={f.item} {...(block ? { 'data-export-block': '' } : {})}>
      {card}
      <ChartBoxCell box={box} />
    </div>
  )
}
