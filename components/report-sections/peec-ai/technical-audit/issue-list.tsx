'use client'
// 03 · Issues to investigate (spec §5.5): one merged, ranked list across Ahrefs, Screaming Frog and GSC. Rows are
// already ranked, and a client's hidden rows already removed, by loadTechAuditView. Team view collapses hidden rows
// and adds Hide / note controls; the PDF export shows neither. Notes are plain text.
import { useState } from 'react'
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from 'lucide-react'
import { useExportMode } from '@/components/export/export-mode'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import type { Severity, TaIssueSource } from '@/lib/technical-audit/types'
import type { ViewIssue, Viewer } from '@/lib/technical-audit/view'
import f from '../design/frames.module.css'
import { fmtDate } from './format'
import { IssueRowControls } from './issue-row-controls'

const SOURCE_LABEL: Record<TaIssueSource, string> = {
  ahrefs: 'Ahrefs', sf: 'Screaming Frog', gsc_indexing: 'GSC Indexing', gsc_cwv: 'GSC CWV',
}
/** Short source labels for the per-issue detail line. */
const DETAIL_LABEL: Record<TaIssueSource, string> = { ahrefs: 'Ahrefs', sf: 'SF', gsc_indexing: 'GSC', gsc_cwv: 'GSC CWV' }
const SOURCE_FILTERS: { value: TaIssueSource | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  ...(Object.keys(SOURCE_LABEL) as TaIssueSource[]).map((value) => ({ value, label: SOURCE_LABEL[value] })),
]
const SEVERITY_FILTERS: { value: Severity | 'all'; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' },
]
const SEVERITY_COLOR: Record<Severity, string> = { high: '#FF4444', medium: '#FFFC60', low: '#60FDFF' }
const SELECT = `${kit.field} px-3 py-2 text-sm`
const TABLE = `${kit.table} ${f.table}`
const TH = 'text-left text-text-muted'

type SortKey = 'severity' | 'urls'
type Sort = { key: SortKey; dir: 'asc' | 'desc' } | null
const SORT_COLUMNS: { col: SortKey; label: string }[] = [{ col: 'severity', label: 'Severity' }, { col: 'urls', label: 'URLs affected' }]
const SEVERITY_RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1 }

/** A column's clicks: highest first, lowest first, then back to the ranked order. */
function nextSort(sort: Sort, key: SortKey): Sort {
  if (sort?.key !== key) return { key, dir: 'desc' }
  return sort.dir === 'desc' ? { key, dir: 'asc' } : null
}

/** The rows in `sort`'s order; the ranked order they came in when null, and between rows that tie. Within a severity, the
 *  most URLs come first whichever way it is sorted. */
function sortIssues(rows: ViewIssue[], sort: Sort): ViewIssue[] {
  if (!sort) return rows
  const sign = sort.dir === 'desc' ? -1 : 1
  return [...rows].sort((a, b) => sort.key === 'urls'
    ? sign * (a.urls - b.urls)
    : sign * (SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]) || b.urls - a.urls)
}

function SortHead({ label, col, sort, onSort }: { label: string; col: SortKey; sort: Sort; onSort: (key: SortKey) => void }) {
  const dir = sort?.key === col ? sort.dir : null
  const Icon = dir === 'asc' ? ArrowUpIcon : dir === 'desc' ? ArrowDownIcon : ArrowUpDownIcon
  return (
    <th className={TH} aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}>
      <button type="button" onClick={() => onSort(col)}
        className={`group inline-flex cursor-pointer items-center whitespace-nowrap gap-1 transition-colors hover:text-white ${dir ? 'text-white' : ''}`}>
        {label}
        <Icon aria-hidden className={`h-3 w-3 shrink-0 ${dir ? '' : 'opacity-30 group-hover:opacity-100'}`} />
      </button>
    </th>
  )
}

/** `onSort` makes the two sortable columns buttons. Absent (hidden rows, the PDF): plain headings. */
function HeadRow({ sort = null, onSort }: { sort?: Sort; onSort?: (key: SortKey) => void }) {
  return (
    <thead>
      <tr>
        <th className={TH}>#</th><th className={TH}>Issue</th>
        {SORT_COLUMNS.map((c) => onSort
          ? <SortHead key={c.col} {...c} sort={sort} onSort={onSort} />
          : <th key={c.col} className={TH}>{c.label}</th>)}
        <th className={TH}>Sources</th>
      </tr>
    </thead>
  )
}

function IssueRow({ issue, index, clientSlug, snapshotId, team }: { issue: ViewIssue; index?: number; clientSlug: string; snapshotId: string; team: boolean }) {
  return (
    <tr className="align-top" data-export-block="">
      <td className="text-text-muted">{index ?? ''}</td>
      <td>
        <p className="text-sm font-bold text-white">
          {issue.name}
          {team && issue.needsMapping && (
            <span className="ml-2 rounded-full border border-white/10 px-2 py-0.5 text-xs font-normal text-text-muted">Needs mapping</span>
          )}
        </p>
        <p className="mt-0.5 text-xs text-text-muted">
          {issue.detail.map((d) => `${DETAIL_LABEL[d.source]}: ${d.nativeName} (${d.urlCount})`).join(' · ')}
        </p>
        {issue.note && (
          <p className="mt-1 whitespace-pre-wrap text-xs text-text-muted">
            {issue.note}
            {team && issue.noteBy && (
              <span className="block opacity-70">{issue.noteBy}{issue.noteAt && ` · ${fmtDate(issue.noteAt.slice(0, 10))}`}</span>
            )}
          </p>
        )}
        {team && <IssueRowControls clientSlug={clientSlug} snapshotId={snapshotId} issueKey={issue.key} hidden={issue.hidden} note={issue.note} />}
      </td>
      <td className="font-bold capitalize" style={{ color: SEVERITY_COLOR[issue.severity] }}>{issue.severity}</td>
      <td>{issue.urls.toLocaleString('en-US')}</td>
      <td className="text-text-muted">{issue.sources.map((s) => SOURCE_LABEL[s]).join(', ')}</td>
    </tr>
  )
}

export function IssueList({ clientSlug, snapshotId, issues, viewer }: { clientSlug: string; snapshotId: string; issues: ViewIssue[]; viewer: Viewer }) {
  const exportMode = useExportMode()
  const [source, setSource] = useState<TaIssueSource | 'all'>('all')
  const [severity, setSeverity] = useState<Severity | 'all'>('all')
  const [sort, setSort] = useState<Sort>(null)
  const team = viewer === 'team' && !exportMode

  const matches = (i: ViewIssue) => (source === 'all' || i.sources.includes(source)) && (severity === 'all' || i.severity === severity)
  const visible = sortIssues(issues.filter((i) => !i.hidden && matches(i)), sort)
  const hidden = team ? issues.filter((i) => i.hidden) : []

  return (
    <div className={kit.card}>
      {!exportMode && (
        <div data-print-hidden className="mb-4 flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-xs text-text-muted">
            Source
            <select className={SELECT} value={source} onChange={(e) => setSource(SOURCE_FILTERS.find((o) => o.value === e.target.value)?.value ?? 'all')}>
              {SOURCE_FILTERS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-text-muted">
            Severity
            <select className={SELECT} value={severity} onChange={(e) => setSeverity(SEVERITY_FILTERS.find((o) => o.value === e.target.value)?.value ?? 'all')}>
              {SEVERITY_FILTERS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        </div>
      )}

      {visible.length === 0 ? (
        <p className="text-sm text-text-muted">No issues to show.</p>
      ) : (
        <div className={kit.tableScroll}>
          <table className={TABLE}>
            <HeadRow {...(exportMode ? {} : { sort, onSort: (key) => setSort(nextSort(sort, key)) })} />
            <tbody>
              {visible.map((i, n) => <IssueRow key={i.key} issue={i} index={n + 1} clientSlug={clientSlug} snapshotId={snapshotId} team={team} />)}
            </tbody>
          </table>
        </div>
      )}

      {hidden.length > 0 && (
        <details data-print-hidden className="mt-4">
          <summary className="mb-2 cursor-pointer text-sm font-bold text-text-muted">Hidden by strategist ({hidden.length})</summary>
          <div className={kit.tableScroll}>
            <table className={TABLE}>
              <HeadRow />
              <tbody>{hidden.map((i) => <IssueRow key={i.key} issue={i} clientSlug={clientSlug} snapshotId={snapshotId} team />)}</tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  )
}
