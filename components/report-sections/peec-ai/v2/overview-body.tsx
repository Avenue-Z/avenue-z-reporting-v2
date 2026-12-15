import type { ReactNode } from 'react'
import type { ResolvedPart } from '@/lib/report-sections/types'
import { AeoSectionHead } from '../design/frames'
import { OVERVIEW_SECTIONS, type PartGroup } from './sections'

export function OverviewBody({
  groups,
  renderPart,
}: {
  groups: PartGroup[]
  renderPart: (r: ResolvedPart) => ReactNode
}) {
  return (
    // 40px between sections. min-w-0: a table wider than its column scrolls in its card instead of widening the page.
    <div className="min-w-0 space-y-10">
      {groups.map((g, i) => {
        const parts = g.parts.map((r) => (
          <div key={`${r.id}@${r.version}`}>{renderPart(r)}</div>
        ))
        if (g.section === null || !g.showHeader) {
          return <div key={i} className="space-y-6">{parts}</div>
        }
        const meta = OVERVIEW_SECTIONS[g.section]
        return (
          <section
            key={i}
            id={`aeo-section-${g.section}`}
            className="scroll-mt-24 space-y-6"
          >
            <AeoSectionHead kicker={`${g.section} · ${meta.label}`} title={meta.headline} description={meta.description} />
            {parts}
          </section>
        )
      })}
    </div>
  )
}
