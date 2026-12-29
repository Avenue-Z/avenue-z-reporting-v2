// The three tiles on top of the tab (spec 2026-12-28-aeo-tab-concept-rebuild.md, K0 to K8), over the client's own channels. The change is the
// outline tiles' rule (outlineDelta, lib/organic-social/outline-delta.ts: percent change against the size of the previous value, none when it
// is 0), against the previous window of the same length, and is shown in Month only (previousDays); YTD and All time have none.
import { KpiTile } from '../design/charts'
import { outlineDelta } from '@/lib/organic-social/outline-delta'
import type { AeoTotals } from '@/lib/organic-social/aeo-informed'
import type { TotalMetric } from '@/lib/dash-social/types'
import { deltaLabel, TILE } from './copy'

const change = (cur: number, prev: number | undefined) => outlineDelta({ value: cur, context: prev ?? null } as unknown as TotalMetric)
const ORDER = ['urlsCited', 'citations', 'retrievals'] as const

export function AeoTiles({ totals, previousDays }: { totals: AeoTotals; previousDays: number | null }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {ORDER.map((k) => (
        <KpiTile
          key={k}
          title={TILE[k].title}
          tooltip={TILE[k].tooltip}
          value={totals[k].toLocaleString('en-US')}
          {...(previousDays !== null ? { delta: change(totals[k], totals.prior?.[k]), wholeDelta: true, comparisonExpected: true, deltaLabel: deltaLabel(previousDays) } : {})}
        />
      ))}
    </div>
  )
}
