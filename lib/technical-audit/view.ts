import { getClientBySlug, getCommentaryForViewPrefix } from '@/lib/db/queries'
import { mapWithConcurrency } from '@/lib/concurrency'
import { recordFetch } from '@/lib/health/collector'
import type { SnapshotCommentary } from './checklist'
import { KPI_DEFS, kpiValue, toViewMetrics } from './kpis'
import type { KpiKey, ViewMetrics } from './kpis'
import { getOverrides, getSnapshotBundle, getSnapshots } from './store'
import type { IssueRow, OverrideRow, RunRow, SnapshotRow } from './store'
import { loadIssueMap } from './issue-map'
import { makeIssueLookup, mergeIssues, resolveOverrideKey, type IssueLookup, type IssueMap, type MergedIssue } from './issues'
import type { SourceIssue, TaIssueSource } from './types'

export type Viewer = 'team' | 'client'
export type ViewRun = { source: RunRow['source']; status: RunRow['status']; lastError?: string | null }
/** Client-safe snapshot projection: no staff names, no row timestamps. publishedBy/publishedAt are team only. */
export type ViewSnapshot = {
  id: string
  snapshotDate: string
  status: 'draft' | 'published'
  sfCrawlDate: string | null
  ahrefsCrawlDate: string | null
  gscExportDate: string | null
  crawlSettingsChanged: boolean
  publishedBy?: string | null
  publishedAt?: Date | null
}
/** Client-safe issue projection. `noteBy`/`noteAt` (staff email, timestamp) are team only. */
export type ViewIssue = Pick<MergedIssue, 'key' | 'name' | 'severity' | 'urls' | 'sources' | 'detail' | 'needsMapping'> & {
  hidden: boolean
  note: string | null
  noteBy?: string
  noteAt?: string
}
/** The override keys of one issue row, built on the server for the staff actions (rowOverrideKeys). */
export type RowOverrideKeys = {
  /** Every key this row's override may be stored under (canonical, each contributor's `source:native`, every name the
   *  map sends to this key, and every stored key that resolves here); Hide/Unhide writes all of them so no later
   *  issue-map change or change of reporting tool can bring a hidden row back. */
  hideKeys: string[]
  /** The `issueKey` of the override row whose note is in effect (or the row key when none), so note edits hit it. */
  overrideKey: string
}
export type SeriesPoint = { date: string; value: number | null }

export interface TechAuditView {
  snapshots: { id: string; date: string; status: 'draft' | 'published' }[]
  selected: ViewSnapshot
  previous: ViewSnapshot | null
  metrics: ViewMetrics | null
  prevMetrics: ViewMetrics | null
  series: Record<KpiKey, SeriesPoint[]>
  runs: ViewRun[]
  /** Ranked merged issues of the selected snapshot. A client never gets hidden rows or note authorship. */
  issues: ViewIssue[]
  /** Newest snapshot date when it is more than STALE_DAYS old; team viewers only. */
  staleSince: string | null
  crawlSettingsChanged: boolean
  /** Commentary state of the selected snapshot, for the publish checklist; team viewers only. Undefined for clients, and
   *  when it could not be read. */
  commentary?: SnapshotCommentary
}

const STALE_DAYS = 35
/** Most recent published snapshots (plus a selected draft) feeding the sparklines and trend chart. */
const SERIES_WINDOW = 24
const BUNDLE_CONCURRENCY = 4
const DAY_MS = 86_400_000

const asStatus = (v: string): 'draft' | 'published' => (v === 'published' ? 'published' : 'draft')

function toViewSnapshot(s: SnapshotRow, viewer: Viewer): ViewSnapshot {
  const base: ViewSnapshot = {
    id: s.id, snapshotDate: s.snapshotDate, status: asStatus(s.status), sfCrawlDate: s.sfCrawlDate,
    ahrefsCrawlDate: s.ahrefsCrawlDate, gscExportDate: s.gscExportDate, crawlSettingsChanged: s.crawlSettingsChanged,
  }
  return viewer === 'team' ? { ...base, publishedBy: s.publishedBy, publishedAt: s.publishedAt } : base
}

const isIssueSource = (v: string): v is TaIssueSource => v === 'ahrefs' || v === 'sf' || v === 'gsc_indexing' || v === 'gsc_cwv'

/** Keys grouped by the row key each belongs to under the current map (resolveOverrideKey). */
function byOwner(keys: Iterable<string>, lookup: IssueLookup): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const k of keys) {
    const owner = resolveOverrideKey(k, lookup)
    const list = out.get(owner)
    if (list) list.push(k)
    else out.set(owner, [k])
  }
  return out
}

/** True when `a`'s note is newer than `b`'s: by note time, then by row time. */
function newerNote(a: OverrideRow, b: OverrideRow): boolean {
  const at = a.noteAt?.getTime() ?? -Infinity
  const bt = b.noteAt?.getTime() ?? -Infinity
  return at !== bt ? at > bt : a.updatedAt.getTime() > b.updatedAt.getTime()
}

/** One row's override state under the current map: its keys, whether any of them is hidden, and the note in effect. */
type RowOverrides = RowOverrideKeys & { hidden: boolean; noteRow: OverrideRow | undefined }

/** Resolves each merged row's overrides. The page and the staff actions both use it, so the keys an action writes are
 *  exactly the keys the page reads. */
function rowOverrides(overrides: OverrideRow[], map: IssueMap): (m: MergedIssue) => RowOverrides {
  const byKey = new Map(overrides.map((o) => [o.issueKey, o]))
  const lookup = makeIssueLookup(map)
  const storedByRow = byOwner(byKey.keys(), lookup)
  const mapNamesByRow = byOwner(map.keys(), lookup)
  return (m) => {
    // An override may sit under the canonical key or under any `source:native` key (saved while the row was unmapped
    // or mapped differently). Each stored key belongs to the one row the current map sends it to, whichever tools
    // report the issue this month, so within one snapshot a key belongs to exactly one row. Hidden if ANY of them is
    // hidden. hideKeys also lists every name the map sends here (a Hide then covers months other tools report) and
    // every stored key that resolves here (an Unhide then clears every row that can hide this one).
    // The note is the newest one among them (a hide-only row never shadows it; a tie keeps the canonical row's). A note
    // save clears the others' notes in the same write, so clearing the note in effect never brings an older one back.
    const hideKeys = [...new Set([
      m.key, ...m.detail.map((d) => `${d.source}:${d.nativeName}`), ...(mapNamesByRow.get(m.key) ?? []), ...(storedByRow.get(m.key) ?? []),
    ])]
    const candidates = hideKeys.flatMap((k) => byKey.get(k) ?? [])
    const hidden = candidates.some((c) => c.hidden)
    const noteRow = candidates.filter((c) => c.note).reduce<OverrideRow | undefined>((best, c) => (!best || newerNote(c, best) ? c : best), undefined)
    return { hideKeys, overrideKey: noteRow?.issueKey ?? m.key, hidden, noteRow }
  }
}

function toViewIssues(rows: SourceIssue[], overrides: OverrideRow[], map: IssueMap, viewer: Viewer): ViewIssue[] {
  const overridesOf = rowOverrides(overrides, map)
  return mergeIssues(rows, map).flatMap((m): ViewIssue[] => {
    const { hidden, noteRow: o } = overridesOf(m)
    if (viewer === 'client' && hidden) return []
    const base: ViewIssue = {
      key: m.key, name: m.name, severity: m.severity, urls: m.urls, sources: m.sources, detail: m.detail,
      needsMapping: m.needsMapping, hidden, note: o?.note ?? null,
    }
    if (viewer !== 'team') return [base]
    return [{ ...base, ...(o?.note ? { noteBy: o.noteBy ?? undefined, noteAt: o.noteAt?.toISOString() } : {}) }]
  })
}

/** A snapshot's stored issue rows as merge input; a row with an unknown source is left out. */
function toSourceIssues(issues: IssueRow[]): SourceIssue[] {
  return issues.flatMap((i): SourceIssue[] => {
    if (!isIssueSource(i.source)) return []
    return [{
      source: i.source, nativeName: i.nativeIssueName, nativeSeverity: i.nativeSeverity, urlCount: i.urlCount,
      ...(i.device === 'mobile' || i.device === 'desktop' ? { device: i.device } : {}),
    }]
  })
}

/** The override keys of the row whose key is `rowKey` in one of this client's snapshots, built the way the page builds
 *  them, so a staff action never has to trust a key list from the browser. Null when the snapshot is not this
 *  client's or has no such row. */
export async function rowOverrideKeys(clientId: string, snapshotId: string, rowKey: string): Promise<RowOverrideKeys | null> {
  const bundle = await getSnapshotBundle(clientId, snapshotId)
  if (!bundle) return null
  const [overrides, issueMap] = await Promise.all([getOverrides(clientId), loadIssueMap()])
  const row = mergeIssues(toSourceIssues(bundle.issues), issueMap).find((m) => m.key === rowKey)
  if (!row) return null
  const { hideKeys, overrideKey } = rowOverrides(overrides, issueMap)(row)
  return { hideKeys, overrideKey }
}

/** What the URL export needs of one row: its contributors (`detail`) and the snapshot's date and Screaming Frog run
 *  folder. Null when the snapshot is not this client's or has no such row, same as rowOverrideKeys. */
export async function rowExportContext(clientId: string, snapshotId: string, rowKey: string): Promise<{
  detail: ViewIssue['detail']
  snapshot: { id: string; snapshotDate: string; sfRunFolderId: string | null }
} | null> {
  const bundle = await getSnapshotBundle(clientId, snapshotId)
  if (!bundle) return null
  const row = mergeIssues(toSourceIssues(bundle.issues), await loadIssueMap()).find((m) => m.key === rowKey)
  if (!row) return null
  const { id, snapshotDate, sfRunFolderId } = bundle.snapshot
  return { detail: row.detail, snapshot: { id, snapshotDate, sfRunFolderId } }
}

const COMMENTARY_TAB = 'peec-ai:technical-audit'

/** Commentary is bound to a snapshot by its single-day period (start = end = snapshot date); deleted entries don't count.
 *  Every box's key starts with the tab's own, which is the Insights box's. A failed read gives undefined: the tab stays up and
 *  the checklist says so. It logs one line and tells the staff health check (?health=1), which would otherwise see only a
 *  page that throws. Both get the error's name, never its message. */
async function snapshotCommentary(clientId: string, clientSlug: string, snapshotDate: string): Promise<SnapshotCommentary | undefined> {
  try {
    const entries = (await getCommentaryForViewPrefix(clientId, COMMENTARY_TAB)).filter(
      (e) => !e.deletedAt && e.periodStart === snapshotDate && e.periodEnd === snapshotDate)
    const insights = entries.filter((e) => e.viewKey === COMMENTARY_TAB)
    return {
      insights: insights.some((e) => e.status === 'approved') ? 'approved' : insights.length > 0 ? 'draft' : 'none',
      waitingDrafts: entries.filter((e) => e.status === 'draft').length,
    }
  } catch (e) {
    const error = e instanceof Error ? e.name : 'unknown'
    console.error(`[aeo] checklist commentary read failed slug=${clientSlug} tab=${COMMENTARY_TAB} error=${error}`)
    recordFetch({ vendor: 'db', fn: 'getCommentaryForViewPrefix', ok: false, error })
  }
}

function daysBetween(date: string, now: Date): number {
  return Math.floor((now.getTime() - new Date(`${date}T00:00:00Z`).getTime()) / DAY_MS)
}

/** `snapshotParam` is a snapshot date (YYYY-MM-DD) or id; an unknown or (for clients) draft value falls back to the latest visible. */
export async function loadTechAuditView(
  clientSlug: string,
  snapshotParam: string | undefined,
  viewer: Viewer,
  now: Date = new Date(),
): Promise<TechAuditView | null> {
  const client = await getClientBySlug(clientSlug)
  if (!client) return null

  const visible = await getSnapshots(client.id, { publishedOnly: viewer === 'client' })
  if (visible.length === 0) return null

  const selected = visible.find((s) => s.snapshotDate === snapshotParam || s.id === snapshotParam) ?? visible[0]
  // Both viewers compare against published months only, so the team previews exactly what the client will see once
  // the selected snapshot is published: previous = latest published before it; series = published plus a selected draft.
  const published = visible.filter((s) => s.status === 'published')
  const previous = published.find((s) => s.snapshotDate < selected.snapshotDate) ?? null

  const windowed = (selected.status === 'published' ? published : [...published, selected]
    .sort((a, b) => (a.snapshotDate < b.snapshotDate ? 1 : -1))).slice(0, SERIES_WINDOW)
  const toFetch = [...new Set([...windowed, selected, ...(previous ? [previous] : [])])]
  const bundles = new Map(
    await mapWithConcurrency(toFetch, BUNDLE_CONCURRENCY, async (s) => [s.id, await getSnapshotBundle(client.id, s.id)] as const),
  )
  const metricsOf = (s: SnapshotRow | null): ViewMetrics | null => (s ? toViewMetrics(bundles.get(s.id)?.metrics ?? null) : null)

  const oldestFirst = [...windowed].reverse()
  const series = Object.fromEntries(
    KPI_DEFS.map((d) => [d.key, oldestFirst.map((s) => ({ date: s.snapshotDate, value: kpiValue(d.key, metricsOf(s)) }))]),
  ) as Record<KpiKey, SeriesPoint[]>

  const runs: ViewRun[] = (bundles.get(selected.id)?.runs ?? []).map((r) =>
    viewer === 'team' ? { source: r.source, status: r.status, lastError: r.lastError } : { source: r.source, status: r.status })

  const [overrides, issueMap] = await Promise.all([getOverrides(client.id), loadIssueMap()])

  const newest = visible[0].snapshotDate
  return {
    snapshots: visible.map((s) => ({ id: s.id, date: s.snapshotDate, status: asStatus(s.status) })),
    selected: toViewSnapshot(selected, viewer),
    previous: previous ? toViewSnapshot(previous, viewer) : null,
    metrics: metricsOf(selected),
    prevMetrics: metricsOf(previous),
    series,
    runs,
    issues: toViewIssues(toSourceIssues(bundles.get(selected.id)?.issues ?? []), overrides, issueMap, viewer),
    staleSince: viewer === 'team' && daysBetween(newest, now) > STALE_DAYS ? newest : null,
    crawlSettingsChanged: selected.crawlSettingsChanged,
    ...(viewer === 'team' ? { commentary: await snapshotCommentary(client.id, clientSlug, selected.snapshotDate) } : {}),
  }
}
