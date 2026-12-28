// lib/organic-social/aeo-informed/test-world.ts
// A fake Peec server with invented data, shared by the orchestrator and gate tests. Not used by the app.
import { PeecHttpError } from './peec-read'
import type { PeecReader } from './peec-read'
import type { AeoInformedInput } from './index'

type Filter = { field: string; operator?: string; values?: unknown[]; value?: unknown }
export type Body = { start_date: string; end_date: string; filters?: Filter[]; dimensions?: string[]; [k: string]: unknown }
export type Row = Record<string, unknown> & { date: string }
export const OWN = 'b_own', GLOBEX = 'b_globex'
export const urlRow = (url: string, date: string, o: Record<string, unknown> = {}) => ({
  url, date, classification: 'ARTICLE', title: 'T ' + url.slice(-6), channel_title: null, citation_count: 0, retrieval_count: 1, citation_rate: 0,
  citation_position: null, citation_position_sum: 0, citation_position_count: 0, mentioned_brands: [], ...o,
})
export const OWN_URL = 'https://www.linkedin.com/pulse/own-1'
export const THIRD = 'https://www.linkedin.com/pulse/third'
export const GLOBEX_URL = 'https://www.linkedin.com/company/globex'
export const GAP_B = 'https://www.linkedin.com/pulse/gap-b'
export const GAP_C = 'https://www.linkedin.com/pulse/gap-c'
export const BY_DAY = [
  urlRow(OWN_URL, '2026-09-04', { channel_title: 'Example Life', retrieval_count: 10, citation_count: 5, mentioned_brands: [{ id: GLOBEX }] }),
  urlRow(OWN_URL, '2026-09-20', { channel_title: 'Example Life', retrieval_count: 3, citation_count: 1 }),
  urlRow(OWN_URL, '2026-10-10', { channel_title: 'Example Life', retrieval_count: 20, citation_count: 8, citation_position_sum: 6, citation_position_count: 3, mentioned_brands: [{ id: OWN }] }),
  urlRow(THIRD, '2026-10-12', { channel_title: 'Some Author', retrieval_count: 7, citation_count: 2 }),
  urlRow(GLOBEX_URL, '2026-10-15', { channel_title: 'Globex', retrieval_count: 4, citation_count: 1 }),
]
export const GAP_ROWS = [
  urlRow(THIRD, '2026-09-10', { channel_title: 'Some Author', retrieval_count: 6, citation_count: 3, citation_position_sum: 9, citation_position_count: 3, mentioned_brands: [{ id: GLOBEX }] }),
  urlRow(THIRD, '2026-08-20', { channel_title: 'Some Author', retrieval_count: 2, citation_count: 1, mentioned_brands: [{ id: GLOBEX }] }),
  // a second and third gap row: GAP_B ties with THIRD on retrievals (the URL breaks the tie), GAP_C has retrievals but no citations
  urlRow(GAP_B, '2026-09-12', { channel_title: 'Some Author', retrieval_count: 6, citation_count: 2, citation_position_sum: 4, citation_position_count: 2, mentioned_brands: [{ id: GLOBEX }] }),
  urlRow(GAP_C, '2026-09-15', { channel_title: 'Some Author', retrieval_count: 2, citation_count: 0, mentioned_brands: [{ id: GLOBEX }] }),
]
export const CHAT_ROWS = [
  urlRow(OWN_URL, '2026-09-04', { channel_title: 'Example Life', chat: { id: 'c1' } }),
  urlRow(OWN_URL, '2026-09-05', { channel_title: 'Example Life', chat: { id: 'c2' } }),
]

/** A fuller project for the post lists and the trend: two competitors with posts, three own posts (one uncited) and gaps on two platforms. */
export const ACME = 'b_acme'
const li = (id: string) => `https://www.linkedin.com/posts/${id}`
const owned = (url: string, date: string, channel: string, citations: number, retrievals: number) => urlRow(url, date, { channel_title: channel, citation_count: citations, retrieval_count: retrievals })
const usedIn = (url: string, date: string, channel: string, chat: string) => urlRow(url, date, { channel_title: channel, chat: { id: chat } })
export const RICH = {
  brands: [{ id: OWN, name: 'Example', is_own: true }, { id: GLOBEX, name: 'Globex', is_own: false }, { id: ACME, name: 'Acme', is_own: false }],
  channels: [OWN, GLOBEX, ACME].map((brand_id) => ({ brand_id, platform: 'linkedin', channel_handle: `company/${brand_id}` })),
  byDay: [
    ...BY_DAY,
    owned(li('own-2'), '2026-10-11', 'Example Life', 3, 9), owned(li('own-3'), '2026-10-11', 'Example Life', 0, 1),
    owned(li('globex-1'), '2026-10-12', 'Globex', 4, 6), owned(li('globex-2'), '2026-10-12', 'Globex Gulf', 0, 2), owned(li('acme-1'), '2026-10-13', 'Acme', 2, 5),
  ],
  gapRows: [...GAP_ROWS, urlRow('https://www.reddit.com/r/benefits/comments/a1/a_title', '2026-09-14', { channel_title: 'r/benefits', retrieval_count: 4, citation_count: 1, citation_position_sum: 2, citation_position_count: 1, mentioned_brands: [{ id: GLOBEX }] })],
  chatRows: [
    ...CHAT_ROWS, usedIn(li('globex-1'), '2026-09-04', 'Globex', 'c1'), usedIn(li('globex-1'), '2026-09-12', 'Globex', 'c3'), usedIn(li('globex-1'), '2026-09-13', 'Globex', 'c4'), usedIn(li('acme-1'), '2026-09-12', 'Acme', 'c3'),
  ],
} satisfies Parameters<typeof world>[0]

/** `channels` replaces the registered social channels; `chatsFrom` is the project's first day of chat data (no brands-report row before it). */
export function world(over: { brands?: Record<string, unknown>[]; channels?: { brand_id: string; platform: string; channel_handle: string }[]; classes?: { name: string }[]; tags?: { id: string; name: string }[]; failOn?: (path: string, body?: Body) => boolean; chatsPerDay?: number; byDay?: Row[]; chatDaysMissing?: string[]; chatsFrom?: string; gapRows?: Row[]; chatRows?: Row[]; failStatus?: number;
  /** The one-day check with no filter (quiet-days.ts): how many rows Peec has that day. Default 1. */
  untagged?: Record<string, number | 'fail'>;
  /** Stored pages by link, the answer's `data`; a number is a status. A link not here is a 404, as Peec answers one it has no page for. */
  content?: Record<string, { title?: string | null; content?: string | null; channel_title?: string | null } | number> } = {}) {
  const calls: { method: string; path: string; body?: Body; label?: string }[] = []
  let inFlight = 0, maxInFlight = 0
  const brands = over.brands ?? [{ id: OWN, name: 'Example', is_own: true }, { id: GLOBEX, name: 'Globex', is_own: false }]
  const reader: PeecReader = {
    async get(path, query, label) {
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight)
      calls.push({ method: 'GET', path, body: query as Body, label })
      await Promise.resolve(); inFlight--
      if (over.failOn?.(path)) throw new PeecHttpError(over.failStatus ?? 500, path, 'boom', label)
      if (path === '/brands') return { data: brands }
      if (path === '/brands/social-channels') return { data: over.channels ?? [{ brand_id: OWN, platform: 'linkedin', channel_handle: 'company/examplebenefits' }, { brand_id: GLOBEX, platform: 'linkedin', channel_handle: 'company/globex' }] }
      if (path === '/classifications/domains') return { data: over.classes ?? [{ name: 'Organic Social' }, { name: 'Editorial - Trade' }] }
      if (path === '/source-tags') return { data: over.tags ?? [{ id: 'stg_1', name: 'Organic Social' }] }
      throw new Error('unexpected GET ' + path)
    },
    async post(path, rawBody, label) {
      const body = rawBody as Body
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight)
      calls.push({ method: 'POST', path, body, label })
      await Promise.resolve(); inFlight--
      if (over.failOn?.(path, body)) throw new PeecHttpError(over.failStatus ?? 500, path, 'boom', label)
      if (path === '/sources/urls/content') {
        const page = over.content?.[String(body.url)] ?? 404
        if (typeof page === 'number') throw new PeecHttpError(page, path, 'boom', label)
        return { data: page }
      }
      const within = (d: string) => d >= body.start_date && d <= body.end_date
      if (path === '/reports/brands') {
        const out: Record<string, unknown>[] = []
        for (let t = Date.parse(body.start_date + 'T00:00:00Z'); t <= Date.parse(body.end_date + 'T00:00:00Z'); t += 86_400_000) { const dd = new Date(t).toISOString().slice(0, 10); if (!over.chatDaysMissing?.includes(dd) && !(over.chatsFrom && dd < over.chatsFrom)) out.push({ date: dd, visibility_total: over.chatsPerDay ?? 100 }) }
        return { data: out }
      }
      if (body.filters === undefined) {
        const n = over.untagged?.[body.start_date] ?? 1
        if (n === 'fail') throw new PeecHttpError(500, path, 'boom', label)
        return { data: Array.from({ length: Math.min(n, 1) }, () => urlRow('https://example.com/any', body.start_date)) }
      }
      const hasGap = (body.filters ?? []).some((f) => f.field === 'gap')
      const isChat = (body.dimensions ?? []).includes('chat_id')
      const src = isChat ? (over.chatRows ?? CHAT_ROWS) : hasGap ? (over.gapRows ?? GAP_ROWS) : (over.byDay ?? BY_DAY)
      const inWindow = src.filter((r) => within(r.date))
      // Like Peec: without a date dimension the answer is one row per URL for the whole window, and the gap filter is judged on that whole window.
      if (hasGap && !(body.dimensions ?? []).includes('date')) {
        // ...and, as the live answer does, a URL whose rows name different competitors comes back as separate rows (one per set of brands).
        const byUrl = new Map<string, Record<string, unknown>>()
        for (const r of inWindow) {
          const k = (r.url as string) + '|' + (r.mentioned_brands as { id: string }[]).map((b) => b.id).sort().join(',')
          const e = byUrl.get(k)
          if (!e) { const first: Record<string, unknown> = { ...r, mentioned_brands: [...(r.mentioned_brands as { id: string }[])] }; delete first.date; byUrl.set(k, first); continue }
          for (const k of ['retrieval_count', 'citation_count', 'citation_position_sum', 'citation_position_count'] as const) e[k] = (e[k] as number) + (r[k] as number)
          for (const b of r.mentioned_brands as { id: string }[]) if (!(e.mentioned_brands as { id: string }[]).some((x) => x.id === b.id)) (e.mentioned_brands as { id: string }[]).push(b)
        }
        // ...and keeps only rows mentioned by at least `gap` brands, which is what the live filter returned when measured on 2026-11-11.
        const min = Number((body.filters ?? []).find((f) => f.field === 'gap')?.value ?? 1)
        return { data: [...byUrl.values()].filter((r) => (r.mentioned_brands as { id: string }[]).length >= min) }
      }
      return { data: inWindow }
    },
  }
  return { reader, calls, maxInFlight: () => maxInFlight }
}

export const views = {
  socials: { start: '2026-10-07', end: '2026-11-05' },
  gaps: { start: '2026-09-01', end: '2026-09-30' },
  graphs: {
    citations_all: { from: '2026-08-14', weeks: 12 }, citations_linkedin: { from: '2026-09-03', weeks: 4 },
    citations_instagram: { from: '2026-10-24', weeks: 4 }, used_as_source_all: { from: '2026-09-03', weeks: 4 },
  },
}
export const input = (reader: PeecReader, o: Record<string, unknown> = {}) => ({ apiKey: 'skc-SECRET-KEY', projectId: 'or_p', asOf: '2026-11-08', now: () => Date.parse('2026-11-09T12:00:00Z'), views, reader, ...o }) as AeoInformedInput

