'use client'

import { useMemo, useState } from 'react'
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, FilterIcon, XIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { InfoTooltip } from '@/components/ui/info-tooltip'
import { useExportMode } from '@/components/export/export-mode'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import f from './design/frames.module.css'

export interface SortableColumn<T> {
  key: string
  label: string
  tooltip?: string
  align?: 'left' | 'right' | 'center'
  sortable?: boolean
  filterable?: boolean
  accessor?: (row: T) => string | number | Date | null | undefined
  render?: (row: T, index: number) => React.ReactNode
  headerClassName?: string
  cellClassName?: string
  width?: string
}

export interface SortableTableProps<T> {
  columns: SortableColumn<T>[]
  rows: T[]
  rowKey: (row: T, index: number) => string | number
  initialPageSize?: number
  defaultSortKey?: string
  defaultSortDir?: 'asc' | 'desc'
  onRowClick?: (row: T) => void
  rowClassName?: (row: T) => string
  /** Paginated tables only: when the first matching row of the sorted, filtered rows falls outside the visible page, it is
   *  shown after the page as one extra row (`data-pinned`). Absent: the output is unchanged. */
  pinnedRow?: (row: T) => boolean
  emptyMessage?: string
  /** Export only: let the rows split between pages even when the table is short enough to be one block. */
  exportBreakable?: boolean
  /** The Organic Social design kit's table, for a table straight inside a kit card (its scroll box undoes the card's side
   *  padding). Absent: the output is unchanged. */
  look?: 'kit'
}

/** The classes each look puts on the table's own elements. Everything else is the same in both. */
const LOOKS = {
  plain: {
    frame: 'overflow-hidden',
    filterBar: 'flex items-center justify-between border-b border-white/[0.04] px-4 py-2',
    clear: 'inline-flex items-center gap-1 text-[11px] font-semibold text-text-muted transition-colors hover:text-white',
    scroll: 'overflow-x-auto',
    table: 'w-full text-sm',
    th: 'px-4 py-2.5 text-[10px] font-extrabold uppercase tracking-widest text-text-muted',
    td: 'px-4 py-3',
    row: 'border-b border-white/[0.03]',
    more: 'border-t border-white/[0.04] px-5 py-3',
    moreButton: 'text-xs font-semibold text-text-muted transition-colors hover:text-white',
    exportMore: 'px-5 py-3 text-xs text-text-muted',
  },
  kit: {
    // No clipping here: it would cut the scroll box off at the card's padding.
    frame: undefined,
    filterBar: 'flex items-center justify-between gap-2 pb-3',
    clear: `${kit.tbtn} inline-flex items-center gap-1`,
    scroll: kit.tableScroll,
    table: `${kit.table} ${f.table}`,
    th: 'text-text-muted',
    td: '',
    // The kit draws the line under a row on its cells.
    row: '',
    more: 'pt-3',
    moreButton: kit.tbtn,
    exportMore: 'pt-3 text-xs text-text-muted',
  },
}

type SortDir = 'asc' | 'desc' | null

/** Printed rows up to which an exported table stays whole on one page (about 15 rows of 30 px plus its header). */
const EXPORT_BLOCK_ROWS = 15

function compareValues(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime()
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

function stringifyForFilter(v: unknown): string {
  if (v == null) return ''
  if (v instanceof Date) return v.toISOString()
  return String(v)
}

export function SortableTable<T>({
  columns,
  rows,
  rowKey,
  initialPageSize,
  defaultSortKey,
  defaultSortDir,
  onRowClick,
  rowClassName,
  pinnedRow,
  emptyMessage = 'No rows to display.',
  exportBreakable = false,
  look,
}: SortableTableProps<T>) {
  const [sortKey, setSortKey]   = useState<string | null>(defaultSortKey ?? null)
  const [sortDir, setSortDir]   = useState<SortDir>(defaultSortDir ?? null)
  const [filters, setFilters]   = useState<Record<string, string>>({})
  const [showAll, setShowAll]   = useState(false)
  // The PDF export prints the default view (spec 2026-10-08-pdf-export-all-reports-design §5): the default sort and the
  // first page of rows, no sort, filter or "See all" controls, and a line saying how many rows there are. Rows are the
  // only places a long table may break between pages (app/export/export-theme.css).
  const exportMode = useExportMode()
  const l = LOOKS[look ?? 'plain']

  // When the sorted column is no longer in `columns`, fall back to the default sort (if that column exists) without
  // touching state, so the sort returns if the column comes back.
  const effective = useMemo(() => {
    if (sortKey && columns.some((c) => c.key === sortKey)) return { key: sortKey, dir: sortDir }
    if (sortKey && defaultSortKey && columns.some((c) => c.key === defaultSortKey)) {
      return { key: defaultSortKey, dir: defaultSortDir ?? null }
    }
    return { key: sortKey, dir: sortDir }
  }, [columns, sortKey, sortDir, defaultSortKey, defaultSortDir])
  const effectiveSortKey = effective.key
  const effectiveSortDir = effective.dir

  const sortedRows = useMemo(() => {
    let result = rows

    // Apply per-column substring filters
    const activeFilters = Object.entries(filters).filter(([, v]) => v.trim() !== '')
    if (activeFilters.length > 0) {
      result = result.filter((row) =>
        activeFilters.every(([key, needle]) => {
          const col = columns.find((c) => c.key === key)
          if (!col) return true
          const raw = col.accessor ? col.accessor(row) : (row as Record<string, unknown>)[key]
          return stringifyForFilter(raw).toLowerCase().includes(needle.toLowerCase())
        })
      )
    }

    // Apply sort
    if (effectiveSortKey && effectiveSortDir) {
      const col = columns.find((c) => c.key === effectiveSortKey)
      if (col) {
        const accessor = col.accessor ?? ((r: T) => (r as Record<string, unknown>)[effectiveSortKey] as string | number)
        result = [...result].sort((a, b) => {
          const av = accessor(a)
          const bv = accessor(b)
          // Null-sink: missing values always go to the bottom on BOTH asc and desc,
          // independent of the direction flip below. Without this, desc sort
          // floats nulls to the top (compareValues returns +1 for null vs real,
          // which the -cmp flip then inverts to -1, putting nulls before real).
          if (av == null && bv == null) return 0
          if (av == null) return 1
          if (bv == null) return -1
          const cmp = compareValues(av, bv)
          return effectiveSortDir === 'asc' ? cmp : -cmp
        })
      }
    }

    return result
  }, [rows, columns, filters, effectiveSortKey, effectiveSortDir])

  const visibleRows = initialPageSize && !showAll
    ? sortedRows.slice(0, initialPageSize)
    : sortedRows

  const pinned = (() => {
    if (!pinnedRow || !initialPageSize || showAll || sortedRows.length <= initialPageSize) return null
    const i = sortedRows.findIndex(pinnedRow)
    return i >= initialPageSize ? { row: sortedRows[i], index: i } : null
  })()

  // The pinned row's cells, the same on the page and in the export.
  const pinnedCells = (p: { row: T; index: number }) => columns.map((col) => {
    const align = col.align ?? 'left'
    const cellContent = col.render
      ? col.render(p.row, p.index)
      : col.accessor
        ? String(col.accessor(p.row) ?? '')
        : String((p.row as Record<string, unknown>)[col.key] ?? '')
    return (
      <td key={col.key} className={cn(l.td, align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left', col.cellClassName)}>
        {cellContent}
      </td>
    )
  })

  const totalAfterFilter = sortedRows.length
  const activeFilterCount = Object.values(filters).filter((v) => v.trim() !== '').length

  function cycleSort(key: string) {
    // Cycle from what the table is actually showing (the fallback sort included), not the raw state.
    if (effectiveSortKey !== key) {
      setSortKey(key)
      setSortDir('asc')
      return
    }
    if (effectiveSortDir === 'asc')  { setSortKey(key); setSortDir('desc'); return }
    if (effectiveSortDir === 'desc') { setSortKey(null); setSortDir(null); return }
    setSortKey(key)
    setSortDir('asc')
  }

  function setFilter(key: string, value: string) {
    setFilters((prev) => ({ ...prev, [key]: value }))
  }

  function clearAllFilters() {
    setFilters({})
  }

  if (exportMode) {
    return (
      // A table short enough for a page is one unbreakable block (spec 2026-10-08 §5); a longer one splits between rows.
      <div data-export-table="" {...(visibleRows.length <= EXPORT_BLOCK_ROWS && !exportBreakable ? { 'data-export-block': '' } : {})}>
        <table className={l.table}>
          <thead>
            <tr className="border-b border-white/[0.04]">
              {columns.map((col) => {
                const align = col.align ?? 'left'
                return (
                  <th
                    key={col.key}
                    style={col.width ? { width: col.width } : undefined}
                    className={cn(
                      l.th,
                      align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left',
                      col.headerClassName,
                    )}
                  >
                    {col.label}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr data-export-row="">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-xs text-text-muted">{emptyMessage}</td>
              </tr>
            ) : visibleRows.map((row, idx) => (
              <tr key={rowKey(row, idx)} data-export-row="" className={cn(l.row, rowClassName ? rowClassName(row) : '')}>
                {columns.map((col) => {
                  const align = col.align ?? 'left'
                  const cellContent = col.render
                    ? col.render(row, idx)
                    : col.accessor
                      ? String(col.accessor(row) ?? '')
                      : String((row as Record<string, unknown>)[col.key] ?? '')
                  return (
                    <td key={col.key} className={cn(l.td, align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left', col.cellClassName)}>
                      {cellContent}
                    </td>
                  )
                })}
              </tr>
            ))}
            {pinned && (
              <tr key="pinned" data-export-row="" data-pinned="" className={cn('border-t border-dashed border-white/20', rowClassName ? rowClassName(pinned.row) : '')}>
                {pinnedCells(pinned)}
              </tr>
            )}
          </tbody>
        </table>
        {initialPageSize && totalAfterFilter > initialPageSize && (
          <p data-export-table-more="" className={l.exportMore}>Showing {initialPageSize} of {totalAfterFilter}</p>
        )}
      </div>
    )
  }

  return (
    <div className={l.frame}>
      {activeFilterCount > 0 && (
        <div className={l.filterBar}>
          <span className="text-[11px] font-semibold text-text-muted">
            {totalAfterFilter} of {rows.length} rows match {activeFilterCount} filter{activeFilterCount === 1 ? '' : 's'}
          </span>
          <button
            onClick={clearAllFilters}
            className={l.clear}
          >
            <XIcon className="h-3 w-3" /> Clear all filters
          </button>
        </div>
      )}
      <div className={l.scroll}>
        <table className={l.table}>
          <thead>
            <tr className="border-b border-white/[0.04]">
              {columns.map((col) => {
                const isSortable = col.sortable !== false
                const isFilterable = col.filterable !== false
                const isSorted = effectiveSortKey === col.key && effectiveSortDir
                const isFiltered = (filters[col.key] ?? '').trim() !== ''
                const align = col.align ?? 'left'

                return (
                  <th
                    key={col.key}
                    style={col.width ? { width: col.width } : undefined}
                    className={cn(
                      l.th,
                      align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left',
                      col.headerClassName,
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5',
                        align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start',
                      )}
                    >
                      {isSortable ? (
                        <button
                          onClick={() => cycleSort(col.key)}
                          className={cn(
                            'group inline-flex items-center gap-1 transition-colors hover:text-white',
                            isSorted && 'text-white',
                          )}
                          aria-label={`Sort by ${col.label}`}
                        >
                          {col.label}
                          {isSorted === 'asc'  ? <ArrowUpIcon   className="h-3 w-3" /> :
                           isSorted === 'desc' ? <ArrowDownIcon className="h-3 w-3" /> :
                           <ArrowUpDownIcon className="h-3 w-3 opacity-30 group-hover:opacity-100" />}
                        </button>
                      ) : (
                        <span>{col.label}</span>
                      )}

                      {col.tooltip && (
                        <InfoTooltip text={col.tooltip} />
                      )}

                      {isFilterable && (
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              className={cn(
                                'flex h-4 w-4 items-center justify-center rounded transition-colors hover:bg-white/[0.06]',
                                isFiltered ? 'text-brand-cyan' : 'text-text-muted/40 hover:text-text-muted',
                              )}
                              aria-label={`Filter ${col.label}`}
                            >
                              <FilterIcon className="h-2.5 w-2.5" />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent
                            className="w-56 border-white/[0.08] bg-[#1a1a1a] p-2 shadow-2xl"
                            align="start"
                            sideOffset={6}
                          >
                            <div className="flex items-center gap-1.5">
                              <input
                                autoFocus
                                value={filters[col.key] ?? ''}
                                onChange={(e) => setFilter(col.key, e.target.value)}
                                placeholder={`Filter ${col.label.toLowerCase()}…`}
                                className="flex-1 rounded-md border border-white/[0.08] bg-bg-surface px-2 py-1.5 text-xs text-white placeholder:text-text-muted/50 focus:border-white/25 focus:outline-none"
                              />
                              {isFiltered && (
                                <button
                                  onClick={() => setFilter(col.key, '')}
                                  className="rounded-md p-1 text-text-muted transition-colors hover:bg-white/[0.06] hover:text-white"
                                  aria-label="Clear filter"
                                >
                                  <XIcon className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </PopoverContent>
                        </Popover>
                      )}
                    </span>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-8 text-center text-xs text-text-muted">
                  {activeFilterCount > 0 ? 'No rows match the current filters.' : emptyMessage}
                </td>
              </tr>
            ) : (
              visibleRows.map((row, idx) => {
                const extra = rowClassName ? rowClassName(row) : ''
                return (
                  <tr
                    key={rowKey(row, idx)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn(
                      l.row,
                      'transition-colors hover:bg-white/[0.02]',
                      onRowClick && 'cursor-pointer',
                      extra,
                    )}
                  >
                    {columns.map((col) => {
                      const align = col.align ?? 'left'
                      const cellContent = col.render
                        ? col.render(row, idx)
                        : col.accessor
                          ? String(col.accessor(row) ?? '')
                          : String((row as Record<string, unknown>)[col.key] ?? '')
                      return (
                        <td
                          key={col.key}
                          className={cn(
                            l.td,
                            align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left',
                            col.cellClassName,
                          )}
                        >
                          {cellContent}
                        </td>
                      )
                    })}
                  </tr>
                )
              })
            )}
            {pinned && (
              <tr
                key="pinned"
                data-pinned=""
                onClick={onRowClick ? () => onRowClick(pinned.row) : undefined}
                className={cn(
                  'border-t border-dashed border-white/20 transition-colors hover:bg-white/[0.02]',
                  onRowClick && 'cursor-pointer',
                  rowClassName ? rowClassName(pinned.row) : '',
                )}
              >
                {pinnedCells(pinned)}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {initialPageSize && totalAfterFilter > initialPageSize && (
        <div className={l.more}>
          <button
            onClick={() => setShowAll((v) => !v)}
            className={l.moreButton}
          >
            {showAll ? 'Show less' : `See all ${totalAfterFilter} rows`}
          </button>
        </div>
      )}
    </div>
  )
}
