// Screaming Frog source: finds each brand's run folders in Drive and parses the Issues Overview export.
// Safety: file contents and tokens never appear in errors; messages use fixed strings and our own column names.
import * as XLSX from 'xlsx'
import { googleToken } from './google'
import type { Parsed, SfResult, SourceIssue } from './types'

const DRIVE = 'https://www.googleapis.com/drive/v3/files'
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly'
const TIMEOUT_MS = 15_000
const MAX_PAGES = 50
const MAX_BYTES = 20 * 1024 * 1024
const FOLDER_MIME = 'application/vnd.google-apps.folder'
const ISSUES_FILE = /^issues_overview.*\.csv$/i

export function parseRunFolderName(name: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})_\d{6}$/.exec(name)
  if (!m) return null
  const date = `${m[1]}-${m[2]}-${m[3]}`
  // Round-trip through Date so 2026-02-31 (which would make ensureSnapshot throw every day) is refused.
  const parsed = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null
  return date
}

async function readCapped(res: Response, signal: AbortSignal): Promise<Uint8Array> {
  const len = Number(res.headers.get('content-length'))
  if (Number.isFinite(len) && len > MAX_BYTES) throw new Error('Drive file too large')
  if (!res.body) return new Uint8Array(0)
  const reader = res.body.getReader()
  const onAbort = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener('abort', onAbort)
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_BYTES) { void reader.cancel().catch(() => undefined); throw new Error('Drive file too large') }
      chunks.push(value)
    }
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
  const out = new Uint8Array(total)
  let off = 0
  for (const c of chunks) { out.set(c, off); off += c.byteLength }
  return out
}

// One deadline covers the request AND the body read; the body is consumed here so nothing can stall after it.
async function driveFetch(url: string, mode: 'json' | 'bytes'): Promise<unknown> {
  let token: string
  try {
    token = await googleToken([SCOPE])
  } catch {
    // Never the raw text: a malformed key's JSON.parse error can echo the key itself.
    throw new Error('Google auth error')
  }
  const ctrl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { ctrl.abort(); reject(new Error('Drive timeout')) }, TIMEOUT_MS)
  })
  const work = (async (): Promise<unknown> => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal })
    if (!res.ok) throw new Error(`Drive ${res.status}`)
    const bytes = await readCapped(res, ctrl.signal)
    if (mode === 'bytes') return bytes
    try { return JSON.parse(new TextDecoder().decode(bytes)) } catch { throw new Error('Drive invalid response') }
  })()
  work.catch(() => undefined) // a late rejection after the deadline must not go unhandled
  try {
    return await Promise.race([work, deadline])
  } catch (e) {
    if (e instanceof Error && (e.message.startsWith('Drive ') )) throw e
    throw new Error(ctrl.signal.aborted ? 'Drive timeout' : 'Drive request failed')
  } finally {
    clearTimeout(timer)
  }
}

interface DriveFile { id: string; name: string }

async function listChildren(parentId: string, extraQuery: string): Promise<DriveFile[]> {
  if (!/^[A-Za-z0-9_-]+$/.test(parentId)) throw new Error('Invalid folder id')
  const out: DriveFile[] = []
  let pageToken: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({
      q: `'${parentId}' in parents and trashed=false${extraQuery}`,
      fields: 'nextPageToken,files(id,name)',
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    })
    if (pageToken) params.set('pageToken', pageToken)
    const body = (await driveFetch(`${DRIVE}?${params}`, 'json')) as { files?: DriveFile[]; nextPageToken?: string } | null
    if (!body || !Array.isArray(body.files)) throw new Error('Drive invalid response')
    out.push(...body.files)
    pageToken = body.nextPageToken
    if (!pageToken) return out
  }
  throw new Error('Drive listing exceeded page limit')
}

export async function listSfRuns(folderId: string): Promise<{ date: string; folderId: string }[]> {
  const files = await listChildren(folderId, ` and mimeType='${FOLDER_MIME}'`)
  const latest = new Map<string, { name: string; folderId: string }>()
  for (const f of files) {
    const date = parseRunFolderName(f.name)
    if (!date) continue
    const cur = latest.get(date)
    if (!cur || f.name > cur.name) latest.set(date, { name: f.name, folderId: f.id })
  }
  return [...latest.entries()]
    .map(([date, v]) => ({ date, folderId: v.folderId }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

export async function fetchIssuesOverview(runFolderId: string): Promise<{ bytes: Uint8Array } | null> {
  const files = await listChildren(runFolderId, ` and mimeType!='${FOLDER_MIME}'`)
  const match = files.filter(f => ISSUES_FILE.test(f.name)).sort((a, b) => (a.name < b.name ? 1 : -1))[0]
  if (!match) return null
  const bytes = (await driveFetch(`${DRIVE}/${encodeURIComponent(match.id)}?alt=media&supportsAllDrives=true`, 'bytes')) as Uint8Array
  return { bytes }
}

/** Lower-case, every run of non-alphanumerics collapsed to `_`, trimmed of `_`. Applied to both an issue name and a
 *  file name (minus `.csv`) so `Response Codes: Internal Client Error (4xx)` matches
 *  `response_codes_internal_client_error_(4xx).csv`. */
export function sfIssueFileStem(issueName: string): string {
  return issueName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}

const CSV_FILE = /\.csv$/i
const MAX_SUBFOLDERS = 20
const HEADER_SCAN_ROWS = 5

/**
 * The page list Screaming Frog's Bulk Export > Issues > All wrote for one issue, read from the run folder or one of
 * its direct subfolders; null when no file matches (the scheduled crawl saves only the Issues Overview by default).
 * UNVERIFIED: Screaming Frog's docs on the per-issue file names could not be fetched, so the match is tolerant (see
 * sfIssueFileStem) and must be checked on the first crawl that saves those files. Top-level files win over
 * subfolders; within a folder, the first name in sort order wins. Only the `Address` column is read.
 */
export async function findSfIssueUrls(runFolderId: string, issueName: string): Promise<string[] | null> {
  const stem = sfIssueFileStem(issueName)
  if (!stem) return null
  const pick = (files: DriveFile[]) => files
    .filter((f) => CSV_FILE.test(f.name) && !ISSUES_FILE.test(f.name) && sfIssueFileStem(f.name.replace(CSV_FILE, '')) === stem)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))[0]
  let match = pick(await listChildren(runFolderId, ` and mimeType!='${FOLDER_MIME}'`))
  if (!match) {
    const folders = (await listChildren(runFolderId, ` and mimeType='${FOLDER_MIME}'`))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .slice(0, MAX_SUBFOLDERS)
    for (const folder of folders) {
      match = pick(await listChildren(folder.id, ` and mimeType!='${FOLDER_MIME}'`))
      if (match) break
    }
  }
  if (!match) return null
  const bytes = (await driveFetch(`${DRIVE}/${encodeURIComponent(match.id)}?alt=media&supportsAllDrives=true`, 'bytes')) as Uint8Array
  return parseSfAddresses(new TextDecoder().decode(bytes))
}

/** The non-empty, de-duplicated values of the `Address` column. The header is looked for in the first few rows, in
 *  case the export puts a title line above it. */
function parseSfAddresses(csv: string): string[] {
  let rows: unknown[][]
  try {
    // raw: no number/date coercion of cell text.
    const wb = XLSX.read(csv.replace(/^﻿/, ''), { type: 'string', raw: true })
    const sheet = wb.Sheets[wb.SheetNames[0]]
    rows = sheet ? XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, blankrows: false, defval: '' }) : []
  } catch {
    throw new Error('Unreadable file')
  }
  const headerAt = rows.slice(0, HEADER_SCAN_ROWS).findIndex((r) => r.some((c) => String(c).trim() === 'Address'))
  if (headerAt < 0) throw new Error("Missing column 'Address'")
  const col = rows[headerAt].findIndex((c) => String(c).trim() === 'Address')
  const out = new Set<string>()
  for (const row of rows.slice(headerAt + 1)) {
    const v = String(row[col] ?? '').trim()
    if (v) out.add(v)
  }
  return [...out]
}

const REQUIRED = ['Issue Name', 'Issue Type', 'Issue Priority', 'URLs'] as const
type Bucket = 'issue' | 'warning' | 'opportunity'
const BUCKETS: Record<string, Bucket> = { issue: 'issue', warning: 'warning', opportunity: 'opportunity' }

export function parseSfIssuesOverview(csv: string, crawlDate: string): Parsed<SfResult> {
  const text = csv.replace(/^﻿/, '')
  let rows: unknown[][]
  try {
    const wb = XLSX.read(text, { type: 'string' })
    const sheet = wb.Sheets[wb.SheetNames[0]]
    if (!sheet) return { ok: false, reason: 'Empty file' }
    rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, blankrows: false, defval: '' })
  } catch {
    return { ok: false, reason: 'Unreadable file' }
  }
  const header = (rows[0] ?? []).map(h => String(h).trim())
  const idx: Record<string, number> = {}
  for (const col of REQUIRED) {
    const i = header.indexOf(col)
    if (i < 0) return { ok: false, reason: `Missing column '${col}'` }
    idx[col] = i
  }
  const issueTypes = { issue: 0, warning: 0, opportunity: 0 }
  const urls = { issue: 0, warning: 0, opportunity: 0 }
  const issues: SourceIssue[] = []
  for (const row of rows.slice(1)) {
    const type = BUCKETS[String(row[idx['Issue Type']] ?? '').trim().toLowerCase()]
    if (!type) continue
    const raw = row[idx['URLs']]
    const n = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(/,/g, '').trim())
    if (String(raw ?? '').trim() === '' || !Number.isFinite(n) || n < 0) {
      return { ok: false, reason: "Non-numeric value in column 'URLs'" }
    }
    issueTypes[type] += 1
    urls[type] += n
    issues.push({
      source: 'sf',
      nativeName: String(row[idx['Issue Name']] ?? '').trim(),
      nativeSeverity: String(row[idx['Issue Priority']] ?? '').trim(),
      urlCount: n,
    })
  }
  if (rows.length > 1 && issues.length === 0) return { ok: false, reason: "No recognised 'Issue Type' values" }
  return { ok: true, value: { crawlDate, issueTypes, urls, issues } }
}
