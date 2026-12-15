// The AEO start month rule (spec 5.1): from a per-client start month on, the AEO report tabs use the new view; earlier
// pages keep the old one. Pure, no I/O. The config is jsonb and untrusted, so every input is `unknown`.
import { resolveDateRange } from '@/lib/date-range'
import type { DesignFrom } from '@/lib/organic-social/design-from'

/** Config key for the new Overview's overrides. The KPI choice stays under `['peec-ai'].kpis`. */
export const AEO_V2_CONFIG_KEY = 'peec-ai:v2'

// The same month format as lib/organic-social/design-from.ts.
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Absent = no OWN designFrom key on `reportSectionConfig['peec-ai']`. A null/undefined/odd client row is absent. Any
 *  present value that is not `YYYY-MM`, `null` included, is malformed. */
export function parseAeoDesignFrom(client: unknown): DesignFrom {
  const all = isPlainObject(client) ? client.reportSectionConfig : undefined
  const cfg = isPlainObject(all) && Object.prototype.hasOwnProperty.call(all, 'peec-ai') ? all['peec-ai'] : undefined
  if (!isPlainObject(cfg) || !Object.prototype.hasOwnProperty.call(cfg, 'designFrom')) return { kind: 'absent' }
  const value = cfg.designFrom
  return typeof value === 'string' && MONTH_RE.test(value) ? { kind: 'ok', month: value } : { kind: 'malformed', value }
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/** A day that exists: `2026-12-00` and `2027-02-30` have the right shape but do not. */
function isCalendarDay(day: string): boolean {
  const t = DAY_RE.test(day) ? new Date(`${day}T00:00:00Z`) : null
  return t !== null && !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === day
}

/** The page's month: the month of the range's last day, resolved as the data fetchers do. Undefined = last_30_days.
 *  Null when the range (it comes from the URL, and custom dates are passed through as typed) is not two real days in
 *  order: the caller shows the old view. */
export function aeoPageMonth(dateRange: string | undefined): string | null {
  let range: { startDate: string; endDate: string }
  try {
    range = resolveDateRange(dateRange ?? 'last_30_days')
  } catch {
    return null
  }
  const { startDate, endDate } = range
  return isCalendarDay(startDate) && isCalendarDay(endDate) && startDate <= endDate ? endDate.slice(0, 7) : null
}

/** The valid start month, or null when absent or malformed. */
export function aeoStartMonth(client: unknown): string | null {
  const d = parseAeoDesignFrom(client)
  return d.kind === 'ok' ? d.month : null
}

/** True only for a valid start month and a page whose month is known and on or after it. Month keys compare as strings. */
export function aeoNewView(client: unknown, dateRange: string | undefined): boolean {
  const start = aeoStartMonth(client)
  if (start === null) return false
  const month = aeoPageMonth(dateRange)
  return month !== null && month >= start
}

const escapeLineSeparators = (s: string) => s.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

/** The bad value as text. JSON, not String(), which throws on stored JSON such as `{"toString":null}`. */
export function aeoDesignFromText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value) ?? 'undefined'
}

/** The slug and the bad value only (cut to 32 characters, JSON-escaped): the config itself is never logged. */
export function logMalformedAeoDesignFrom(slug: string, value: unknown): void {
  const raw = aeoDesignFromText(value)
  console.error(`[aeo] designFrom setting is invalid slug=${slug} value=${escapeLineSeparators(JSON.stringify(raw.slice(0, 32)))}`)
}

const hasOwn = (o: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(o, k)

/** The view keys whose approved commentary the start month hides: the Overview and Content Impact. */
const AEO_START_VIEW_KEYS = ['peec-ai', 'peec-ai:content-impact']

/** Why the start-month script must not write `designFrom` into this report_section_config, or null when it may. Refuses
 *  a value that is not `YYYY-MM`, a config that is not an object (null/undefined = a client with no config yet is fine),
 *  a `peec-ai` entry that already has designFrom (moving it is its own change), and a month at or before the month of any
 *  approved, undeleted Overview or Content Impact entry (the old view would hide it). `approved` is those rows only. */
export function aeoDesignFromWriteProblem(
  config: unknown,
  designFrom: string,
  approved: { viewKey: string; periodEnd: string }[],
): string | null {
  if (typeof designFrom !== 'string' || !MONTH_RE.test(designFrom)) return `designFrom must be YYYY-MM, got ${JSON.stringify(designFrom)}`
  if (config !== null && config !== undefined && !isPlainObject(config)) return 'report_section_config is not an object'
  const peec = isPlainObject(config) && hasOwn(config, 'peec-ai') ? config['peec-ai'] : undefined
  if (isPlainObject(peec) && hasOwn(peec, 'designFrom')) {
    return `report_section_config['peec-ai'] already has designFrom (${JSON.stringify(peec.designFrom)}); moving it is its own change`
  }
  const hit = approved.find((a) => AEO_START_VIEW_KEYS.includes(a.viewKey) && a.periodEnd.slice(0, 7) >= designFrom)
  if (hit) return `approved commentary on ${hit.viewKey} ends ${hit.periodEnd.slice(0, 7)}, on or after ${designFrom}; the old view would hide it`
  return null
}
