// lib/organic-social/aeo-informed/quiet-days.ts
// A day with no chat count is either a day Peec has nothing for (quiet) or a day whose count was lost. The view's pulls are filtered to the
// client's tag, so they cannot tell; one untagged call for that day can (spec 2026-12-28-aeo-tab-concept-rebuild.md, 4.5). This only
// reports what it saw: the gate decides (gate.ts, view.chat-days), and anything but a clear "no rows" is refused there as before.
import type { PeecBrandDayRow } from './types'
import type { PeecReader } from './peec-read'
import { parseUrlRows } from './shape'
import { eachDay, type Window } from './windows'

/** More missing days than this is a broken pull, not quiet days, so none is checked. */
export const MAX_DAY_CHECKS = 10

/** What Peec has for a day: 0 rows, at least one (1, the call's limit), or null when the call failed. */
export type DayCheck = { day: string; rows: number | null }

/** The days inside any window with no chat count, once each and in order, from the first day that has one. */
export function missingDays(windows: Window[], dayRows: PeecBrandDayRow[]): string[] {
  const present = new Set(dayRows.map((d) => d.date))
  const first = [...present].sort()[0]
  if (first === undefined) return []
  return [...new Set(windows.flatMap(eachDay))].filter((d) => d >= first && !present.has(d)).sort()
}

export async function checkDays(days: string[], reader: PeecReader): Promise<DayCheck[]> {
  if (days.length > MAX_DAY_CHECKS) return []
  const path = '/reports/urls'
  const out: DayCheck[] = []
  for (const day of days) {
    try {
      out.push({ day, rows: parseUrlRows(await reader.post(path, { start_date: day, end_date: day, limit: 1 }, 'day-check'), path).length })
    } catch {
      out.push({ day, rows: null })
    }
  }
  return out
}
