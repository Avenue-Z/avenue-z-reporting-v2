// The team's YTD sheet (spec docs/superpowers/specs/2026-10-01-ytd-from-sheet-design.md): the per-year config, one
// read-only read per tab, and a strict parse. The sheet id, the tab and every value stay out of log lines and thrown
// messages: cached() memoizes and logs error messages (lib/cache.ts).
import { GoogleAuth } from 'google-auth-library'
import { cached } from '@/lib/cache'
import type { DashChannel } from './metrics'

export type YtdCell = { kind: 'number'; value: number } | { kind: 'na' | 'blank' | 'invalid' }
export type YtdTab = { followers: Partial<Record<DashChannel, YtdCell[]>>; views: Partial<Record<DashChannel, YtdCell[]>> }
export type YtdSheetEntry = { sheetId: string; tab: string }

export class YtdSheetLayoutError extends Error {
  constructor(readonly missing: string) { super(`ytd sheet layout not found: ${missing}`); this.name = 'YtdSheetLayoutError' }
}
export class YtdSheetReadError extends Error {
  constructor(readonly status: string) { super(`ytd sheet read failed: ${status}`); this.name = 'YtdSheetReadError' }
}

export const SHEET_ID = /^[A-Za-z0-9_-]{20,100}$/
const NUMBER = /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const HEADERS: Record<string, DashChannel> = { instagram: 'INSTAGRAM', facebook: 'FACEBOOK', linkedin: 'LINKEDIN', tiktok: 'TIKTOK', x: 'TWITTER', twitter: 'TWITTER' }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const firstCell = (row: unknown) => String((Array.isArray(row) ? row[0] : '') ?? '').trim()

/** The valid entry for the year on screen; 'none' when nothing is set for it; 'invalid' when something is set but
 *  unusable (the part warns once and draws version 1). */
export function ytdSheetFor(value: unknown, year: string): { kind: 'ok'; entry: YtdSheetEntry } | { kind: 'none' } | { kind: 'invalid' } {
  if (value === undefined) return { kind: 'none' }
  if (!isObj(value)) return { kind: 'invalid' }
  if (!Object.prototype.hasOwnProperty.call(value, year)) return { kind: 'none' }
  const e = value[year]
  if (!isObj(e) || typeof e.sheetId !== 'string' || !SHEET_ID.test(e.sheetId) || typeof e.tab !== 'string') return { kind: 'invalid' }
  const tab = e.tab.trim()
  if (tab.length === 0 || tab.length > 100) return { kind: 'invalid' }
  return { kind: 'ok', entry: { sheetId: e.sheetId, tab } }
}

export function classifyCell(raw: unknown): YtdCell {
  if (raw === undefined || raw === null) return { kind: 'blank' }
  const s = String(raw).trim()
  if (s === '') return { kind: 'blank' }
  if (/^n\/a$/i.test(s)) return { kind: 'na' }
  if (NUMBER.test(s)) return { kind: 'number', value: Number(s.replace(/,/g, '')) }
  return { kind: 'invalid' }
}

function block(grid: unknown[][], title: RegExp, name: 'followers' | 'views'): Partial<Record<DashChannel, YtdCell[]>> {
  const at = grid.findIndex((r) => title.test(firstCell(r)))
  if (at < 0) throw new YtdSheetLayoutError(`${name} title`)
  const header = Array.isArray(grid[at + 1]) ? grid[at + 1] : []
  const cols = new Map<DashChannel, number>()
  header.forEach((h, i) => {
    const ch = HEADERS[String(h ?? '').trim().toLowerCase()]
    if (ch && !cols.has(ch)) cols.set(ch, i)
  })
  if (cols.size === 0) throw new YtdSheetLayoutError(`${name} header`)
  const rows = MONTHS.map((m, i) => {
    const r = grid[at + 2 + i]
    if (!Array.isArray(r) || firstCell(r).toLowerCase() !== m) throw new YtdSheetLayoutError(`${name} ${m}`)
    return r
  })
  const out: Partial<Record<DashChannel, YtdCell[]>> = {}
  for (const [ch, i] of cols) out[ch] = rows.map((r) => classifyCell(r[i]))
  return out
}

export function parseYtdGrid(grid: unknown[][]): YtdTab {
  return { followers: block(grid, /^follower growth$/i, 'followers'), views: block(grid, /^views$/i, 'views') }
}

export function rangeFor(tab: string): string {
  return encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A1:Z40`)
}

let auth: GoogleAuth | null = null
function getAuth(): GoogleAuth {
  if (!auth) {
    const raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY
    if (!raw) throw new YtdSheetReadError('no-key')
    let credentials: Record<string, unknown>
    try { credentials = JSON.parse(Buffer.from(raw, 'base64').toString('utf-8')) } catch { throw new YtdSheetReadError('bad-key') }
    auth = new GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] })
  }
  return auth
}

const TIMEOUT_MS = 10_000

/** One read under one 10 second deadline that covers the token, the request and the body: a stall anywhere ends as
 *  a 'timeout' rather than holding the block's Suspense boundary open (lib/cache.ts, NEGATIVE CACHING). */
export async function readYtdTabImpl(sheetId: string, tab: string): Promise<unknown[][]> {
  return underDeadline((signal) => withRetry((s) => read(sheetId, tab, s), signal, 'tab'))
}

/** Statuses Google gives for a passing failure (spec docs/superpowers/specs/2026-12-08-sheets-read-retry-design.md, R1).
 *  Everything else (400 'gone', 401/403/404, malformed, auth, timeout, the key errors) is final on the first attempt. */
const RETRYABLE = new Set(['429', '500', '502', '503', '504', 'network'])
const RETRY_WAIT_MS = 1000

/** One retry after 1 s, inside the caller's deadline: when the deadline aborts, the wait ends and no second request
 *  starts (R4, R5). The log line carries the reader and the status only, never the sheet id or the tab (R7). */
async function withRetry<T>(attempt: (signal: AbortSignal) => Promise<T>, signal: AbortSignal, reader: 'tab' | 'titles'): Promise<T> {
  try {
    return await attempt(signal)
  } catch (e) {
    if (!(e instanceof YtdSheetReadError) || !RETRYABLE.has(e.status) || signal.aborted) throw e
    console.warn(`[organic-social] google sheet read retry reader=${reader} status=${e.status}`)
    await abortableWait(RETRY_WAIT_MS, signal)
    if (signal.aborted) throw new YtdSheetReadError('timeout')
    return attempt(signal)
  }
}

function abortableWait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve() }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done, { once: true })
  })
}

async function underDeadline<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { ctrl.abort(); reject(new YtdSheetReadError('timeout')) }, TIMEOUT_MS)
  })
  try {
    return await Promise.race([run(ctrl.signal), deadline])
  } finally {
    clearTimeout(timer)
  }
}

async function read(sheetId: string, tab: string, signal: AbortSignal): Promise<unknown[][]> {
  let token: string | null | undefined
  try { token = await getAuth().getAccessToken() } catch (e) { throw e instanceof YtdSheetReadError ? e : new YtdSheetReadError('auth') }
  let res: Response
  try {
    res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${rangeFor(tab)}`, {
      headers: { Authorization: `Bearer ${token}` }, signal, cache: 'no-store',
    })
  } catch {
    throw new YtdSheetReadError(signal.aborted ? 'timeout' : 'network')
  }
  if (!res.ok) throw new YtdSheetReadError(String(res.status))
  const body = (await res.json().catch(() => null)) as { values?: unknown } | null
  if (!isObj(body) || (body.values !== undefined && !Array.isArray(body.values))) throw new YtdSheetReadError('malformed')
  return (body.values as unknown[][] | undefined) ?? []
}

/** Reads of one tab that overlap share one request (the tiles and the YTD block can start the same read in one render
 *  on a cold cache). The entry lives only while the read is in flight, so the hourly cache and the failure replay in
 *  cached() are untouched, and every caller still passes through cached() for its own health and PERF record. The
 *  read's deadline and abort belong to the read, so one caller can never cancel another's. */
const inFlight = new Map<string, Promise<unknown[][]>>()
function readYtdTabShared(sheetId: string, tab: string): Promise<unknown[][]> {
  const key = JSON.stringify([sheetId, tab])
  const pending = inFlight.get(key)
  if (pending) return pending
  const read = readYtdTabImpl(sheetId, tab)
  inFlight.set(key, read)
  // The cleanup chain swallows the rejection it sees, so it can never be unhandled; callers get `read` itself.
  read.then(() => inFlight.delete(key), () => inFlight.delete(key))
  return read
}

/** At most one read per tab an hour; a failure is replayed for 30 seconds rather than re-asked on every render. */
export const readYtdTab = cached('google-sheets', 'ytdTab', readYtdTabShared, {
  version: '1', ttlSeconds: 3600, negativeTtlSeconds: 30, healthCritical: true,
})

/** The sheet's tab titles, raw (KPI month tabs, spec 2026-11-11-kpi-tab-by-month-design.md): one read-only request for the
 *  titles only, under the same 10 second deadline, the same statuses and the same 'malformed' rule as the tab read. */
export async function readSheetTabTitlesImpl(sheetId: string): Promise<string[]> {
  return underDeadline((signal) => withRetry((s) => titles(sheetId, s), signal, 'titles'))
}

async function titles(sheetId: string, signal: AbortSignal): Promise<string[]> {
  let token: string | null | undefined
  try { token = await getAuth().getAccessToken() } catch (e) { throw e instanceof YtdSheetReadError ? e : new YtdSheetReadError('auth') }
  let res: Response
  try {
    res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties(title)`, {
      headers: { Authorization: `Bearer ${token}` }, signal, cache: 'no-store',
    })
  } catch {
    throw new YtdSheetReadError(signal.aborted ? 'timeout' : 'network')
  }
  if (!res.ok) throw new YtdSheetReadError(String(res.status))
  const body = (await res.json().catch(() => null)) as { sheets?: unknown } | null
  if (!isObj(body) || !Array.isArray(body.sheets)) throw new YtdSheetReadError('malformed')
  return body.sheets.map((sheet) => {
    const title = isObj(sheet) && isObj(sheet.properties) ? sheet.properties.title : undefined
    if (typeof title !== 'string') throw new YtdSheetReadError('malformed')
    return title
  })
}

/** At most one titles read per sheet every 5 minutes, so a new or renamed tab shows soon; a failure replays for 30 s. */
export const readSheetTabTitles = cached('google-sheets', 'sheetTabTitles', readSheetTabTitlesImpl, {
  version: '1', ttlSeconds: 300, negativeTtlSeconds: 30, healthCritical: true,
})

/** A KPI month tab's cells, or 'gone' when Google answers 400 for it: the tab was renamed or deleted after the titles were
 *  listed (the titles are cached for minutes). Here that is an answer, not a failure, so cached() records a healthy fetch
 *  and the health beacon never reads a renamed tab as an outage (Paul, #445 review, #447). Any other failure still throws
 *  and still counts. */
export async function readMonthTabImpl(sheetId: string, tab: string): Promise<unknown[][] | 'gone'> {
  try {
    return await readYtdTabImpl(sheetId, tab)
  } catch (e) {
    if (e instanceof YtdSheetReadError && e.status === '400') return 'gone'
    throw e
  }
}

/** Month tabs are cached 5 minutes, not the YTD reader's hour, so a tab the team copies and then relabels shows within
 *  about 5 minutes (Paul's #445 staging note); the YTD graphs keep readYtdTab and its hour. */
export const readMonthTab = cached('google-sheets', 'kpiMonthTab', readMonthTabImpl, {
  version: '1', ttlSeconds: 300, negativeTtlSeconds: 30, healthCritical: true,
})

/** The KPI start tab (spec docs/superpowers/specs/2026-11-19-kpi-starting-point-design.md, item 3): the same read as a
 *  month tab (readMonthTabImpl, :183-190; A1:Z40; a 400 is 'gone'), its own key. healthCritical false: the start figures
 *  are a garnish beside the rings, so a failed read is logged by the part but never turns the page `down`
 *  (lib/cache.ts:162, :191). */
export const readKpiStartTab = cached('google-sheets', 'kpiStartTab', readMonthTabImpl, {
  version: '1', ttlSeconds: 300, negativeTtlSeconds: 30, healthCritical: false,
})
