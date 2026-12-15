// Time to first search / AI-referred visit (D-1, D-9).
// Universe and channel rules live in lib/ga4/first-visit.ts; the fetch starts in
// requests.ts, chained off the calendar. Cards are -- unless every input is usable.
import { timingUniverse, summariseTiming, timingStatus, EMPTY_TIMING, TIMING_EMPTY_COPY } from '@/lib/ga4/first-visit'
import { SectionCard, TimeToFirstCards } from './cards'
import { DISCOVERY } from './heads'
import { valueOf, type ContentImpactRequests } from './requests'

export async function DiscoverySection({ requests }: { requests: ContentImpactRequests }) {
  const [calendarResult, calendarPagesResult, firstVisitsResult, clientRowResult] = await Promise.all([
    requests.calendar, requests.calendarPages, requests.firstVisits, requests.clientRow,
  ])
  const timingPages = timingUniverse(valueOf(calendarPagesResult) ?? [])
  const firstVisits = valueOf(firstVisitsResult)
  const timingState = timingStatus({
    // A failed client lookup isn't "not connected": let the fetch result decide.
    ga4Connected: clientRowResult.status === 'fulfilled' ? !!clientRowResult.value?.ga4PropertyId : true,
    calendarFailed: calendarResult.status === 'rejected',
    universeSize: timingPages.length,
    result: firstVisits,
  })
  const timing = timingState === 'ok' && firstVisits ? summariseTiming(timingPages, firstVisits.byAnchor) : EMPTY_TIMING

  return (
    <SectionCard {...DISCOVERY}>
      <TimeToFirstCards {...timing} />
      {timingState !== 'ok' && (
        <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-white/[0.08]">
          <p className="text-xs text-text-muted">{TIMING_EMPTY_COPY[timingState]}</p>
        </div>
      )}
    </SectionCard>
  )
}
