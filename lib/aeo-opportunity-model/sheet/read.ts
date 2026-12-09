import { GoogleAuth } from 'google-auth-library'
import type { SheetGrid } from './structure'

// The only code that talks to Google. Read-only: GETs only, nothing else (spec D3). The hourly check sends two, and the
// parity script (scripts/aeo-model-sheet-parity.mts) one batchGet.

export type SheetReadReason =
  | 'range' | 'auth' | 'no-key' | 'bad-key' | '403' | '404' | 'rate' | 'server' | 'timeout' | 'network' | 'malformed'

/** The message is the reason and nothing else, so no token, key or URL can reach a log through it. */
export class SheetReadError extends Error {
  readonly reason: SheetReadReason
  constructor(reason: SheetReadReason) {
    super(reason)
    this.name = 'SheetReadError'
    this.reason = reason
  }
}

export type ReadDeps = {
  fetch?: typeof fetch
  token?: (signal: AbortSignal) => Promise<string>
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets.readonly']
const TIMEOUT_MS = 15_000
const DEFAULT_RETRY_MS = 2_000
const MAX_RETRY_MS = 5_000
const INPUTS_RANGE = "'Inputs'!A1:E1000"
const GRID_FIELDS =
  'namedRanges(name,range),sheets(properties(title,gridProperties(columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue))))'

let auth: GoogleAuth | null = null
function getAuth(): GoogleAuth {
  if (!auth) {
    const raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY
    if (!raw) throw new SheetReadError('no-key')
    let credentials: Record<string, unknown>
    try { credentials = JSON.parse(Buffer.from(raw, 'base64').toString('utf-8')) } catch { throw new SheetReadError('bad-key') }
    auth = new GoogleAuth({ credentials, scopes: SCOPES })
  }
  return auth
}

async function defaultToken(): Promise<string> {
  let t: string | null | undefined
  try { t = await getAuth().getAccessToken() } catch (e) { throw e instanceof SheetReadError ? e : new SheetReadError('auth') }
  if (!t) throw new SheetReadError('auth')
  return t
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function retryDelay(header: string | null): number {
  const secs = header === null || header.trim() === '' ? NaN : Number(header)
  if (!Number.isFinite(secs) || secs < 0) return DEFAULT_RETRY_MS
  return Math.min(secs, MAX_RETRY_MS / 1000) * 1000
}

function statusError(status: number): SheetReadError {
  if (status === 400) return new SheetReadError('range')
  if (status === 401) return new SheetReadError('auth')
  if (status === 403) return new SheetReadError('403')
  if (status === 404) return new SheetReadError('404')
  if (status === 429) return new SheetReadError('rate')
  return new SheetReadError('server')
}

/** One read under one 15 second deadline covering the token, the request, the retry's sleep and the body. */
async function readJson(url: string, deps: ReadDeps): Promise<unknown> {
  const doFetch = deps.fetch ?? fetch
  const getToken = deps.token ?? defaultToken
  const sleep = deps.sleep ?? defaultSleep
  const now = deps.now ?? Date.now
  const ctrl = new AbortController()
  const { signal } = ctrl
  const started = now()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { ctrl.abort(); reject(new SheetReadError('timeout')) }, TIMEOUT_MS)
  })

  const run = async (): Promise<unknown> => {
    let bearer: string
    try { bearer = await getToken(signal) } catch (e) { throw e instanceof SheetReadError ? e : new SheetReadError(signal.aborted ? 'timeout' : 'auth') }
    for (let attempt = 0; ; attempt++) {
      let res: Response
      try {
        res = await doFetch(url, { method: 'GET', headers: { Authorization: `Bearer ${bearer}` }, signal, cache: 'no-store' })
      } catch {
        throw new SheetReadError(signal.aborted ? 'timeout' : 'network')
      }
      if (res.ok) {
        try { return await res.json() } catch { throw new SheetReadError(signal.aborted ? 'timeout' : 'malformed') }
      }
      const retryable = res.status === 429 || res.status >= 500
      if (!retryable || attempt > 0) throw statusError(res.status)
      const wait = retryDelay(res.headers.get('Retry-After'))
      if (now() - started + wait >= TIMEOUT_MS) throw new SheetReadError('timeout')
      await sleep(wait)
    }
  }

  try {
    return await Promise.race([run(), deadline])
  } finally {
    clearTimeout(timer)
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

async function readInputs(id: string, deps: ReadDeps): Promise<unknown[][]> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(INPUTS_RANGE)}?valueRenderOption=UNFORMATTED_VALUE`
  const body = await readJson(url, deps)
  if (!isObj(body)) throw new SheetReadError('malformed')
  if (body.values === undefined) return []
  if (!Array.isArray(body.values) || !body.values.every(Array.isArray)) throw new SheetReadError('malformed')
  return body.values as unknown[][]
}

async function readGrid(id: string, deps: ReadDeps): Promise<SheetGrid> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=${encodeURIComponent(GRID_FIELDS)}`
  const body = await readJson(url, deps)
  if (!isObj(body) || !Array.isArray(body.sheets)) throw new SheetReadError('malformed')
  return body as SheetGrid
}

/** Both reads start together and both must succeed: partial data is never returned. A `range` error wins over any
 *  other, then the values read's error, then the structure read's. */
export async function readModelSheet(sheetId: string, deps: ReadDeps = {}): Promise<{ inputs: unknown[][]; grid: SheetGrid }> {
  const [inputs, grid] = await Promise.allSettled([readInputs(sheetId, deps), readGrid(sheetId, deps)])
  if (inputs.status === 'fulfilled' && grid.status === 'fulfilled') return { inputs: inputs.value, grid: grid.value }
  const errors = [inputs, grid].flatMap((r) => (r.status === 'rejected' ? [r.reason] : []))
  const range = errors.find((e) => e instanceof SheetReadError && e.reason === 'range')
  throw range ?? errors[0]
}

/** The parity script's read (audit finding 8): the given A1 ranges in one values:batchGet GET, unformatted, under the
 *  same 15 second deadline and retry as the reads above. Each range comes back in order, an empty range as []. */
export async function readValueRanges(sheetId: string, ranges: readonly string[], deps: ReadDeps = {}): Promise<unknown[][][]> {
  const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&')
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet?${query}&valueRenderOption=UNFORMATTED_VALUE`
  const body = await readJson(url, deps)
  if (!isObj(body) || !Array.isArray(body.valueRanges) || body.valueRanges.length !== ranges.length) throw new SheetReadError('malformed')
  return body.valueRanges.map((range: unknown) => {
    if (!isObj(range)) throw new SheetReadError('malformed')
    if (range.values === undefined) return []
    if (!Array.isArray(range.values) || !range.values.every(Array.isArray)) throw new SheetReadError('malformed')
    return range.values as unknown[][]
  })
}
