'use client'
// One of the tab's three tables (spec section 3 items 4 to 6, section 5). The columns are the outline screenshots': #, URL, URL type,
// Domain type, then "<brand> mentioned" in the socials tables only (a gap never mentions our own brand), then Mentions; they end
// Retrievals, Total citations, Citation rate (the team's feedback, 2026-11-12: "Retrieved" removed); URL Gaps keeps Citation share and
// Citation position before them. 14 rows a page, as the outline's screenshots, with search (URL, title, channel) and sortable number
// columns. Mentions is one dot per brand in Peec's color for it (grey for a brand with none), own brand first. In the PDF export: the page
// the table opens on, with its count, and no search or buttons.
// At most the top 50 (feedback 2026-12-01; spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.4): with no sort, the first 50 by rank; with a
// column sorted, that column's best 50 (top-rows.ts), so a row strong on one metric is reachable however low it sits. A column's first
// click is its best direction (Citation position lowest first). The server sends only the rows some top 50 needs, with the full `total`.
import { useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { CHART_COLORS } from '@/lib/constants'
import { useExportMode } from '@/components/export/export-mode'
import type { GapRow, SocialsRow } from '@/lib/organic-social/aeo-informed/tables'
import { SORT_KEYS, TABLE_CAP, topBy, type SortKey } from '@/lib/organic-social/aeo-tab/top-rows'
import { COLUMN, EMPTY_MARK, MENTIONED, SEARCH_CUT_EMPTY, SEARCH_PLACEHOLDER, TABLE_EMPTY, aeoPct, mentionedColumn, pagerLabel } from './copy'

export const PAGE_SIZE = 14
type Brand = { id: string; name: string; color: string | null; isOwn: boolean }
type Row = SocialsRow | GapRow
const firstDir = (key: SortKey): 'desc' | 'asc' => (key === 'citationPosition' ? 'asc' : 'desc')

const isGap = (r: Row): r is GapRow => 'citationShare' in r
/** Only an http or https URL becomes a link; anything else is shown as text. */
const safeHref = (url: string) => (/^https?:\/\//i.test(url) ? url : null)
const signed = (n: number) => (n > 0 ? `+${n.toLocaleString('en-US')}` : n.toLocaleString('en-US'))

function Change({ value, points }: { value: number | null; points?: boolean }) {
  if (value === null) return null
  const shown = points ? Math.round(value * 100) : value
  return (
    <span data-testid="aeo-change" className={cn('block text-[11px] font-bold', shown > 0 ? 'text-brand-green' : shown < 0 ? 'text-[#FF4444]' : 'text-text-muted')}>
      {points ? `${signed(shown)} pts` : signed(shown)}
    </span>
  )
}

/** Yes or No with a colored mark, as the outline's screenshots show it: green for Yes, the tab's red for No. */
function Mentioned({ yes }: { yes: boolean }) {
  return (
    <span data-testid="aeo-mentioned" className="inline-flex items-center gap-1.5 text-white">
      <span aria-hidden className={cn('inline-block h-3 w-0.5 rounded-full', yes ? 'bg-brand-green' : 'bg-[#FF4444]')} />{yes ? MENTIONED.yes : MENTIONED.no}
    </span>
  )
}

function Mentions({ row, brands, wrap }: { row: Row; brands: Brand[]; wrap: boolean }) {
  const byId = new Map(brands.map((b) => [b.id, b]))
  const ids = row.mentionedBrandIds ? row.mentionedBrandIds.split('|') : []
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn('flex -space-x-1', wrap && 'max-w-[84px] flex-wrap gap-y-0.5')}>
        {ids.map((id) => {
          const b = byId.get(id)
          return <span key={id} data-testid="aeo-mention-dot" title={b?.name ?? id} className="inline-block h-3 w-3 rounded-full ring-1 ring-black" style={{ backgroundColor: b?.color ?? CHART_COLORS.neutral }} />
        })}
      </span>
      <span data-testid="aeo-mention-count" className="text-xs text-text-muted">{row.mentionedBrandCount}</span>
    </span>
  )
}

export function AeoTable({ kind, rows, total, brands, showChange }: {
  kind: 'socials' | 'gaps'; rows: Row[]; brands: Brand[]; showChange: boolean
  /** How many rows the table had before the server cut it to the rows a top 50 needs (section.tsx). Absent: rows.length. */
  total?: number
}) {
  const exportMode = useExportMode()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 'desc' | 'asc' } | null>(null)
  const [page, setPage] = useState(0)

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const found = q ? rows.filter((r) => [r.url, r.title ?? '', r.channelTitle ?? ''].some((s) => s.toLowerCase().includes(q))) : rows
    if (!sort) return found.slice(0, TABLE_CAP)
    const val = (r: Row) => (r as unknown as Record<SortKey, number | null>)[sort.key]
    // That column's best 50, then in the chosen direction. A missing value (no rate, no position) sorts last whichever way; ties keep the
    // table's own order.
    return topBy(found, sort.key, TABLE_CAP).sort((a, b) => {
      const x = val(a), y = val(b)
      if (x === null || y === null) return x === y ? a.rank - b.rank : x === null ? 1 : -1
      return (sort.dir === 'desc' ? y - x : x - y) || a.rank - b.rank
    })
  }, [rows, query, sort])

  const ownBrandName = brands.find((b) => b.isOwn)?.name ?? null
  // The PDF's content box is 979 px and cannot scroll sideways (lib/export/render-pdf.ts:8), so the print layout caps the two columns
  // whose width grows with the data (the URL's title, the Mentions dots) and tightens the padding. Measured 2026-11-13: the widest table
  // needs 901 px, and still 901 px with 20 brands mentioned. The screen layout is unchanged and scrolls.
  const cell = exportMode ? 'px-2 py-2' : 'px-3 py-2'
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE))
  const current = exportMode ? 0 : Math.min(page, pages - 1)
  const slice = shown.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)
  const toggle = (key: SortKey) => { setSort((s) => (s?.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: firstDir(key) })); setPage(0) }
  const all = total ?? rows.length
  // The full count when the table had more than it shows. A search only sees the rows sent, so while searching the pager and the empty
  // line say so (issue #577), rather than "No URLs in this window." for a URL that was cut.
  const searching = query.trim() !== ''
  const cut = all > TABLE_CAP
  const top = cut ? { cap: TABLE_CAP, total: all, ...(searching ? { search: true } : {}) } : undefined
  const empty = searching && cut ? SEARCH_CUT_EMPTY : TABLE_EMPTY

  const numberCols: { key: SortKey; label: string }[] = SORT_KEYS[kind].map((key) => ({ key, label: COLUMN[key] }))
  const head = (c: { key: SortKey; label: string }) => (
    <th key={c.key} scope="col" className={`${cell} text-right`} aria-sort={sort?.key === c.key ? (sort.dir === 'desc' ? 'descending' : 'ascending') : 'none'}>
      {exportMode ? c.label : (
        <button type="button" onClick={() => toggle(c.key)} className="font-extrabold uppercase tracking-widest hover:text-white">
          {c.label}{sort?.key === c.key ? (sort.dir === 'desc' ? ' ▼' : ' ▲') : ''}
        </button>
      )}
    </th>
  )

  return (
    <div className="space-y-3">
      {!exportMode && (
        <input type="search" value={query} placeholder={SEARCH_PLACEHOLDER} aria-label={SEARCH_PLACEHOLDER}
          onChange={(e) => { setQuery(e.target.value); setPage(0) }}
          className="w-full max-w-xs rounded-md border border-white/10 bg-bg-surface px-3 py-1.5 text-sm text-white placeholder:text-text-muted" />
      )}
      {shown.length === 0 ? <p className="rounded-lg border border-white/[0.06] bg-bg-surface p-6 text-sm text-text-muted">{empty}</p> : (
        <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-bg-surface">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-[11px] font-extrabold uppercase tracking-widest text-text-muted">
              <tr className="border-b border-white/[0.08]">
                <th scope="col" className={`${cell} text-left`}>{COLUMN.rank}</th>
                <th scope="col" className={`${cell} text-left`}>{COLUMN.url}</th>
                <th scope="col" className={`${cell} text-left`}>{COLUMN.urlType}</th>
                <th scope="col" className={`${cell} text-left`}>{COLUMN.domainType}</th>
                {kind === 'socials' && <th scope="col" className={`${cell} text-left`}>{mentionedColumn(ownBrandName)}</th>}
                <th scope="col" className={`${cell} text-left`}>{COLUMN.mentions}</th>
                {numberCols.map(head)}
              </tr>
            </thead>
            <tbody>
              {slice.map((r) => {
                const href = safeHref(r.url)
                const label = r.title ?? r.url
                return (
                  <tr key={`${r.rank}:${r.url}`} data-testid="aeo-row" {...(exportMode ? { 'data-export-row': '' } : {})} className="border-b border-white/[0.04] align-top last:border-0">
                    <td className={`${cell} text-text-muted`}>{r.rank}</td>
                    <td className={cn(exportMode ? 'max-w-[220px] [overflow-wrap:anywhere]' : 'max-w-[360px]', cell)}>
                      {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-white hover:underline">{label}</a> : <span className="font-semibold text-white">{label}</span>}
                      <span className="block truncate text-xs text-text-muted">{r.url}</span>
                      {r.channelTitle && (
                        <span className="mt-1 inline-block rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-white/80">
                          {!isGap(r) && r.isOwnChannel ? '★ ' : ''}{r.channelTitle}
                        </span>
                      )}
                    </td>
                    <td className={`${cell} text-text-muted`}>{r.urlType ?? EMPTY_MARK}</td>
                    <td data-testid="aeo-domain-type" className={`${cell} text-text-muted`}>{r.domainType}</td>
                    {!isGap(r) && <td className={cell}><Mentioned yes={r.ownBrandMentioned} /></td>}
                    <td className={cell}><Mentions row={r} brands={brands} wrap={exportMode} /></td>
                    {isGap(r) && (
                      <>
                        <td data-testid="aeo-share" className={`${cell} text-right tabular-nums`}>{aeoPct(r.citationShare)}</td>
                        <td data-testid="aeo-position" className={`${cell} text-right tabular-nums`}>{r.citationPosition === null ? EMPTY_MARK : r.citationPosition.toLocaleString('en-US', { maximumFractionDigits: 1 })}</td>
                      </>
                    )}
                    <td className={`${cell} text-right tabular-nums`}><span data-testid="aeo-retrievals">{r.retrievals.toLocaleString('en-US')}</span>{showChange && <Change value={r.retrievalsDelta} />}</td>
                    <td className={`${cell} text-right tabular-nums`}><span data-testid="aeo-citations">{r.totalCitations.toLocaleString('en-US')}</span>{showChange && <Change value={r.totalCitationsDelta} />}</td>
                    <td className={`${cell} text-right tabular-nums`}><span data-testid="aeo-rate">{r.citationRate === null ? EMPTY_MARK : aeoPct(r.citationRate)}</span>{showChange && <Change value={r.citationRateDelta} points />}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {shown.length > 0 && (
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span>{pagerLabel(current * PAGE_SIZE + 1, current * PAGE_SIZE + slice.length, shown.length, top)}</span>
          {!exportMode && pages > 1 && (
            <span className="flex gap-2">
              <button type="button" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)} className="rounded border border-white/10 px-2 py-1 disabled:opacity-40">Previous</button>
              <button type="button" aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} className="rounded border border-white/10 px-2 py-1 disabled:opacity-40">Next</button>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
