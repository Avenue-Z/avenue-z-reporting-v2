import type { ReactNode } from 'react'
import type { ResolvedPart } from '@/lib/report-sections/types'
import { trendWindow } from '@/lib/aeo/trend-window'
import { AeoSectionHead } from '../design/frames'
import f from '../design/frames.module.css'
import { OVERVIEW_SECTIONS, type OverviewSectionId, type PartGroup } from './sections'

export function OverviewBody({
  groups,
  renderPart,
  boxFor,
}: {
  groups: PartGroup[]
  renderPart: (r: ResolvedPart) => ReactNode
  /** The commentary box of a section, drawn after its last part. Absent: no boxes. */
  boxFor?: (id: OverviewSectionId) => ReactNode
}) {
  return (
    // 40px between sections. min-w-0: a table wider than its column scrolls in its card instead of widening the page.
    <div className="min-w-0 space-y-10">
      {groups.map((g, i) => {
        // A per-client order can split a section into two groups: its box goes after the last one.
        const isLast = !groups.slice(i + 1).some((later) => later.section === g.section)
        const box = g.section !== null && isLast ? boxFor?.(g.section) : null
        const parts = g.parts.map((r, n) => (
          <div key={`${r.id}@${r.version}`} {...(box && n === g.parts.length - 1 ? { className: f.overBox } : {})}>{renderPart(r)}</div>
        ))
        if (g.section === null || !g.showHeader) {
          return <div key={i} className="space-y-6">{parts}{box}</div>
        }
        const meta = OVERVIEW_SECTIONS[g.section]
        // Early in a year section 02's chart may show last year (issue 882); its card names the year.
        const headline = g.section === '02' && trendWindow().lastYearCandidate !== null ? 'How has AI visibility grown?' : meta.headline
        return (
          <section
            key={i}
            id={`aeo-section-${g.section}`}
            className="scroll-mt-24 space-y-6"
          >
            <AeoSectionHead kicker={`${g.section} · ${meta.label}`} title={headline} description={meta.description} />
            {parts}
            {box}
          </section>
        )
      })}
    </div>
  )
}
