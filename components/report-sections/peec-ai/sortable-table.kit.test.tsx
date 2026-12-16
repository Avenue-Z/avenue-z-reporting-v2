'use client'
// 'use client' because function props are passed to SortableTable directly (scripts/check-rsc-props.ts).
//
// The shared table's markup without `look`, recorded before the kit look was added. v1, PR Influence, Content Impact and
// Profound draw this one, so this snapshot must not change. Then look="kit", and the three new Overview tables that use it;
// what their stylesheet does is in design/frames.test.tsx.
import type { ReactNode } from 'react'
import { describe, expect, test } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ExportModeProvider } from '@/components/export/export-mode'
import type { CitedUrls } from '@/lib/aeo/cited-urls'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import f from './design/frames.module.css'
import { SortableTable, type SortableColumn, type SortableTableProps } from './sortable-table'
import { BrandTableV2 } from './v2/brand-table'
import { CitedSourcesTable } from './v2/cited-sources-table'
import { PromptPerformanceTable } from './v2/prompt-performance-table'
import type { PromptPerfRow } from './v2/topics'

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

const cells = (c: HTMLElement, n: number) => [...c.querySelectorAll('tbody tr')].map((tr) => tr.children[n].textContent)
const KIT_TABLE = `${kit.table} ${f.table}`

describe('look="kit"', () => {
  const kitTable = (props: Partial<SortableTableProps<Row>> = {}, exporting = false) => draw({ look: 'kit', ...props }, exporting)

  test('the kit table in the kit scroll box, which nothing around it clips', () => {
    const c = kitTable()
    const table = c.querySelector('table')!
    expect(table.className).toBe(KIT_TABLE)
    expect(table.parentElement!.className).toBe(kit.tableScroll)
    // The scroll box reaches past the card's padding by a negative margin, which a clipping parent would cut off.
    expect(c.innerHTML).not.toMatch(/overflow-(hidden|x-auto)/)
  })

  test.each([['on screen', false], ['in the PDF', true]])('%s a column keeps its alignment, width and own classes', (_name, exporting) => {
    const c = kitTable({}, exporting)
    const [rank, name, n, note] = [...c.querySelectorAll('th')]
    expect(rank.style.width).toBe('3rem')
    expect([rank, name, n].map((th) => /text-(left|right|center)/.exec(th.className)?.[1])).toEqual(['center', 'left', 'right'])
    expect([...note.classList]).toEqual(expect.arrayContaining(['whitespace-nowrap', 'text-center']))
    for (const row of c.querySelectorAll('tbody tr')) {
      expect([...row.children].map((td) => /text-(left|right|center)/.exec(td.className)?.[1])).toEqual(['center', 'left', 'right', 'left'])
      expect([...row.children[3].classList]).toEqual(expect.arrayContaining(['whitespace-normal', 'break-words']))
    }
  })

  test('it has the same words, roles and labels as without look', async () => {
    const said = (c: HTMLElement) => [c.textContent, [...c.querySelectorAll('[role], [aria-label], [aria-expanded]')].map((el) => [el.getAttribute('role'), el.getAttribute('aria-label'), el.getAttribute('aria-expanded')])]
    for (const exporting of [false, true]) expect(said(kitTable({}, exporting))).toEqual(said(draw({}, exporting)))
  })

  test('it sorts', () => {
    const c = kitTable({ initialPageSize: undefined })
    const sort = screen.getByRole('button', { name: 'Sort by Used as a source %' })
    fireEvent.click(sort)
    expect(cells(c, 2)).toEqual(['40', '45', '50', '60', '65', '70', ''])
    fireEvent.click(sort)
    expect(cells(c, 2)).toEqual(['70', '65', '60', '50', '45', '40', ''])
  })

  test('it filters, and Clear all filters is a kit button', async () => {
    const c = kitTable()
    await filterBrand('brand 7')
    expect(cells(c, 1)).toEqual(['Brand 7'])
    const clear = screen.getByText('Clear all filters')
    expect(clear.classList.contains(kit.tbtn)).toBe(true)
    fireEvent.click(clear)
    expect(c.querySelectorAll('tbody tr')).toHaveLength(6)
  })

  test('it pins a row under a dashed line, keeps its highlight, and See all and Show less are kit buttons', () => {
    const c = kitTable()
    const pinned = c.querySelector('tr[data-pinned]')!
    expect(cells(c, 1)).toEqual(['Brand 1', 'Brand 2', 'Brand 3', 'Brand 4', 'Brand 5', 'Brand 7'])
    expect([...pinned.classList]).toEqual(expect.arrayContaining(['border-t', 'border-dashed', 'border-white/20', 'bg-white/[0.03]']))
    // A row's own solid bottom line would be drawn over the dashed one; the kit draws its lines on the cells.
    for (const row of c.querySelectorAll('tbody tr')) expect(row.classList.contains('border-b')).toBe(false)
    const all = screen.getByRole('button', { name: 'See all 7 rows' })
    expect(all.className).toBe(kit.tbtn)
    fireEvent.click(all)
    expect(c.querySelectorAll('tbody tr')).toHaveLength(7)
    expect(c.querySelector('[data-pinned]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Show less' }).className).toBe(kit.tbtn)
  })

  test('clickable rows still click', () => {
    const clicked: string[] = []
    const c = kitTable({ onRowClick: (r) => clicked.push(r.name) })
    fireEvent.click(c.querySelector('tbody tr')!)
    expect(clicked).toEqual(['Brand 1'])
  })

  test('in the PDF: the kit table with the same page-break marks, and no scroll box', () => {
    const marks = (c: HTMLElement) => [...c.querySelectorAll('*')].map((el) => [el.tagName, ...el.getAttributeNames().filter((a) => a.startsWith('data-'))])
    for (const props of [{}, { initialPageSize: undefined, exportBreakable: true }]) expect(marks(kitTable(props, true))).toEqual(marks(draw(props, true)))
    const c = kitTable({}, true)
    expect(c.querySelector('table')!.className).toBe(KIT_TABLE)
    expect(c.querySelector(`.${kit.tableScroll}`)).toBeNull()
    // Level with the card's own padding.
    expect(c.querySelector('[data-export-table-more]')!.className).not.toMatch(/\bpx-/)
  })
})

describe('the new Overview\'s tables', () => {
  const inPage = (ui: ReactNode, exporting = false) =>
    render(<TooltipProvider>{exporting ? <ExportModeProvider>{ui}</ExportModeProvider> : ui}</TooltipProvider>).container
  const brand = (note: string | null = null) => (
    <BrandTableV2 colors={new Map()} showDeltas usedAsSourceBasis="answers" note={note} rows={[1, 2].map((rank) => ({
      name: `Brand ${rank}`, isYou: rank === 2, rank, visibility: 50, visibilityPrior: 48, sov: 20, sovPrior: 20, usedAsSource: 10, usedAsSourcePrior: 12,
    }))} />
  )
  const prompt = (id: string, over: Partial<PromptPerfRow>): PromptPerfRow => ({
    id, text: `Prompt ${id}`, topic: 'Pricing', rank: 2, priorRank: 2, rankDelta: 0, rankChange: null, isNew: false, visibility: 40, visibilityPrior: 38, visibilityDelta: 2, ...over,
  })
  const prompts = (rows = [prompt('a', { rankDelta: 1 }), prompt('b', {})]) => <PromptPerformanceTable rows={rows} showDeltas />
  const CITED: CitedUrls = {
    provider: 'peec', totalRows: 1, totalCitations: 5, compared: true, hasPageType: true, complete: true, tooLong: false,
    rows: [{ rank: 1, key: 'a', url: 'https://page.example/a', title: 'Page', sourceType: 'own', sourceLabel: 'Own', pageType: null, usedPct: 10, citationRate: 1, prior: null }],
  }
  const citedTable = <CitedSourcesTable data={CITED} showDeltas modelActive={false} />

  test.each([['brands', brand()], ['prompts', prompts()], ['cited pages', citedTable]])('%s: the kit table, on screen and in the PDF', (_name, ui) => {
    for (const exporting of [false, true]) {
      const tables = [...inPage(ui, exporting).querySelectorAll('table')]
      expect(tables.length).toBeGreaterThan(0)
      for (const t of tables) expect(t.className).toBe(KIT_TABLE)
    }
  })

  test.each([
    ['brands', brand('A note.'), 'Which brands appear most often in AI answers?'],
    ['prompts', prompts(), 'How is the brand ranking on each tracked prompt?'],
  ])('%s: a kit card with its title over the table, kept with it in the PDF', (_name, ui, title) => {
    const card = inPage(ui).firstElementChild!
    expect(card.className).toBe(kit.card)
    const [head, body] = [...card.children]
    expect([head.className, body.className]).toEqual([kit.cardHead, kit.cardBody])
    expect(head.hasAttribute('data-export-keep-with-next')).toBe(true)
    expect(head.querySelector('h3')!.textContent).toBe(title)
    // The scroll box's side margins undo the card's padding, so nothing between the two may add its own.
    for (let el = card.querySelector(`.${kit.tableScroll}`)!.parentElement!; el !== card; el = el.parentElement!) expect(el.className).not.toMatch(/\b(p|px|pl|pr)-/)
  })

  test('brands: the "?" hint is beside the title', () => {
    expect(inPage(brand()).querySelector('h3')!.nextElementSibling!.textContent).toBe('?')
  })

  test('prompts: the PDF\'s small labels are level with the card\'s padding and kept with their table', () => {
    const labels = (rows?: PromptPerfRow[]) => [...inPage(prompts(rows), true).querySelectorAll('p[data-export-keep-with-next]')]
    const news = Array.from({ length: 26 }, (_, i) => prompt(`${i}`, { isNew: true, rankDelta: null }))
    const all = [...labels(), ...labels(news)]
    expect(all.map((p) => p.textContent)).toEqual(['Biggest gains', 'Biggest losses', '25 of 26 prompts'])
    for (const p of all) expect(p.className).not.toMatch(/\bpx-/)
  })

  test('prompts: the groups are kit pills that say which is on', () => {
    inPage(prompts())
    const all = screen.getByRole('button', { name: 'All 2' })
    const gained = screen.getByRole('button', { name: 'Gained 1' })
    expect(all.parentElement!.classList.contains(kit.topics)).toBe(true)
    expect([all, gained].map((b) => [b.className, b.getAttribute('aria-pressed')])).toEqual([[kit.pill, 'true'], [kit.pill, 'false']])
    fireEvent.click(gained)
    expect([all, gained].map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true'])
  })

  test('cited pages: the source filter is a group of radio pills that say which is on', () => {
    inPage(citedTable)
    expect(screen.getByRole('radiogroup', { name: 'Filter by source' }).className).toBe(kit.topics)
    const [all, yours] = screen.getAllByRole('radio')
    expect([all, yours].map((b) => [b.className, b.getAttribute('aria-checked')])).toEqual([[`${kit.pill} ${f.radio}`, 'true'], [`${kit.pill} ${f.radio}`, 'false']])
    fireEvent.click(yours)
    expect([all, yours].map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'true'])
  })
})
