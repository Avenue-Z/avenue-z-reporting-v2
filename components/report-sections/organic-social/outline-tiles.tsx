import type { ReactNode } from 'react'
import { KpiCard } from '@/components/charts/kpi-card'
import { tileValue } from '@/lib/organic-social/format'
import { expectsComparison } from '@/lib/organic-social/metrics'
import { metricDefinition } from '@/lib/organic-social/metric-definitions'
import type { OutlineHeadline, OutlineKpi } from '@/lib/organic-social/outline-headlines'
import { NoData } from './no-data'
import { gridColsBase, gridColsMd } from './platform-headlines'

/** A blank value that keeps the card's height (the value line would collapse if empty). */
const BLANK = '\u00A0'

/** Tiles in a grid with no heading, for the metrics directly under the engagement graph. The
 *  cards are drawn as the shared tiles draw them, except that a change shows as a whole number
 *  (Jasmine, 2026-09-29). A flagged row (a metric Dash does not offer) is a blank card with its
 *  flag and no change arrow. Every tile carries its appendix definition as a hover badge (metric-definitions.ts);
 *  a row with no text gets no badge. */
export function OutlineTiles({ kpis, channel }: { kpis: OutlineKpi[]; channel: string }) {
  const n = kpis.length
  return (
    <div className={`grid ${gridColsBase(n)} gap-3 ${gridColsMd(n)}`}>
      {kpis.map((k) => k.value === null ? (
        <KpiCard key={k.key} title={k.label} value={BLANK} subValue={k.unavailable} tooltip={metricDefinition(channel, k.key)} />
      ) : (
        <KpiCard
          key={k.key}
          title={k.label}
          tooltip={metricDefinition(channel, k.key)}
          value={tileValue(k.format, k.value, channel)}
          delta={k.delta}
          invertDelta={k.lowerIsBetter}
          wholeDelta
          comparisonExpected={expectsComparison(k.key)}
          subValue={k.footnote}
        />
      ))}
    </div>
  )
}

/** The outline's Data block: the same markup as the shared PlatformHeadlines for one platform when
 *  no tile has a prior (a test holds the two together; with a prior, the change here is a whole number) under the outline's heading "Data", not the platform name, drawn
 *  with OutlineTiles so a flagged row can show blank. The shared component is not changed. One more difference: the
 *  outline tiles carry no footnote (2026-10-02), and since that walkthrough no shared tile carries one either. */
export function OutlineHeadlines({ headline }: { headline: OutlineHeadline }) {
  return (
    <div className="space-y-6">
      <section data-export-block="" className="space-y-3">
        <h3 className="text-sm font-extrabold uppercase tracking-widest text-text-muted">Data</h3>
        {headline.noData ? <NoData /> : <OutlineTiles kpis={headline.kpis} channel={headline.channel} />}
      </section>
    </div>
  )
}

/** A breakdown row under its own heading, in the Data block's heading style (OUTLINE_BREAKDOWN_HEADING: only YouTube's
 *  Posts row today, spec 2026-12-14-youtube-tab-design.md 4.3). The heading and its row are one export block. */
export function HeadedTiles({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <div className="space-y-6">
      <section data-export-block="" className="space-y-3">
        <h3 className="text-sm font-extrabold uppercase tracking-widest text-text-muted">{heading}</h3>
        {children}
      </section>
    </div>
  )
}
