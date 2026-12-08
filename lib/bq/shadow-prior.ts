import { resolveCompareIso } from '@/lib/meta/base'

/**
 * Whether the shadow compare (scripts/bq-shadow-compare.ts) asks Paid Search KPIs for a range's prior period.
 * BigQuery refuses a Google Ads read before the account's history floor (awHistoryFrom, C3), so a prior
 * period that starts before it can only be compared as live against nothing.
 */
export function awShadowCompare(range: string, floor: string): 'previous_period' | null {
  // Compared with its prior period only when that period starts on or after the floor (#643 review): a range
  // that merely starts after the floor can still reach back before it.
  return (resolveCompareIso(range, 'previous_period')?.split(',')[0] ?? '') >= floor ? 'previous_period' : null
}
