import { longDate, monthName } from '@/lib/aeo-opportunity-model/evidence'
import { staleSources, type Dates, type StaleSource } from '@/lib/aeo-opportunity-model/freshness'
import { ahrefsStale, peecStale, profoundStale } from './messages'

const line = (stale: StaleSource) =>
  stale.source === 'peec' ? peecStale(longDate(stale.endDate))
    : stale.source === 'profound' ? profoundStale(monthName(stale.month), monthName(stale.newest))
      : ahrefsStale(longDate(stale.checkedAt))

/**
 * One warning per old source (lib/aeo-opportunity-model/freshness.ts). Static text, so not a live region. `evidence` is
 * only the three dates the rules read, so the saved view can pass a version's stored source. A `now` that is not a real
 * time (an unparseable stored loadedAt) shows nothing: defaultScope throws on an invalid Date (setup.ts).
 */
export function StaleNotes({ evidence, now }: { evidence: Dates; now: number }) {
  if (!Number.isFinite(now)) return null
  const stale = staleSources(evidence, new Date(now))
  if (!stale.length) return null
  return (
    <div className="space-y-1">
      {stale.map((item) => <p key={item.source} className="text-sm text-[#FFFC60]">{line(item)}</p>)}
    </div>
  )
}
