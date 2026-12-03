// lib/organic-social/paid-sentiment/sheet.ts
// Reads a month of paid ad comments from the comment sheet with the app's service account, read-only (spec
// 2026-12-02-paid-ads-sentiment-design.md, 3.2). One deadline covers every request of a read. The sheet id, tab values and
// comments never go into an error message or a log line: errors carry a status code only.
import { GoogleAuth } from 'google-auth-library'
import { cached } from '@/lib/cache'
import type { PaidLayout } from '@/lib/organic-social/social-listening/setting'
import { listTabFor, parseListTab, parsePaidTab, selectMonth } from './comments'
import type { PaidComment, PaidRow } from './types'

export class PaidSheetError extends Error {
  constructor(readonly status: string) { super(`paid sheet read failed: ${status}`); this.name = 'PaidSheetError' }
}

export const SHEET_DEADLINE_MS = 20_000

let auth: GoogleAuth | null = null
function getAuth(): GoogleAuth {
  if (!auth) {
    const raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY
    if (!raw) throw new PaidSheetError('no-key')
    let credentials: Record<string, unknown>
    try { credentials = JSON.parse(Buffer.from(raw, 'base64').toString('utf-8')) } catch { throw new PaidSheetError('bad-key') }
    auth = new GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] })
  }
  return auth
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function neighbours(month: string): string[] {
  const [y, m] = month.split('-').map(Number)
  const key = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  return [key(new Date(Date.UTC(y, m - 2, 1))), month, key(new Date(Date.UTC(y, m, 1)))]
}

async function get(url: string, token: string, signal: AbortSignal): Promise<Response> {
  try {
    return await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal, cache: 'no-store' })
  } catch {
    throw new PaidSheetError(signal.aborted ? 'timeout' : 'network')
  }
}

async function read(sheetId: string, month: string, timeZone: string, signal: AbortSignal, layout: PaidLayout): Promise<{ comments: PaidComment[]; bad: number; tabsRead: string[]; firstAt: string | null; lastAt: string | null }> {
  let token: string | null | undefined
  try { token = await getAuth().getAccessToken() } catch (e) { throw e instanceof PaidSheetError ? e : new PaidSheetError('auth') }
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}`
  const t = await get(`${base}?fields=sheets.properties(title)`, String(token), signal)
  if (!t.ok) throw new PaidSheetError(String(t.status))
  const body = (await t.json().catch(() => null)) as { sheets?: unknown } | null
  if (!isObj(body) || !Array.isArray(body.sheets)) throw new PaidSheetError('malformed')
  const titles = new Set(body.sheets.map((s) => (isObj(s) && isObj(s.properties) ? s.properties.title : undefined)).filter((x): x is string => typeof x === 'string'))
  if (layout === 'monthly-list') {
    const tab = listTabFor(titles, month)
    if (!tab) throw new PaidSheetError('no-tabs')
    const r = await get(`${base}/values/${encodeURIComponent(`'${tab}'!A1:A`)}?valueRenderOption=UNFORMATTED_VALUE`, String(token), signal)
    if (!r.ok) throw new PaidSheetError(String(r.status))
    const v = (await r.json().catch(() => null)) as { values?: unknown } | null
    if (!isObj(v) || (v.values !== undefined && !Array.isArray(v.values))) throw new PaidSheetError('malformed')
    const parsed = parseListTab((v.values as unknown[][] | undefined) ?? [], month)
    if ('missing' in parsed) throw new PaidSheetError(`header:${parsed.missing}`)
    return { comments: parsed.comments, bad: parsed.bad, tabsRead: [tab], firstAt: parsed.firstAt, lastAt: parsed.lastAt }
  }
  const wanted = neighbours(month).filter((tab) => titles.has(tab))
  if (wanted.length === 0) throw new PaidSheetError('no-tabs')
  const rows: PaidRow[] = []
  const tabsRead: string[] = []
  let bad = 0
  for (const tab of wanted) {
    const range = encodeURIComponent(`'${tab}'!A1:AI`)
    const r = await get(`${base}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`, String(token), signal)
    if (r.status === 400) continue // renamed or deleted after the titles were listed: skipped, like a missing neighbour
    if (!r.ok) throw new PaidSheetError(String(r.status))
    const v = (await r.json().catch(() => null)) as { values?: unknown } | null
    if (!isObj(v) || (v.values !== undefined && !Array.isArray(v.values))) throw new PaidSheetError('malformed')
    const parsed = parsePaidTab((v.values as unknown[][] | undefined) ?? [])
    if ('missing' in parsed) throw new PaidSheetError(`header:${parsed.missing}`)
    rows.push(...parsed.rows)
    bad += parsed.bad
    tabsRead.push(tab)
  }
  if (tabsRead.length === 0) throw new PaidSheetError('no-tabs')
  const picked = selectMonth(rows, month, timeZone)
  return { comments: picked.comments, bad: bad + picked.bad, tabsRead, firstAt: picked.firstAt, lastAt: picked.lastAt }
}

/** A month's comments (D5 to D7) from the month tab and its two neighbours, in tab order so the first row of a repeated id
 *  wins. One deadline covers the token, every request and every body. */
export async function readPaidMonth(sheetId: string, month: string, timeZone: string, deadlineMs = SHEET_DEADLINE_MS, layout: PaidLayout = 'engagement'): Promise<{ comments: PaidComment[]; bad: number; tabsRead: string[]; firstAt: string | null; lastAt: string | null }> {
  const ctrl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { ctrl.abort(); reject(new PaidSheetError('timeout')) }, deadlineMs)
  })
  try {
    return await Promise.race([read(sheetId, month, timeZone, ctrl.signal, layout), deadline])
  } finally {
    clearTimeout(timer)
  }
}

async function coverageImpl(sheetId: string, month: string, timeZone: string, layout: PaidLayout = 'engagement'): Promise<{ count: number; firstAt: string | null; lastAt: string | null; tabs: string[] }> {
  const r = await readPaidMonth(sheetId, month, timeZone, undefined, layout)
  return { count: r.comments.length, firstAt: r.firstAt, lastAt: r.lastAt, tabs: r.tabsRead }
}

/** The staff coverage panel's read (spec 4): counts and times only, cached 5 minutes; a failure replays for 30 s. */
// version 2: the layout is an argument (so it is in the key) and the tabs read are returned (spec D23).
export const readPaidCoverage = cached('google-sheets', 'paidCoverage', coverageImpl, { version: '2', ttlSeconds: 300, negativeTtlSeconds: 30 })
