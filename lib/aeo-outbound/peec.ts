// Peec Customer API client for the AEO Outbound Snapshot. Ported from AIVx (aivx-reports@ff18697
// lib/peec-client.ts:17-139 and agent/peec_api_export.py:106-198) with the retry numbers tightened
// to fit the 270s generation deadline (spec §7a). The key never reaches a message.
import type { PeecErrorCode } from './error-codes'
const BASE = 'https://api.peec.ai/customer/v1'
const MAX_ATTEMPTS = 3
const RETRY_MAX_SECONDS = 20
const CALL_TIMEOUT_MS = 45_000
const TRANSIENT_RETRY_DELAY_MS = 1000
const TRANSIENT_RETRY_MIN_LEFT_MS = 6000
export const MAX_ENDPOINT_ROWS = 250_000

export class PeecError extends Error {
  /** True only for an exhausted time budget: the deadline passed or a call timed out. */
  readonly timeout: boolean
  /** True only for the MAX_ENDPOINT_ROWS cap, never for a repeated row or an HTTP error. */
  readonly rowCap: boolean
  /** Why, for the UI (spec v1.1 §7). Null for an HTTP or transport failure. */
  readonly code: PeecErrorCode | null
  constructor(message: string, timeout = false, rowCap = false, code: PeecErrorCode | null = null) {
    super(message)
    this.name = 'PeecError'
    this.timeout = timeout
    this.rowCap = rowCap
    this.code = code
  }
}

/** The overall deadline is spent: reached before a call started, or it capped the timer that fired
 *  (spec 18.3). A subclass rather than a constructor flag, so PeecError's arguments keep their positions. */
export class PeecDeadlineError extends PeecError {
  constructor(message: string) {
    super(message, true)
    this.name = 'PeecError'
  }
}

/** Any timeout: the deadline or a per-call timer. A required call reports either as a timeout. */
export const isPeecTimeout = (e: unknown): boolean => e instanceof PeecError && e.timeout
export const isPeecRowCap = (e: unknown): boolean => e instanceof PeecError && e.rowCap
/** A Peec field broke its enforced contract (lib/aeo-outbound/contracts.ts). Never downgraded to a warning. */
export const isPeecContractViolation = (e: unknown): boolean => e instanceof PeecError && e.code === 'contract_violation'

/** Only a spent deadline. Optional calls rethrow this and turn a per-call timeout into a warning. */
export const isPeecDeadline = (e: unknown): boolean => e instanceof PeecDeadlineError

export interface PeecClientOptions {
  fetch?: typeof globalThis.fetch
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  /** Epoch ms after which no call may start and no retry may wait. */
  deadline?: number
  /** Row cap per endpoint; tests lower it. */
  maxRows?: number
}
type Params = Record<string, string | number>

export function retryDelayMs(header: string | null): number {
  const raw = Number.parseInt(header ?? '', 10)
  const seconds = Number.isFinite(raw) ? raw : RETRY_MAX_SECONDS
  return Math.min(Math.max(seconds, 0), RETRY_MAX_SECONDS) * 1000
}

/** The API returns {data: [...]} or a bare array. */
export function rowsOf<T>(payload: unknown): T[] {
  const d = (payload as { data?: unknown } | null)?.data ?? payload
  return Array.isArray(d) ? (d as T[]) : []
}

export class PeecClient {
  private readonly fetchImpl: typeof globalThis.fetch
  private readonly sleep: (ms: number) => Promise<void>
  private readonly now: () => number
  private readonly deadline: number
  private readonly maxRows: number

  constructor(private readonly key: string, opts: PeecClientOptions = {}) {
    if (!key) throw new PeecError('PEEC_AI_CUSTOMER_TOKEN is not set')
    // Bound so a browser-style fetch never throws "Illegal invocation" when called as a method.
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis)
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.now = opts.now ?? Date.now
    this.deadline = opts.deadline ?? Number.POSITIVE_INFINITY
    this.maxRows = opts.maxRows ?? MAX_ENDPOINT_ROWS
  }

  /** A client for one optional call: the same key, transport and clock, a deadline at the earlier of `budgetMs` from now
   *  and this client's, and its own row cap, so the call can never spend the time or rows the rest of the pull needs
   *  (Paul, #431 review). */
  limited(budgetMs: number, maxRows: number): PeecClient {
    return new PeecClient(this.key, { fetch: this.fetchImpl, sleep: this.sleep, now: this.now, deadline: Math.min(this.deadline, this.now() + budgetMs), maxRows })
  }

  /** True once this client's deadline has passed: a limited client's caller uses it to tell its own budget running out
   *  from the parent's. */
  deadlinePassed(): boolean {
    return this.now() >= this.deadline
  }

  /** split/join so every occurrence goes (aivx lib/peec-client.ts:91-93). */
  private scrub(text: string): string {
    return (text ?? '').split(this.key).join('<redacted>')
  }

  async call(method: 'GET' | 'POST', path: string, opts: { params?: Params; body?: unknown } = {}): Promise<unknown> {
    const url = new URL(BASE + path)
    for (const [k, v] of Object.entries(opts.params ?? {})) url.searchParams.set(k, String(v))
    let transientUsed = false // at most one blip retry per call, separate from the 429 counter
    let rateAttempts = 0 // 429 attempts, counted apart from the transient retry
    for (;;) {
      const left = this.deadline - this.now()
      if (left <= 0) throw new PeecDeadlineError(`[PEEC API] ${path}: deadline reached`)
      const timeoutMs = Math.min(CALL_TIMEOUT_MS, left)
      // When the deadline caps this attempt's timer, the timer firing means the budget is spent.
      const capped = left <= CALL_TIMEOUT_MS
      const controller = new AbortController()
      const timeoutErr = () => {
        const message = `[PEEC API] ${path}: timed out after ${timeoutMs}ms`
        return capped ? new PeecDeadlineError(message) : new PeecError(message, true)
      }
      // Rejects when the timeout fires. Racing every await against it means a stalled body fails
      // even if the fetch implementation ignores the signal.
      const aborted = new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(timeoutErr()), { once: true })
      })
      const guard = <T>(p: Promise<T>): Promise<T> => Promise.race([p, aborted])
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      let retryWait: number | null = null
      let value: unknown
      // One retry for a network failure, a 5xx or a body read that broke, only with time to spare.
      const takeTransient = (kind: string): boolean => {
        if (transientUsed || this.deadline - this.now() <= TRANSIENT_RETRY_MIN_LEFT_MS) return false
        transientUsed = true
        console.warn(`[PEEC API] ${path}: retrying once after ${kind}`)
        retryWait = TRANSIENT_RETRY_DELAY_MS
        return true
      }
      try {
        let res: Response | null = null
        try {
          res = await guard(this.fetchImpl(url.toString(), {
            method,
            headers: { 'x-api-key': this.key, 'Content-Type': 'application/json' },
            body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
            signal: controller.signal,
            cache: 'no-store',
          }))
        } catch (e) {
          if (e instanceof PeecError) throw e
          const err = e as Error
          if (err?.name === 'AbortError') throw timeoutErr()
          if (!takeTransient('a network failure')) {
            throw new PeecError(`[PEEC API] ${path}: request failed (${this.scrub(err?.message ?? String(e)).slice(0, 200)})`)
          }
        }
        if (res === null) {
          // Network failure, retry already scheduled.
        } else if (res.status === 429) {
          rateAttempts++
          if (rateAttempts >= MAX_ATTEMPTS) throw new PeecError(`[PEEC API] ${path}: rate limited after ${MAX_ATTEMPTS} attempts`)
          const wait = retryDelayMs(res.headers.get('X-RateLimit-Reset'))
          if (wait >= this.deadline - this.now()) throw new PeecError(`[PEEC API] ${path}: rate limited, and waiting would pass the deadline`)
          retryWait = wait
        } else if (res.status >= 500 && takeTransient(`HTTP ${res.status}`)) {
          // Release the connection without waiting: a cancel that never settles must not hang the call.
          try { void res.body?.cancel().catch(() => {}) } catch { /* ignored */ }
        } else if (res.status >= 400) {
          const body = await guard(res.text()).catch((e: unknown) => {
            if (e instanceof PeecError) throw e
            if (controller.signal.aborted) throw timeoutErr()
            return ''
          })
          throw new PeecError(`[PEEC API] ${path}: HTTP ${res.status} (${this.scrub(body).slice(0, 200)})`)
        } else {
          value = await guard(res.json()).catch((e: unknown) => {
            if (e instanceof PeecError) throw e
            if (controller.signal.aborted) throw timeoutErr()
            if (!(e instanceof SyntaxError) && takeTransient('a broken response body')) return undefined
            throw new PeecError(`[PEEC API] ${path}: response was not JSON`)
          })
        }
      } finally {
        clearTimeout(timer)
      }
      if (retryWait !== null) {
        await this.sleep(retryWait)
        continue
      }
      return value
    }
  }

  /** Every row of a list (GET) or report (POST): limit/offset, stop on the first EMPTY page, abort when a
   *  natural key repeats, within a page or across pages, abort past MAX_ENDPOINT_ROWS (aivx peec_api_export.py:106-198). */
  async all<T>(
    method: 'GET' | 'POST',
    path: string,
    base: Record<string, unknown>,
    naturalKey: (row: T) => string | null | undefined,
    limit: number,
    decodePage: (payload: unknown) => T[] = rowsOf<T>,
  ): Promise<T[]> {
    const rows: T[] = []
    const seen = new Set<string>()
    for (;;) {
      const payload = method === 'GET'
        ? await this.call('GET', path, { params: { ...(base as Params), limit, offset: rows.length } })
        : await this.call('POST', path, { body: { ...base, limit, offset: rows.length } })
      const page = decodePage(payload)
      if (page.length === 0) return rows
      for (const row of page) {
        const k = naturalKey(row)
        // A row with no key is not a repeat: the caller's contract names the missing field (Paul, #388 review).
        if (k == null) continue
        if (seen.has(k)) {
          throw new PeecError(`[PEEC API] ${path}: the page at offset ${rows.length} repeats a row (${k}), so the data has a duplicate or missing rows`)
        }
        seen.add(k)
      }
      rows.push(...page)
      if (rows.length > this.maxRows) throw new PeecError(`[PEEC API] ${path}: more than ${this.maxRows} rows, stopping`, false, true)
    }
  }
}

export function peecFromEnv(opts: PeecClientOptions = {}): PeecClient {
  return new PeecClient(process.env.PEEC_AI_CUSTOMER_TOKEN ?? '', opts)
}
