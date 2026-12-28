// lib/organic-social/aeo-informed/trend.ts
// The "AI source visibility vs. competitors" chart: per week and brand, the chats that used at least one source the brand owns, over all
// chats that week (spec 2026-12-28-aeo-tab-concept-rebuild.md, R9). The client's line is the used-as-source graph's (graphs.ts, which this
// follows: same buckets, same five platforms, same owner rule); the competitors' come from the same rows, so it costs no Peec call.
import type { PeecUrlRow } from './types'
import { bucketsFor, platformOf } from './graphs'
import { ownerOf, type BrandChannels } from './ownership'
import { eachDay } from './windows'

export type Trend = {
  weeks: { start: string; end: string; partial: boolean }[]
  /** The client first, then the competitors. One value per week: a share 0 to 1, or null (no chats that week, or a client never used). */
  series: { brandId: string; name: string; isOwn: boolean; values: (number | null)[] }[]
}

export const TREND_COMPETITORS = 5

/** `rows` is the chat-level pull. Competitors: those used at least once in the window, most chats first, then by name, at most five. */
export function buildTrend(i: { brands: BrandChannels[]; rows: PeecUrlRow[]; chatsByDay: Map<string, number>; from: string; weeks: number; asOf: string }): Trend {
  const buckets = bucketsFor(i.from, i.weeks, i.asOf)
  const weeks = buckets.map((b) => ({ start: b.start, end: b.end, partial: b.partial }))
  const chatsInWeek = buckets.map((b) => eachDay({ start: b.start, end: b.usedEnd }).reduce((s, d) => s + (i.chatsByDay.get(d) ?? 0), 0))

  // Per brand, the chats of each week. A row's owner is asked once per link and channel.
  const used = new Map<string, Set<string>[]>()
  const owners = new Map<string, string | null>()
  for (const r of i.rows) {
    if (r.date === undefined || r.chat === undefined || r.retrieval_count <= 0 || platformOf(r.url) === null) continue
    const week = buckets.findIndex((b) => r.date! >= b.start && r.date! <= b.usedEnd)
    if (week < 0) continue
    const key = `${r.url}\u0000${r.channel_title ?? ''}`
    let owner = owners.get(key)
    if (owner === undefined) { owner = ownerOf({ url: r.url, channelTitle: r.channel_title }, i.brands); owners.set(key, owner) }
    if (owner === null) continue
    let sets = used.get(owner)
    if (!sets) { sets = buckets.map(() => new Set<string>()); used.set(owner, sets) }
    sets[week].add(r.chat.id)
  }

  const total = (id: string) => (used.get(id) ?? []).reduce((s, set) => s + set.size, 0)
  const competitors = i.brands.filter((b) => !b.isOwn && total(b.id) > 0)
    .sort((a, b) => total(b.id) - total(a.id) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : 1))
    .slice(0, TREND_COMPETITORS)
  const series = [...i.brands.filter((b) => b.isOwn), ...competitors].map((b) => {
    const sets = used.get(b.id)
    return { brandId: b.id, name: b.name, isOwn: b.isOwn, values: weeks.map((_, w) => (sets && chatsInWeek[w] > 0 ? sets[w].size / chatsInWeek[w] : null)) }
  })
  return { weeks, series }
}

export type TrendPoint = { brandId: string; series: string; isOwn: boolean; weekStart: string; weekEnd: string; value: number | null; partial: boolean }

/** One row per brand and week, the shape the data contract checks (contract.ts, trend_points). */
export function flattenTrend(t: Trend): TrendPoint[] {
  return t.series.flatMap((s) => t.weeks.map((w, i) => ({ brandId: s.brandId, series: s.name, isOwn: s.isOwn, weekStart: w.start, weekEnd: w.end, value: s.values[i], partial: w.partial })))
}
