// lib/organic-social/aeo-informed/channel-names.ts
// Peec leaves the channel name off some rows: measured 2026-12-29, most social posts had none on the days before 2026-09-08, and a few still do.
// Ownership is decided from that name (ownership.ts), so those days counted as nobody's. A URL is one post on one channel, so a name Peec gives it
// on any day of the pull holds for the pull's other days. Only a missing name is filled, only with a name Peec gave that same URL, and a URL never
// named in the pull still has no owner. gate.ts learns the names again with its own code.
// The tables fill after a window is summed (nameUrls), so a name Peec gave inside the window is never replaced by another from outside it (Paul,
// PR 875). The graphs and the trend read row by row, so they fill the rows (withNames).
import type { PeecUrlRow, UrlAgg } from './types'

/** Per URL, the name on the row with the most retrievals that has one, ties to the smallest name (the rule urls.ts uses inside a window). */
export function learnNames(...pulls: readonly PeecUrlRow[][]): Map<string, string> {
  const best = new Map<string, { weight: number; name: string }>()
  for (const rows of pulls) for (const r of rows) {
    if (r.channel_title === null) continue
    const cur = best.get(r.url)
    if (!cur || r.retrieval_count > cur.weight || (r.retrieval_count === cur.weight && r.channel_title < cur.name)) best.set(r.url, { weight: r.retrieval_count, name: r.channel_title })
  }
  return new Map([...best].map(([url, b]) => [url, b.name]))
}

/** The rows with each missing name filled. Peec's own rows are not touched: the gate recounts from them. */
export function withNames(rows: PeecUrlRow[], names: Map<string, string>): PeecUrlRow[] {
  return rows.map((r) => (r.channel_title === null && names.has(r.url) ? { ...r, channel_title: names.get(r.url)! } : r))
}

/** A window's URLs, each one still without a name after summing filled. A URL Peec named inside the window keeps that name. */
export function nameUrls(urls: UrlAgg[], names: Map<string, string>): UrlAgg[] {
  return urls.map((u) => (u.channelTitle === null && names.has(u.url) ? { ...u, channelTitle: names.get(u.url)! } : u))
}
