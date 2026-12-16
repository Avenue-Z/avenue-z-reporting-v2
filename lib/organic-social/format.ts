import { num } from '@/lib/supermetrics/format'
import { formatDuration } from './duration'

/** Percent display for organic-social rate KPIs (engagement rate, effectiveness).
 *  These rates are non-negative and routinely below 1%, where plain whole-number rounding
 *  would hide a real rate as "0%". So: whole number at/above 1% (3.5% -> "4%"); one decimal
 *  below 1% (0.4% -> "0.4%") to keep the sub-1% band legible.
 *
 *  Non-negative input only — deltas are formatted by KpiCard, not here.
 *
 *  A value in [0.96%, 1%) shows as "1.0%" (its true one-decimal value). That is intentional:
 *  the alternative — letting Math.round pick the regime — renders 0.6%/0.7%/0.9% as "1%",
 *  inflating the very sub-1% rates this helper exists to preserve. One decimal below 1% is
 *  the point. */
export function pctCompact(n: number): string {
  return n < 1 ? n.toFixed(1) + '%' : Math.round(n) + '%'
}

/** A percent with two decimals, as the YouTube outline prints every one (31.26%, 0.00%). YouTube only. */
export const pctTwo = (n: number): string => `${n.toFixed(2)}%`

/** An outline tile's value as text: a duration (YouTube, spec 2026-12-14-youtube-tab-design.md 4.2), a percent, or a number,
 *  exactly as the tiles printed numbers and percents before. A YouTube percent keeps the outline's two decimals. */
export function tileValue(format: 'number' | 'percent' | 'duration', value: number, channel?: string): string {
  return format === 'duration' ? formatDuration(value) : format === 'percent' ? (channel === 'YOUTUBE' ? pctTwo : pctCompact)(value) : num(value)
}
