import { z } from 'zod'
import { keywordKey } from '../keyword-key'
import { MARKETS, type MarketCode } from '../markets'
import { decodeEvidence, EvidenceError, requestEvidence, requireEvidenceKey } from './request'

const SOURCE = 'Ahrefs'
const ENDPOINT = 'https://api.ahrefs.com/v3/keywords-explorer/overview'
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

export { keywordKey }

function actualUnits(headers: Headers) {
  const raw = headers.get('x-api-units-cost-total-actual')
  if (!raw || !/^\d+$/.test(raw)) return null
  const units = Number(raw)
  return Number.isSafeInteger(units) ? units : null
}

function batchUrl(terms: readonly string[], country: string) {
  const url = new URL(ENDPOINT)
  url.search = new URLSearchParams({
    country,
    keywords: terms.join(','),
    select: 'keyword,country,volume',
    limit: String(terms.length),
  }).toString()
  return url
}

/** Splits keywords, in order, into requests of at most 50 keywords and a 6,000-character URL. A keyword is at most 200
 *  characters, so one keyword always fits a request on its own. Every country code is two letters (markets.test.ts), so
 *  the split is the same for each country and needs none here. */
export function batches(terms: readonly string[]) {
  const out: string[][] = []
  let current: string[] = []
  for (const term of terms) {
    const next = [...current, term]
    if (current.length && (next.length > MAX_BATCH_SIZE || batchUrl(next, MARKETS.US.ahrefs).href.length > MAX_URL_LENGTH)) {
      out.push(current)
      current = [term]
    } else {
      current = next
    }
  }
  if (current.length) out.push(current)
  return out
}

/** Receives only explicitly approved fallback keywords. Empty batches consume no units. Requests run one at a time and the
 *  first failure stops the read, so no later batch is charged. Total units are null when any request did not report them. */
export async function readAhrefsVolumes(
  terms: readonly string[],
  market: MarketCode,
  { key = process.env.AHREFS_API_KEY, fetcher = fetch, deadline, now = Date.now }: {
    key?: string
    fetcher?: typeof fetch
    /** Epoch ms. No batch starts at or after it. */
    deadline?: number
    now?: () => number
  } = {},
) {
  const country = MARKETS[market].ahrefs
  const input = z.array(keyword.refine((value) => !value.includes(','))).safeParse(terms)
  if (!input.success) throw new EvidenceError(SOURCE, 'invalid_scope')
  const unique = new Map(input.data.map((term) => [keywordKey(term), term]))
  if (!unique.size) return { rows: [], usage: null, retrievedAt: null, country }
  const auth = `Bearer ${requireEvidenceKey(SOURCE, key)}`
  const volumes = new Map<string, number | null>()
  const requests: { units: number | null; cache: string | null }[] = []
  const usage = () => ({
    units: requests.every((request) => request.units !== null) ? requests.reduce((sum, request) => sum + request.units!, 0) : null,
    requests,
  })
  try {
    for (const batch of batches([...unique.values()])) {
      if (deadline !== undefined && now() >= deadline) throw new EvidenceError(SOURCE, 'timeout')
      const url = batchUrl(batch, country)
      const asked = new Set(batch.map(keywordKey))
      // Counted before the call: a request that fails may still be charged, and its units are then unknown.
      const sent = requests.push({ units: null, cache: null }) - 1
      const { data, headers } = await requestEvidence(SOURCE, url, {
        method: 'GET',
        headers: { Authorization: auth, Accept: 'application/json' },
      }, fetcher)
      requests[sent] = { units: actualUnits(headers), cache: headers.get('x-api-cache') }
      for (const row of decodeEvidence(SOURCE, responseSchema, data).keywords) {
        const normalized = keywordKey(row.keyword)
        if (row.country.toLowerCase() !== country || !asked.has(normalized) || volumes.has(normalized)) {
          throw new EvidenceError(SOURCE, 'invalid_response')
        }
        volumes.set(normalized, row.volume)
      }
    }
  } catch (error) {
    // The load log reconciles Ahrefs spend, so a failure after a charged batch still carries what was sent (Paul, #701).
    if (error instanceof EvidenceError && requests.length) error.usage = usage()
    throw error
  }
  return {
    country,
    retrievedAt: new Date().toISOString(),
    rows: [...unique].map(([normalized, keyword]) => ({ keyword, volume: volumes.get(normalized) ?? null })),
    usage: usage(),
  }
}
