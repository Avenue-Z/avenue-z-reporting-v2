import { resolveDateRange } from '@/lib/date-range'
import { BqUnavailable } from './errors'
import { freshThrough } from './freshness'
import { ISO_DATE } from './googleads'
import type { AdsNotice, AdsWindow } from './googleads-window'

/** The page range as YYYY-MM-DD ends. A malformed `custom:` range from the URL is a refusal, never a crash. */
export function resolveIso(dateRange: string): { startDate: string; endDate: string } {
  let startDate = '', endDate = ''
  try {
    ;({ startDate, endDate } = resolveDateRange(dateRange))
  } catch {
    // falls through to the refusal below
  }
  if (!ISO_DATE.test(startDate) || !ISO_DATE.test(endDate)) {
    throw new BqUnavailable('unsupported', `range ${JSON.stringify(dateRange)} is not YYYY-MM-DD`)
  }
  return { startDate, endDate }
}

/**
 * The oldest of `tables`' newest days for this account, and the table that sets it: the page shows every
 * table it reads through the same day. Throws `stale` when a table holds nothing readable for the account.
 */
export async function oldestThrough(tables: readonly string[], account: string): Promise<{ through: string; table: string }> {
  const days = await Promise.all(tables.map((t) => freshThrough(t, account)))
  let at = -1
  days.forEach((d, i) => {
    if (d == null) throw new BqUnavailable('stale', `${tables[i]} has no readable newest day for account ${account}`)
    if (at < 0 || d < days[at]!) at = i
  })
  return { through: days[at]!, table: tables[at] }
}

/** The YYYY-MM-DD day `n` days before `iso`, counted in UTC days. */
export function daysBefore(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}

/**
 * Whether the marts are behind schedule. Same clock as the presets: `last_1_days` ends yesterday. The nightly
 * lands at 08:00 UTC, so until 10:00 UTC a mart through the day before yesterday is normal; after it, or
 * anything older, is a missed run. A range ending today is never late on its own: the marts never hold today.
 */
export function isLate(through: string): boolean {
  const yesterday = resolveDateRange('last_1_days').endDate
  return through < daysBefore(yesterday, 1) || (through < yesterday && new Date().getUTCHours() >= 10)
}

/**
 * `dateRange` cut to [floor, through]. Untouched, it keeps its own string; clipped, it becomes a `custom:`
 * string, so the page's prior period is derived from what is shown.
 */
export function clipTo(dateRange: string, startDate: string, endDate: string, floor: string, through: string): AdsWindow {
  const start = startDate < floor ? floor : startDate
  const end = endDate > through ? through : endDate
  if (start === startDate && end === endDate) return { dateRange, notice: null }
  const notice: AdsNotice = {
    kind: 'clipped',
    from: start === startDate ? null : start,
    through: end === endDate ? null : end,
    empty: start > end,
    late: end !== endDate && isLate(through),
  }
  return { dateRange: notice.empty ? null : `custom:${start},${end}`, notice }
}
