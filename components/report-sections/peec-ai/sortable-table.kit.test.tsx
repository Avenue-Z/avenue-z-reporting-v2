'use client'
// 'use client' because function props are passed to SortableTable directly (scripts/check-rsc-props.ts).
//
// The shared table's markup without `look`, recorded before the kit look was added. v1, PR Influence, Content Impact and
// Profound draw this one, so this snapshot must not change.
import { describe, expect, test } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ExportModeProvider } from '@/components/export/export-mode'
import { SortableTable, type SortableColumn, type SortableTableProps } from './sortable-table'

type Row = { name: string; group: string; n: number | null; note: string }
const ROWS: Row[] = Array.from({ length: 7 }, (_, i) => ({ name: `Brand ${i + 1}`, group: i % 2 ? 'Even' : 'Odd', n: i === 3 ? null : 70 - i * 5, note: `Note ${i + 1}` }))
/** One column of each kind: centered with a width, plain with a filter, right with a hint, neither sort nor filter with its own classes. */
const COLUMNS: SortableColumn<Row>[] = [
  { key: 'rank', label: '#', align: 'center', width: '3rem', filterable: false, accessor: (r) => ROWS.indexOf(r) + 1, render: (_r, i) => <b>#{i + 1}</b> },
  { key: 'name', label: 'Brand', accessor: (r) => r.name },
  { key: 'n', label: 'Used as a source %', align: 'right', tooltip: 'What it is', accessor: (r) => r.n },
  { key: 'note', label: 'Note', align: 'left', sortable: false, filterable: false, headerClassName: 'whitespace-nowrap text-center', cellClassName: 'whitespace-normal break-words' },
]
const PROPS: SortableTableProps<Row> = {
  columns: COLUMNS, rows: ROWS, rowKey: (r) => r.name, initialPageSize: 5, defaultSortKey: 'rank', defaultSortDir: 'asc',
  pinnedRow: (r) => r.name === 'Brand 7', rowClassName: (r) => (r.name === 'Brand 7' ? 'bg-white/[0.03]' : ''),
}
const draw = (props: Partial<SortableTableProps<Row>> = {}, exporting = false) => {
  const ui = <TooltipProvider><SortableTable {...PROPS} {...props} /></TooltipProvider>
  return render(exporting ? <ExportModeProvider>{ui}</ExportModeProvider> : ui).container
}
const filterBrand = async (value: string) => {
  // A second click on the filter button would close its box.
  if (!screen.queryByPlaceholderText('Filter brand…')) await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Filter Brand' })) })
  await act(async () => { fireEvent.change(screen.getByPlaceholderText('Filter brand…'), { target: { value } }) })
}

describe('without look, the markup is as it was', () => {
  /** The markup as it is, with a line break between tags so a change can be read, and Radix's ids (a count over the whole
   *  file, so they depend on which tests ran first) made alike. */
  const html = (c: HTMLElement) => c.innerHTML.replace(/"radix-\w+"/g, '"radix-id"').replaceAll('><', '>\n<')

  test('on screen: a page of rows, the pinned row and See all', () => {
    expect(html(draw())).toMatchSnapshot()
  })
  test('on screen: every row, sorted the other way', () => {
    const c = draw()
    fireEvent.click(screen.getByRole('button', { name: 'See all 7 rows' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sort by #' }))
    expect(html(c)).toMatchSnapshot()
  })
  test('on screen: a filter, then one that matches nothing', async () => {
    const c = draw()
    await filterBrand('brand 7')
    expect(html(c)).toMatchSnapshot('one match')
    await filterBrand('nobody')
    expect(html(c)).toMatchSnapshot('no match')
  })
  test('on screen: clickable rows', () => {
    expect(html(draw({ onRowClick: () => {} }))).toMatchSnapshot()
  })
  test('on screen: no rows', () => {
    expect(html(draw({ rows: [], emptyMessage: 'Nothing here.' }))).toMatchSnapshot()
  })
  test('in the PDF: a page of rows, the pinned row and how many there are', () => {
    expect(html(draw({}, true))).toMatchSnapshot()
  })
  test('in the PDF: every row, free to split between pages', () => {
    expect(html(draw({ initialPageSize: undefined, exportBreakable: true }, true))).toMatchSnapshot()
  })
  test('in the PDF: no rows', () => {
    expect(html(draw({ rows: [], emptyMessage: 'Nothing here.' }, true))).toMatchSnapshot()
  })
})
