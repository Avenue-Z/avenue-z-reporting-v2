import type { ReactNode } from 'react'
import type { ResolvedPart } from '@/lib/report-sections/types'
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
  let headersSeen = 0
  return (
    <div className="space-y-8">
      {groups.map((g, i) => {
        const parts = g.parts.map((r) => (
          <div key={`${r.id}@${r.version}`}>{renderPart(r)}</div>
        ))
        // A per-client order can split a section into two groups: its box goes after the last one.
        const isLast = !groups.slice(i + 1).some((later) => later.section === g.section)
        const box = g.section !== null && isLast ? boxFor?.(g.section) : null
        if (g.section === null || !g.showHeader) {
          return <div key={i} className="space-y-6">{parts}{box}</div>
        }
        const meta = OVERVIEW_SECTIONS[g.section]
        const first = headersSeen++ === 0
        return (
          <section
            key={i}
            id={`aeo-section-${g.section}`}
            className={`scroll-mt-24 space-y-6 ${first ? '' : 'border-t border-white/10 pt-8'}`}
          >
            <header data-export-keep-with-next="">
              <p className="font-mono text-xs uppercase tracking-widest text-text-muted">
                {`${g.section} · ${meta.label}`}
              </p>
              <h2 className="mt-1 text-lg font-bold text-white">{meta.headline}</h2>
              <p className="mt-0.5 text-sm text-text-muted">{meta.description}</p>
            </header>
            {parts}
            {box}
          </section>
        )
      })}
    </div>
  )
}
