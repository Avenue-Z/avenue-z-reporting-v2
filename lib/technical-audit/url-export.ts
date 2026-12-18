// Affected-URL export of one Technical Performance issue row: one CSV line per URL per source, or a Note line when a
// source can't give a list. Server only; the reads are injected so this file stays free of db and network code.
// Safety: errors are never written to the CSV or the log; the log names the slug, snapshot id and source only.
import { NOT_INDEXABLE_SUFFIX } from './ahrefs'
import { baseNativeName } from './issues'
import type { TaIssueSource, TaSource } from './types'
import type { ViewIssue } from './view'

export type CsvSource = 'Ahrefs' | 'Screaming Frog' | 'Search Console'
export type CsvLine = { source: CsvSource; sourceIssue: string; url: string; note: string }

export const AHREFS_TRUNCATED_NOTE = 'Stopped at 10,000 URLs'
export const AHREFS_STOPPED_NOTE = 'Stopped early: Ahrefs was slow. Try again.'
export const AHREFS_FAILED_NOTE = 'Ahrefs request failed'
export const AHREFS_NO_PROJECT_NOTE = 'No Ahrefs project is set for this client.'
export const AHREFS_NO_RAW_NOTE = 'No Ahrefs crawl was saved for this snapshot.'
export const AHREFS_NO_ISSUE_NOTE = "This issue wasn't found in the snapshot's Ahrefs crawl."
export const SF_NOT_FOUND_NOTE =
  "No page list saved for this crawl. Turn on Bulk Export > Issues > All in the scheduled crawl's export settings."
export const SF_FAILED_NOTE = 'Screaming Frog page list could not be read'
export const SF_EMPTY_NOTE = "Screaming Frog's page list for this issue is empty"
export const GSC_NOTE = "Search Console doesn't share its page list. Export it from the Search Console report."

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Every `issue_id` in an Ahrefs `site-audit/issues` response whose `name` is `baseName`: the indexable and
 *  `(not indexable)` rows share a name. Rows Ahrefs counted zero URLs for are skipped (nothing to list, and each id
 *  costs a request). `natives`, when given, keeps only the halves whose native name (as parseAhrefsIssues names them)
 *  is in it: the issue map can put the two halves in different rows. A bad shape gives []. */
export function ahrefsIssueIds(raw: unknown, baseName: string, natives?: ReadonlySet<string>): string[] {
  const rows = isRecord(raw) ? raw.issues : undefined
  if (!Array.isArray(rows)) return []
  const ids = new Set<string>()
  for (const row of rows) {
    if (!isRecord(row) || row.name !== baseName || typeof row.issue_id !== 'string') continue
    if (typeof row.crawled === 'number' && row.crawled <= 0) continue
    if (natives && !natives.has(row.is_indexable === false ? `${baseName}${NOT_INDEXABLE_SUFFIX}` : baseName)) continue
    ids.add(row.issue_id)
  }
  return [...ids]
}

const FORMULA_START = /^[=+\-@\t\r]/

/** Quote every cell and double inner quotes; a cell a spreadsheet would run as a formula gets a leading `'`. */
const cell = (v: string) => `"${(FORMULA_START.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`

export function buildUrlCsv(lines: CsvLine[]): string {
  const rows = lines.map((l) => [l.source, l.sourceIssue, l.url, l.note].map(cell).join(','))
  return ['Source,Source issue,URL,Note', ...rows].map((r) => `${r}\r\n`).join('')
}

export interface CollectDeps {
  getRunRaw: (clientId: string, snapshotId: string, source: TaSource) => Promise<Uint8Array | null>
  fetchAhrefsIssueUrls: (
    projectId: string, snapshotDate: string, issueId: string, deadlineMs?: number,
  ) => Promise<{ urls: string[]; truncated: boolean; stopped?: boolean; failed?: boolean }>
  findSfIssueUrls: (runFolderId: string, issueName: string) => Promise<string[] | null>
}

export interface CollectInput {
  slug: string
  clientId: string
  snapshot: { id: string; snapshotDate: string; sfRunFolderId: string | null }
  ahrefsProjectId: string | null
  detail: ViewIssue['detail']
  /** Absolute epoch ms. Once past, no further Ahrefs request starts; the URLs already collected stay. */
  deadlineMs?: number
}

const LABEL: Record<TaIssueSource, CsvSource> = {
  ahrefs: 'Ahrefs', sf: 'Screaming Frog', gsc_indexing: 'Search Console', gsc_cwv: 'Search Console',
}

/** The CSV lines for one issue row, contributor by contributor in the row's detail order. A source that fails or has
 *  no list adds a Note line and the others still export; nothing here throws for a source failure. */
export async function collectIssueUrls(deps: CollectDeps, input: CollectInput): Promise<CsvLine[]> {
  const { slug, clientId, snapshot } = input
  const fail = (source: string) => console.error(`[tech-audit] ${slug} ${snapshot.id} ${source} urls failed`)
  const note = (source: TaIssueSource, sourceIssue: string, text: string): CsvLine =>
    ({ source: LABEL[source], sourceIssue, url: '', note: text })

  // The stored Ahrefs `issues` response, read once for all of the row's Ahrefs contributors.
  let ahrefsRaw: Promise<{ issues: unknown } | 'none' | 'failed'> | undefined
  const readAhrefsRaw = () => (ahrefsRaw ??= deps.getRunRaw(clientId, snapshot.id, 'ahrefs').then(
    (bytes) => {
      if (!bytes) return 'none' as const
      try {
        const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes))
        return { issues: isRecord(parsed) ? parsed.issues : undefined }
      } catch {
        return { issues: undefined }
      }
    },
    () => 'failed' as const,
  ))

  const pastDeadline = () => input.deadlineMs !== undefined && Date.now() > input.deadlineMs
  let stopped = false // Ahrefs ran out of time: one line says so, and no later Ahrefs contributor fetches

  const out: CsvLine[] = []
  const seen = new Set<string>()
  for (const d of input.detail) {
    const name = baseNativeName(d.source, d.nativeName)
    const id = `${d.source}:${name}`
    if (seen.has(id)) continue // an Ahrefs indexable / not-indexable pair is one contributor
    seen.add(id)

    if (d.source === 'ahrefs') {
      if (stopped) continue
      if (!input.ahrefsProjectId) { out.push(note('ahrefs', name, AHREFS_NO_PROJECT_NOTE)); continue }
      const raw = await readAhrefsRaw()
      if (raw === 'failed') { fail('ahrefs'); out.push(note('ahrefs', name, AHREFS_FAILED_NOTE)); continue }
      if (raw === 'none') { out.push(note('ahrefs', name, AHREFS_NO_RAW_NOTE)); continue }
      const natives = new Set(input.detail.filter((x) => x.source === 'ahrefs' && baseNativeName('ahrefs', x.nativeName) === name).map((x) => x.nativeName))
      const ids = ahrefsIssueIds(raw.issues, name, natives)
      if (ids.length === 0) { out.push(note('ahrefs', name, AHREFS_NO_ISSUE_NOTE)); continue }
      const urls = new Set<string>()
      let truncated = false
      let failed = false
      for (const issueId of ids) {
        if (pastDeadline()) { stopped = true; break }
        try {
          const r = await deps.fetchAhrefsIssueUrls(input.ahrefsProjectId, snapshot.snapshotDate, issueId, input.deadlineMs)
          for (const u of r.urls) urls.add(u)
          truncated ||= r.truncated
          failed ||= r.failed === true
          if (r.stopped) { stopped = true; break }
        } catch {
          failed = true
        }
      }
      if (failed) fail('ahrefs')
      for (const url of urls) out.push({ source: 'Ahrefs', sourceIssue: name, url, note: '' })
      if (truncated) out.push(note('ahrefs', name, AHREFS_TRUNCATED_NOTE))
      if (failed) out.push(note('ahrefs', name, AHREFS_FAILED_NOTE))
      if (stopped) out.push(note('ahrefs', name, AHREFS_STOPPED_NOTE))
    } else if (d.source === 'sf') {
      if (!snapshot.sfRunFolderId) { out.push(note('sf', name, SF_NOT_FOUND_NOTE)); continue }
      let urls: string[] | null
      try {
        urls = await deps.findSfIssueUrls(snapshot.sfRunFolderId, name)
      } catch {
        fail('sf')
        out.push(note('sf', name, SF_FAILED_NOTE))
        continue
      }
      if (urls === null) out.push(note('sf', name, SF_NOT_FOUND_NOTE))
      else if (urls.length === 0) out.push(note('sf', name, SF_EMPTY_NOTE))
      else for (const url of urls) out.push({ source: 'Screaming Frog', sourceIssue: name, url, note: '' })
    } else {
      out.push(note(d.source, name, GSC_NOTE))
    }
  }
  return out
}
