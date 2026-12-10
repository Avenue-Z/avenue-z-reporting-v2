import { longDate, monthName, type Evidence } from '@/lib/aeo-opportunity-model/evidence'
import { staleSources, type StaleSource } from '@/lib/aeo-opportunity-model/freshness'
import { ahrefsStale, peecStale, profoundStale } from './messages'

const line = (stale: StaleSource) =>
  stale.source === 'peec' ? peecStale(longDate(stale.endDate))
    : stale.source === 'profound' ? profoundStale(monthName(stale.month), monthName(stale.newest))
      : ahrefsStale(longDate(stale.checkedAt))

/** One warning per old source (lib/aeo-opportunity-model/freshness.ts). Static text, so not a live region. */
export function StaleNotes({ evidence, now }: { evidence: Evidence; now: number }) {
  const stale = staleSources(evidence, new Date(now))
  if (!stale.length) return null
  return (
    <div className="space-y-1">
      {stale.map((item) => <p key={item.source} className="text-sm text-[#FFFC60]">{line(item)}</p>)}
    </div>
  )
}
