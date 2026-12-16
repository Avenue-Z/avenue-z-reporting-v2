import { getClientBySlug } from '@/lib/db/queries'
import { bqEnabled, logBqFallback } from './backend'
import { BqUnavailable } from './errors'
import type { AdsNotice, AdsWindow } from './googleads-window'
import { LI_TABLES, linkedinHistoryFrom } from './linkedin'
import { clipTo, isLate, oldestThrough, resolveIso } from './window'

/**
 * The part of `dateRange` the LinkedIn marts can answer exactly (C10), as metaWindow does for Meta. Since C10 a
 * LinkedIn miss on BigQuery is never served live, so a range ending today (This Week, Month, Quarter, Year) ends
 * on the older of the two marts' newest days for the account, a range starting before the account floor starts
 * on it, and the notice says so. An account whose history nobody verified is unavailable rather than served as
 * zeros. Switched off, or for a client that does not run LinkedIn (the Overview asks for every client), the range
 * is untouched and nothing is logged.
 */
export async function linkedinWindow(slug: string, dateRange: string): Promise<AdsWindow> {
  if (!bqEnabled('linkedin', slug)) return { dateRange, notice: null }
  let range: { startDate: string; endDate: string }, floor: string, newest: { through: string; table: string }, account: string
  try {
    range = resolveIso(dateRange)
    // A lookup failure is unavailable like any other: never an unclipped range.
    const accountId = (await getClientBySlug(slug))?.linkedinConfig?.linkedinAdAccountId
    if (!accountId) return { dateRange, notice: null }
    account = accountId
    const from = linkedinHistoryFrom(account)
    if (!from) throw new BqUnavailable('unsupported', `LinkedIn account ${account} has no verified mart history`)
    floor = from
    newest = await oldestThrough(LI_TABLES, account)
  } catch (err) {
    logBqFallback('linkedin', slug, err, 'none')
    return { dateRange: null, notice: { kind: 'unavailable' } }
  }
  if (isLate(newest.through)) {
    logBqFallback('linkedin', slug, new BqUnavailable('stale', `${newest.table} holds account ${account} through ${newest.through}`), 'none')
  }
  // C12, as #739 does for Meta: a Last N Days preset cut at its end keeps its N days, so its start moves back with
  // its end. Before the 08:00 UTC build the marts end the day before yesterday, and so do the reach snapshot's
  // rolling rows (pulled the day before), so the window is a stored row rather than a custom range with no reach.
  // A selection holding no day the marts have is never shifted (Thomas, #741): it stays empty, with its notice,
  // rather than showing N days the viewer did not pick.
  const n = /^last_(\d+)_days$/.exec(dateRange)
  const keepLength = n && range.endDate > newest.through && range.startDate <= newest.through
  const start = keepLength ? daysBefore(newest.through, Number(n[1]) - 1) : range.startDate
  return clipTo(dateRange, start, range.endDate, floor, newest.through)
}

/**
 * Whether a preset was cut only at its end (C12). Such a window is a preset the snapshot will hold once it catches
 * up, so a missing reach row is a wait (`delayed`), never `preset-only`. A custom range, one cut by the floor, and
 * an empty window are not: no snapshot will ever hold them. Meta has the same rule (#739); once both are in, the
 * two can share one helper in lib/bq/window.ts.
 */
export function presetCut(dateRange: string, notice: AdsNotice | null): boolean {
  return !/[,:]/.test(dateRange) && notice?.kind === 'clipped' && notice.through != null && notice.from == null && !notice.empty
}

// lib/bq/window.ts keeps its own private copy; #739 exports it. Local here so #739 and this branch merge either way.
function daysBefore(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}
