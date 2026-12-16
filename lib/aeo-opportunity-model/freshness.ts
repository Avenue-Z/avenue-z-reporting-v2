import { defaultScope } from './setup'

/** How old a Peec window or an Ahrefs check can be before the page says so. The default Peec window is 30 days. */
export const STALE_DAYS = 30
const DAY_MS = 86_400_000

export type StaleSource =
  | { source: 'peec'; endDate: string }
  | { source: 'profound'; month: string; newest: string }
  | { source: 'ahrefs'; checkedAt: string }

/** The three dates the rules read. A live evidence and a saved version's source (presentation.ts) both carry them. */
export type Dates = { peec: { endDate: string }; profound: { month: string }; ahrefs: { retrievedAt: string | null } }

/**
 * The brief asks the page to flag stale data rather than present it as current. These are warnings, never refusals:
 * a Peec window that ended more than 30 days before today (UTC), a Profound month older than the newest full month (the
 * month `defaultScope` picks), and an Ahrefs check more than 30 days old. A date that doesn't parse is left out, not guessed.
 */
export function staleSources(evidence: Dates, now: Date): StaleSource[] {
  const stale: StaleSource[] = []
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const end = Date.parse(`${evidence.peec.endDate}T00:00:00Z`)
  if (Number.isFinite(end) && today - end > STALE_DAYS * DAY_MS) stale.push({ source: 'peec', endDate: evidence.peec.endDate })
  const newest = defaultScope([], now).profoundMonth
  if (/^\d{4}-\d{2}$/.test(evidence.profound.month) && evidence.profound.month < newest) {
    stale.push({ source: 'profound', month: evidence.profound.month, newest })
  }
  const checked = evidence.ahrefs.retrievedAt === null ? NaN : Date.parse(evidence.ahrefs.retrievedAt)
  if (Number.isFinite(checked) && now.getTime() - checked > STALE_DAYS * DAY_MS) {
    stale.push({ source: 'ahrefs', checkedAt: evidence.ahrefs.retrievedAt as string })
  }
  return stale
}
