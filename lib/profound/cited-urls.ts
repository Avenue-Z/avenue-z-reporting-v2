// lib/profound/cited-urls.ts
// Profound side of the AEO Overview v2 Cited Sources URL table. One window is built from
// the answer stream (every answer's citation list, so "used in" counts answers) plus the
// v1 citations report (source category per URL), mapped to lib/aeo/cited-urls.ts.
import { cached } from '@/lib/cache'
import { profoundPost } from '@/lib/profound/client'
import { profoundReportWindow, type ReportWindow } from '@/lib/profound/report-window'
import {
  emptyCitedUrls,
  joinWindows,
  windowsTooLong,
  type CitedUrls,
  type IsoWindow,
  type SourceType,
  type UrlWindow,
  type UrlWindowRow,
} from '@/lib/aeo/cited-urls'

const STREAM_URL = 'https://api.tryprofound.com/v2/prompts/answers/stream'
const STREAM_PATH = '/v2/prompts/answers/stream'

type PageParts = { host: string; path: string; kept: [string, string][] }

/** Scheme, `www.`, fragment and `utm_*` parameters dropped; doubled slashes collapsed. */
function pageParts(raw: string): PageParts | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (!u.hostname) return null
  return {
    host: u.hostname.toLowerCase().replace(/^www\./, ''),
    path: u.pathname.replace(/\/{2,}/g, '/'),
    kept: [...u.searchParams.entries()].filter(([k]) => !k.toLowerCase().startsWith('utm_')),
  }
}

const join = (host: string, path: string, query: string) => `${host}${path === '/' && !query ? '' : path}${query}`

/**
 * The join key. The query is re-encoded (form style), so `q=x%26page%3D2` (one parameter) and `q=x&page=2` (two)
 * stay different pages. Never shown: see profoundPageLabel.
 */
export function profoundPageKey(raw: string): string | null {
  const p = pageParts(raw)
  if (!p) return null
  return join(p.host, p.path, p.kept.length ? '?' + new URLSearchParams(p.kept).toString() : '')
}

/** The URL as shown and filtered on: the same page, decoded so it reads as written (`café`, `?u=https://b.com/p`). */
export function profoundPageLabel(raw: string): string | null {
  const p = pageParts(raw)
  if (!p) return null
  let path = p.path
  try {
    path = decodeURI(p.path)
  } catch {
    // A malformed escape: show the path as received.
  }
  return join(p.host, path, p.kept.length ? '?' + p.kept.map(([k, v]) => `${k}=${v}`).join('&') : '')
}

export type ProfoundStream = { totalResults: number | null; answers: { citations: string[] }[] }

export function parseAnswerStream(text: string): ProfoundStream {
  let totalResults: number | null = null
  const answers: { citations: string[] }[] = []
  for (const block of text.split(/\r?\n\r?\n/)) {
    if (!block.trim()) continue
    let event = ''
    const data: string[] = []
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
    }
    if (event === 'error') throw new Error('Profound stream error event')
    if (event !== 'summary' && event !== 'result') continue
    let parsed: unknown
    try {
      parsed = JSON.parse(data.join('\n'))
    } catch {
      throw new Error('Profound stream sent a data line that is not JSON')
    }
    const obj = (parsed ?? {}) as { total_results?: unknown; citations?: unknown }
    if (event === 'summary') {
      totalResults = typeof obj.total_results === 'number' ? obj.total_results : null
    } else {
      answers.push({
        citations: Array.isArray(obj.citations) ? obj.citations.filter((c): c is string => typeof c === 'string') : [],
      })
    }
  }
  return { totalResults, answers }
}

export type ProfoundCategoryRow = { url: string; hostname: string; category: string }

export function parseCategoryRows(res: {
  info: { query?: { dimensions?: string[] } }
  data: { dimensions: (string | null)[] }[]
}): ProfoundCategoryRow[] {
  const dims = res.info?.query?.dimensions ?? []
  const iUrl = dims.indexOf('url')
  const iHost = dims.indexOf('hostname')
  const iCat = dims.indexOf('citation_category')
  // Without the dimension order the rows can't be read. Throw rather than cache every page as Other.
  if (iUrl < 0 || iHost < 0 || iCat < 0) {
    if ((res.data ?? []).length === 0) return []
    throw new Error('Profound citations response has no url/hostname/citation_category in info.query.dimensions')
  }
  const out: ProfoundCategoryRow[] = []
  for (const r of res.data ?? []) {
    const url = r.dimensions[iUrl]
    if (!url) continue
    out.push({ url, hostname: r.dimensions[iHost] ?? '', category: r.dimensions[iCat] ?? '' })
  }
  return out
}

export function profoundSource(category: string | undefined): { sourceType: SourceType; sourceLabel: string } {
  switch (category) {
    case 'owned': return { sourceType: 'own', sourceLabel: 'Own' }
    case 'competition': return { sourceType: 'competitor', sourceLabel: 'Competitor' }
    case 'earned_media': return { sourceType: 'third_party', sourceLabel: 'Earned media' }
    case 'earned_institutions': return { sourceType: 'third_party', sourceLabel: 'Institution' }
    case 'pr_wire': return { sourceType: 'third_party', sourceLabel: 'PR wire' }
    case 'social': return { sourceType: 'third_party', sourceLabel: 'Social' }
    default: return { sourceType: 'third_party', sourceLabel: 'Other' }
  }
}

function hostOfKey(key: string): string {
  return key.split(/[/?]/)[0]
}

export function mapProfoundWindow(stream: ProfoundStream, categories: ProfoundCategoryRow[]): UrlWindow {
  const byUrl = new Map<string, string>()
  const hostCounts = new Map<string, Map<string, number>>()
  for (const c of categories) {
    const k = profoundPageKey(`https://${c.url}`) ?? c.url
    byUrl.set(k, c.category)
    const host = (c.hostname || hostOfKey(k)).toLowerCase().replace(/^www\./, '')
    const m = hostCounts.get(host) ?? new Map<string, number>()
    m.set(c.category, (m.get(c.category) ?? 0) + 1)
    hostCounts.set(host, m)
  }
  const hostCategory = (host: string): string | undefined => {
    const m = hostCounts.get(host)
    if (!m) return undefined
    let best: string | undefined
    let n = 0
    for (const [cat, count] of m) if (count > n) { best = cat; n = count }
    return best
  }

  const byKey = new Map<string, UrlWindowRow>()
  let totalCitations = 0
  for (const a of stream.answers) {
    const seen = new Set<string>()
    for (const raw of a.citations) {
      const key = profoundPageKey(raw)
      if (!key) continue
      totalCitations += 1
      let row = byKey.get(key)
      if (!row) {
        row = {
          key,
          url: profoundPageLabel(raw) ?? key,
          title: null,
          ...profoundSource(byUrl.get(key) ?? hostCategory(hostOfKey(key)) ?? 'other'),
          pageType: null,
          answersUsing: 0,
          citations: 0,
        }
        byKey.set(key, row)
      }
      row.citations += 1
      if (!seen.has(key)) {
        seen.add(key)
        row.answersUsing += 1
      }
    }
  }
  return {
    rows: [...byKey.values()],
    totalAnswers: stream.answers.length,
    totalCitations,
    complete: stream.totalResults === stream.answers.length,
  }
}

const VISIBILITY_V1 = { field: 'analysis_type', operator: 'is', value: 'visibility' }
const VISIBILITY_V2 = { field: 'analysis_type', op: 'is', value: 'visibility' }

const STREAM_TIMEOUT_MS = 30_000

async function fetchStream(categoryId: string, w: IsoWindow): Promise<ProfoundStream> {
  const key = process.env.PROFOUND_AI_ACCESS_TOKEN
  if (!key) throw new Error('Missing env var: PROFOUND_AI_ACCESS_TOKEN')
  const res = await fetch(STREAM_URL, {
    method: 'POST',
    headers: { 'X-API-Key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      category_id: categoryId,
      start_date: w.startDate,
      end_date: w.endDate,
      include: ['citations'],
      filter: VISIBILITY_V2,
    }),
    // About 8 MB per 30 days, over the 2 MB data cache; the outer cached() holds the result.
    cache: 'no-store',
    signal: AbortSignal.timeout(STREAM_TIMEOUT_MS),
  })
  if (!res.ok) {
    const body = await res.text()
    console.error(`[cited-sources] profound ${res.status} ${STREAM_PATH}:`, body.slice(0, 300))
    throw new Error(`Profound API error ${res.status}: ${STREAM_PATH}`)
  }
  return parseAnswerStream(await res.text())
}

async function fetchCategories(categoryId: string, w: ReportWindow): Promise<ProfoundCategoryRow[]> {
  const res = await profoundPost(
    '/v1/reports/citations',
    {
      category_id: categoryId,
      ...w,
      metrics: ['count'],
      dimensions: ['citation_category', 'hostname', 'url'],
      filters: [VISIBILITY_V1],
      pagination: { limit: 50000 },
    },
    { revalidate: false },
  )
  const rows = parseCategoryRows(res as Parameters<typeof parseCategoryRows>[0])
  const total = res.info?.total_rows
  if (typeof total === 'number' && total > (res.data ?? []).length) {
    console.warn('[cited-sources] profound categories truncated', { total, received: (res.data ?? []).length })
  }
  return rows
}

async function getProfoundCitedUrlsImpl(
  clientSlug: string,
  current: IsoWindow,
  prior: IsoWindow | null,
): Promise<CitedUrls> {
  if (windowsTooLong(current, prior)) return emptyCitedUrls('profound', { tooLong: true })
  // The category report leaves its end date out, so it is sent one day longer. With no finished day (today alone) it has
  // nothing, and the answers streamed without it would all read "Other", so nothing is sent. The stream is sent the range as given.
  const categoryWindow = profoundReportWindow(current)
  if (!categoryWindow) return emptyCitedUrls('profound')
  const { getClientBySlug } = await import('@/lib/db/queries')
  const categoryId = (await getClientBySlug(clientSlug))?.profoundCategoryId
  if (!categoryId) return emptyCitedUrls('profound')
  const window = async (w: IsoWindow, categories: ReportWindow | null): Promise<UrlWindow> => {
    const [stream, cats] = await Promise.all([
      fetchStream(categoryId, w),
      categories ? fetchCategories(categoryId, categories) : Promise.resolve([]),
    ])
    const out = mapProfoundWindow(stream, cats)
    if (!out.complete) {
      console.warn('[cited-sources] profound stream ended early', {
        client: clientSlug, start: w.startDate, end: w.endDate,
        expected: stream.totalResults, received: stream.answers.length,
      })
    }
    return out
  }
  try {
    const [cur, pri] = await Promise.all([window(current, categoryWindow), prior ? window(prior, null) : Promise.resolve(null)])
    return joinWindows('profound', cur, pri)
  } catch (e) {
    console.error('[cited-sources] profound fetch failed', {
      client: clientSlug, start: current.startDate, end: current.endDate,
      priorStart: prior?.startDate ?? null, priorEnd: prior?.endDate ?? null,
    })
    throw e
  }
}

export const getProfoundCitedUrls = cached('profound', 'getProfoundCitedUrls', getProfoundCitedUrlsImpl, {
  // v2: the category report ends one day later, since Profound leaves the end date out; v1 entries miss the last day's categories.
  version: 'v2',
  extractTags: ([slug]) => ({ client: slug }),
})
