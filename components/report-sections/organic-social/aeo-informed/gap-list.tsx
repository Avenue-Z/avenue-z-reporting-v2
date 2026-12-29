'use client'
// The sources that name competitors and not the client (spec 2026-12-28-aeo-tab-concept-rebuild.md, G1 to G11): three rows, more on request,
// by platform. Each row's recommended action is drawn on the server (gap-actions.tsx) and handed in by link. In the PDF: the first 20 over
// all platforms, controls hidden.
import { useState, type ReactNode } from 'react'
import { HoverHint } from '@/components/charts/hover-hint'
import type { Lists } from '@/lib/organic-social/aeo-informed/lists'
import { platformLabel } from '@/lib/organic-social/aeo-informed/post-link'
import { filterOf, gapView, type GapFilter } from '@/lib/organic-social/aeo-tab/gap-view'
import { NoData } from '../no-data'
import { EMPTY_GAPS, GAPS_FILTER, GAPS_RANKED, GAPS_TITLE, GAPS_TOGGLE, gapsLine, gapsTooltip, VIEW } from './copy'
import { ownerLine, PostNumbers, PostTitle, ViewLink } from './aeo-post-card'
import kit from '../design/kit.module.css'
import f from '../design/frames.module.css'
import a from './aeo.module.css'

export function GapList({ lists, brand, minCompetitors, actions, hasAction, exporting }: {
  lists: Pick<Lists, 'gaps' | 'gapsTotal' | 'gapsByPlatform'>; brand: string; minCompetitors: number
  actions: Record<string, ReactNode>; hasAction: boolean; exporting: boolean
}) {
  const [filter, setFilter] = useState<GapFilter>('all')
  const [open, setOpen] = useState(false)
  const { rows, label, canToggle } = gapView(lists, exporting ? 'all' : filter, exporting || open)
  const withActions = Object.keys(actions).length > 0
  return (
    <div className={kit.card}>
      <div data-export-keep-with-next="">
        <div className={a.gapHead}>
          <div>
            <h3 className={f.titleTip}>{GAPS_TITLE}<HoverHint text={gapsTooltip(minCompetitors, brand)} /></h3>
            <p className={a.line}>{gapsLine(brand, hasAction)}</p>
          </div>
          {lists.gapsTotal > 0 && (
            <label className={a.filter} data-export-hide="">
              {GAPS_FILTER.label}
              <select className={a.select} value={filter} onChange={(e) => { setFilter(e.target.value as GapFilter); setOpen(false) }}>
                <option value="all">{GAPS_FILTER.all}</option>
                {lists.gapsByPlatform.map((g) => <option key={filterOf(g.platform)} value={filterOf(g.platform)}>{platformLabel(g.platform)}</option>)}
              </select>
            </label>
          )}
        </div>
        {lists.gapsTotal > 0 && <div className={a.gapMeta}><span aria-live="polite">{label}</span><span>{GAPS_RANKED}</span></div>}
      </div>
      {lists.gapsTotal === 0 ? <NoData message={EMPTY_GAPS} /> : (
        <ol className={withActions ? `${a.rows} ${a.withActions}` : a.rows}>
          {rows.map((r) => (
            <li key={r.url} className={a.row} data-export-row="">
              <span className={a.rank}>{`${r.rank}.`}</span>
              <div className="min-w-0"><PostTitle post={r} /><div className={a.owner}>{ownerLine(r)}</div><ViewLink url={r.url} text={VIEW.source} /></div>
              {actions[r.url] && <div className={a.action}>{actions[r.url]}</div>}
              <div className={a.nums}><PostNumbers post={r} /></div>
            </li>
          ))}
        </ol>
      )}
      {canToggle && (
        <button type="button" className={`${kit.btn} mt-3`} aria-expanded={open} data-export-hide="" onClick={() => setOpen(!open)}>
          {open ? GAPS_TOGGLE.fewer : GAPS_TOGGLE.more}
        </button>
      )}
    </div>
  )
}
