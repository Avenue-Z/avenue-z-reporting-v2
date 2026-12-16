import type { BucketGranularity } from '@/lib/aeo/types'

const DAY_MS = 86_400_000

/** The first instant of a bucket and of the one after it, from its key (lib/aeo/bucket.ts's `bucketKey`), in UTC ms. */
function bucketBounds(key: string, g: BucketGranularity): [number, number] {
  if (g === 'daily' || g === 'weekly') {
    const start = Date.parse(`${key}T00:00:00Z`)
    return [start, start + (g === 'daily' ? 1 : 7) * DAY_MS]
  }
  const y = Number(key.slice(0, 4))
  const first = g === 'monthly' ? Number(key.slice(5, 7)) - 1 : (Number(key.slice(6)) - 1) * 3
  const months = g === 'monthly' ? 1 : 3
  return [Date.UTC(y, first, 1), Date.UTC(y, first + months, 1)]
}

/**
 * Where a date window sits on the year-to-date trend chart, as `left` and `width` in percent of the plot. Each bucket is one
 * equal column; a window's days are placed within the buckets they fall in (25 Oct is 24/92 of the way through Q4), so two
 * different windows never draw the same band, even inside one quarter. A window that only partly overlaps the chart (a
 * comparison period last December, say) shades just the part it shares, and a day in a gap between buckets sits at the next
 * bucket's edge. `null` when it shares nothing, or the window is unreadable.
 */
export function shadeRange(
  bucketKeys: readonly string[],
  g: BucketGranularity,
  w: { start: string; end: string },
): { left: number; width: number } | null {
  const start = Date.parse(`${w.start}T00:00:00Z`)
  const end = Date.parse(`${w.end}T00:00:00Z`) + DAY_MS // the end of the last day
  const n = bucketKeys.length
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end || n === 0) return null
  const bounds = bucketKeys.map((k) => bucketBounds(k, g))
  // The instant's position on the axis, in buckets.
  const pos = (t: number) => {
    for (let i = 0; i < n; i++) {
      const [a, b] = bounds[i]
      if (t < a) return i
      if (t < b) return i + (t - a) / (b - a)
    }
    return n
  }
  const from = pos(start)
  const to = pos(end)
  return to > from ? { left: (from / n) * 100, width: ((to - from) / n) * 100 } : null
}
