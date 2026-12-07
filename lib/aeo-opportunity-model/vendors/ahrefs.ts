import { z } from 'zod'
import { decodeEvidence, EvidenceError, requestEvidence, requireEvidenceKey } from './request'

const SOURCE = 'Ahrefs'
const ENDPOINT = 'https://api.ahrefs.com/v3/keywords-explorer/overview'
const COUNTRY = 'us'
const MAX_BATCH_SIZE = 50
const MAX_URL_LENGTH = 6_000
const keyword = z.string().trim().min(1).max(200)
const responseSchema = z.object({
  keywords: z.array(z.object({
    keyword,
    country: z.string(),
    volume: z.number().nonnegative().nullable(),
  })),
})

export const keywordKey = (term: string) => term.trim().toLowerCase()

function actualUnits(headers: Headers) {
  const raw = headers.get('x-api-units-cost-total-actual')
  if (!raw || !/^\d+$/.test(raw)) return null
  const units = Number(raw)
  return Number.isSafeInteger(units) ? units : null
}

/** Receives only explicitly approved fallback keywords. Empty batches consume no units. */
export async function readAhrefsVolumes(
  terms: readonly string[],
  { key = process.env.AHREFS_API_KEY, fetcher = fetch }: { key?: string; fetcher?: typeof fetch } = {},
) {
  const input = z.array(keyword.refine((value) => !value.includes(','))).safeParse(terms)
  if (!input.success) throw new EvidenceError(SOURCE, 'invalid_scope')
  const unique = new Map(input.data.map((term) => [keywordKey(term), term]))
  if (!unique.size) return { rows: [], usage: null, retrievedAt: null, country: COUNTRY }
  const url = new URL(ENDPOINT)
  url.search = new URLSearchParams({
    country: COUNTRY,
    keywords: [...unique.values()].join(','),
    select: 'keyword,country,volume',
    limit: String(unique.size),
  }).toString()
  if (unique.size > MAX_BATCH_SIZE || url.href.length > MAX_URL_LENGTH) throw new EvidenceError(SOURCE, 'invalid_scope')
  const { data, headers } = await requestEvidence(SOURCE, url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${requireEvidenceKey(SOURCE, key)}`, Accept: 'application/json' },
  }, fetcher)
  const rows = decodeEvidence(SOURCE, responseSchema, data).keywords
  const volumes = new Map<string, number | null>()
  for (const row of rows) {
    const normalized = keywordKey(row.keyword)
    if (row.country.toLowerCase() !== COUNTRY || !unique.has(normalized) || volumes.has(normalized)) {
      throw new EvidenceError(SOURCE, 'invalid_response')
    }
    volumes.set(normalized, row.volume)
  }
  return {
    country: COUNTRY,
    retrievedAt: new Date().toISOString(),
    rows: [...unique].map(([normalized, keyword]) => ({ keyword, volume: volumes.get(normalized) ?? null })),
    usage: { units: actualUnits(headers), cache: headers.get('x-api-cache') },
  }
}
