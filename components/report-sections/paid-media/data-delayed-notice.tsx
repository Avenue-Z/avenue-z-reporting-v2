import { format } from 'date-fns'
import type { AdsNotice } from '@/lib/bq/googleads-window'

// Local midnight, as formatResolvedRange does, so the label can't drift a day west of UTC.
const day = (iso: string) => format(new Date(`${iso}T00:00:00`), 'MMM d, yyyy')

/**
 * What the reader is told when an ad source shows less than the range asked for (C3; Meta in C2), or no reach (C4).
 * `channel` names it on the Overview; `source` is the data the failure and history sentences name.
 */
export function adsNoticeText(notice: AdsNotice, channel?: string, source = 'Paid Search'): string {
  if (notice.kind === 'unavailable') return `Data delayed — ${source} data can't be loaded right now. Try again shortly.`
  if (notice.kind === 'reach') {
    return notice.reason === 'delayed'
      ? `Data delayed — ${source} reach and frequency are waiting on today's snapshot, so they show — for now.`
      : `Data delayed — ${source} reach and frequency can't be loaded right now. Try again shortly.`
  }
  const parts: string[] = []
  const noData = notice.empty ? ', so this range has no data yet' : ''
  // "Delayed" only when the marts are behind schedule: a range reaching today always ends on yesterday, and a
  // notice that is always on is not read on the day something is really late (#461 finding 3).
  if (notice.through && notice.late) parts.push(`${channel ? `${channel} data delayed` : 'Data delayed'} — showing through ${day(notice.through)}${noData}.`)
  else if (notice.through) parts.push(`${channel ? `${channel}: s` : 'S'}howing data through ${day(notice.through)}, the latest day available${noData}.`)
  if (notice.from) parts.push(`${source} history starts ${day(notice.from)}, so this range ${notice.empty ? 'has no data' : 'is shown from then'}.`)
  return parts.join(' ')
}

// Kept in the PDF: a reader of the export needs to know the numbers stop short of the range on its cover.
export function DataDelayedNotice({ notice, channel, source }: { notice: AdsNotice | null; channel?: string; source?: string }) {
  if (!notice) return null
  const warn = notice.kind !== 'clipped' || notice.late
  const tone = warn ? 'border-brand-yellow/30 text-brand-yellow' : 'border-white/10 text-text-muted'
  return (
    <p role="note" data-export-block="" className={`rounded-lg border ${tone} bg-bg-surface px-4 py-3 text-sm`}>
      {adsNoticeText(notice, channel, source)}
    </p>
  )
}
