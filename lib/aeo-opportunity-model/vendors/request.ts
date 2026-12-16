import type { ZodType } from 'zod'

export type EvidenceSource = 'Peec' | 'Profound' | 'Ahrefs'
type EvidenceErrorCode = 'configuration' | 'invalid_scope' | 'unsupported_country' | 'invalid_response' | 'incomplete' | 'rate_limited' | 'timeout' | 'request_failed'

/** Distinct Profound terms served from kept volumes, and Profound calls made (answered or failed). */
export type ProfoundStats = { kept: number; asked: number }

/** Safe to surface to the staff workflow. Vendor bodies, identifiers and credentials stay out of errors. */
export class EvidenceError extends Error {
  /** Set by the Ahrefs reader when it fails after sending requests, so the load log still reports the spend. */
  usage?: { units: number | null; requests: { units: number | null; cache: string | null }[] }
  /** Set by readMappedDemand when it rethrows after the Profound phase started, so the load log still reports it. */
  profoundStats?: ProfoundStats

  constructor(
    readonly source: EvidenceSource,
    readonly code: EvidenceErrorCode,
    readonly status?: number,
    readonly retryAfter?: string | null,
  ) {
    super(`${source} evidence: ${code}${status === undefined ? '' : ` (HTTP ${status})`}`)
    this.name = 'EvidenceError'
  }
}

export function decodeEvidence<T>(source: EvidenceSource, schema: ZodType<T>, payload: unknown): T {
  const parsed = schema.safeParse(payload)
  if (!parsed.success) throw new EvidenceError(source, 'invalid_response')
  return parsed.data
}

export function requireEvidenceKey(source: EvidenceSource, key: string | undefined): string {
  if (!key?.trim()) throw new EvidenceError(source, 'configuration')
  return key.trim()
}

const TIMEOUT_MS = 20_000
const MAX_RESPONSE_BYTES = 1024 * 1024

async function readJson(source: EvidenceSource, response: Response): Promise<unknown> {
  if (!response.body) throw new EvidenceError(source, 'invalid_response')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_RESPONSE_BYTES) {
        void reader.cancel().catch(() => {})
        throw new EvidenceError(source, 'incomplete')
      }
      text += decoder.decode(value, { stream: true })
    }
    try {
      return JSON.parse(text + decoder.decode())
    } catch {
      throw new EvidenceError(source, 'invalid_response')
    }
  } finally {
    reader.releaseLock()
  }
}

/** Server-side transport for bounded evidence lookups. Paid and quota-limited calls get no implicit retry. */
export async function requestEvidence(
  source: 'Profound' | 'Ahrefs',
  url: string | URL,
  init: RequestInit,
  fetcher: typeof fetch,
) {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  try {
    const response = await fetcher(url, { ...init, signal, cache: 'no-store', redirect: 'error' })
    if (!response.ok) {
      void response.body?.cancel().catch(() => {})
      const limited = response.status === 429
      const retryAfter = response.headers.get('retry-after')
      throw new EvidenceError(source, limited ? 'rate_limited' : 'request_failed', response.status,
        limited && retryAfter && /^\d{1,9}$/.test(retryAfter) ? retryAfter : null)
    }
    return { data: await readJson(source, response), headers: response.headers }
  } catch (error) {
    if (error instanceof EvidenceError) throw error
    throw new EvidenceError(source, signal.aborted ? 'timeout' : 'request_failed')
  }
}
