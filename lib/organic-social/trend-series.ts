import type { TrendSeries, TrendPoint } from './types'

/** How a null day-value is filled when merging a channel's daily series.
 *  'zero'  — a missing day is genuinely 0 (a FLOW metric, e.g. engagement).
 *  'carry' — a missing day holds the last known value, never a fabricated 0
 *            (a STOCK metric, e.g. followers). Leading nulls (no prior value)
 *            are skipped so the line starts at the first real point.
 *  'skip'  — a missing day is a gap: no point (YouTube, whose unreported days must never read as 0, spec
 *            2026-12-14-youtube-tab-design.md 4.4). */
export type GapFill = 'zero' | 'carry' | 'skip'

/** A YouTube graph: its one series is YouTube's (the channel has its own tab and is never on Overview). */
export const isYoutubeSeries = (series: TrendSeries): boolean => series.channels.length === 1 && series.channels[0] === 'YouTube'

/** Merge per-channel daily maps into a recharts-ready TrendSeries.
 *  Channels whose `daily` is null are dropped. Null day-values are filled per `gapFill`. */
export function buildTrendSeries(
  perChannel: { label: string; daily: Record<string, number | null> | null }[],
  { gapFill = 'zero' }: { gapFill?: GapFill } = {},
): TrendSeries {
  const channels: string[] = []
  const byDate = new Map<string, TrendPoint>()
  for (const { label, daily } of perChannel) {
    if (!daily) continue
    channels.push(label)
    // Sort per-channel so carry-forward sees days in chronological order.
    const dates = Object.keys(daily).sort((a, b) => a.localeCompare(b))
    let last: number | null = null
    for (const date of dates) {
      const raw = daily[date]
      let value: number
      if (raw != null) {
        value = raw
        last = raw
      } else if (gapFill === 'skip') {
        continue
      } else if (gapFill === 'carry') {
        if (last == null) continue // leading null: no count to carry yet, skip the day
        value = last
      } else {
        value = 0
      }
      const row = byDate.get(date) ?? ({ date } as TrendPoint)
      row[label] = value
      byDate.set(date, row)
    }
  }
  const points = [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)))
  return { points, channels }
}

/** True when a series carries no plottable data over the given channels — no channels, no points,
 *  or every point is null/non-finite for every channel (e.g. a window before the account's history
 *  begins). Defaults to all of the series' channels; pass the currently-toggled-on subset to test
 *  the active selection (an all-null active channel would otherwise render a blank axis). Lets the
 *  chart show a "no data" placeholder instead of an empty axis frame. */
export function isEmptyTrend(series: TrendSeries, channels: readonly string[] = series.channels): boolean {
  return !series.points.some((p) => channels.some((c) => Number.isFinite(Number(p[c]))))
}
