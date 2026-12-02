import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { CHART_COLORS } from '@/lib/constants'
import { ExportModeProvider } from '@/components/export/export-mode'
import type { GapRow, SocialsRow } from '@/lib/organic-social/aeo-informed'
import { AeoTable } from './aeo-table'
import { EMPTY_MARK, SEARCH_CUT_EMPTY, TABLE_EMPTY } from './copy'

const BRANDS = [
  { id: 'b_own', name: 'Example', color: '#60FDFF', isOwn: true },
  { id: 'b_globex', name: 'Globex', color: '#FF8A3D', isOwn: false },
  { id: 'b_nocolor', name: 'Initech', color: null, isOwn: false },
]
const social = (i: number, o: Partial<SocialsRow> = {}): SocialsRow => ({
  rank: i + 1, url: `https://www.linkedin.com/pulse/post-${i}`, title: `Post ${i}`, channelTitle: `Channel ${i}`, ownerBrandId: 'b_own', isOwnChannel: true,
  urlType: 'Article', domainType: 'Organic Social', ownBrandMentioned: true, mentionedBrandCount: 1, mentionedBrandNames: 'Example', mentionedBrandIds: 'b_own',
  retrievals: 100 - i, retrievalsDelta: 5, retrievedPct: 0.01, retrievedPctDelta: 0, totalCitations: 10, totalCitationsDelta: -2, citationRate: 0.1, citationRateDelta: 0.12, ...o,
})
const gap = (i: number, o: Partial<GapRow> = {}): GapRow => ({
  rank: i + 1, url: `https://www.reddit.com/r/x/${i}`, title: `Thread ${i}`, channelTitle: 'r/x', urlType: 'Discussion', domainType: 'Organic Social',
  mentionedBrandCount: 1, mentionedBrandNames: 'Globex', mentionedBrandIds: 'b_globex', citationShare: 0.5, citationPosition: 2.5, retrievals: 10, retrievalsDelta: null,
  totalCitations: 3, totalCitationsDelta: null, citationRate: 0.3, citationRateDelta: null, ...o,
})
const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent?.replace(/[▲▼]/g, '').trim())
const rows = () => screen.queryAllByTestId('aeo-row')

// The full column list, pinned whole: the outline's screenshots (Domain type and "<brand> mentioned" in the socials tables, Domain type in URL
// gaps) plus the team feedback 2026-11-12 (no Retrieved; Retrievals, Total citations, Citation rate last).
describe('columns (the outline screenshots and the team feedback 2026-11-12)', () => {
  it('the socials tables: #, URL, URL type, Domain type, <own brand> mentioned, Mentions, Retrievals, Total citations, Citation rate; no Retrieved', () => {
    render(<AeoTable kind="socials" rows={[social(0)]} brands={BRANDS} showChange={false} />)
    expect(headers()).toEqual(['#', 'URL', 'URL type', 'Domain type', 'Example mentioned', 'Mentions', 'Retrievals', 'Total citations', 'Citation rate'])
    expect(screen.queryByText(/Retrieved/)).toBeNull()
  })
  it('URL Gaps: #, URL, URL type, Domain type, Mentions, Citation share, Citation position, Retrievals, Total citations, Citation rate', () => {
    render(<AeoTable kind="gaps" rows={[gap(0)]} brands={BRANDS} showChange={false} />)
    expect(headers()).toEqual(['#', 'URL', 'URL type', 'Domain type', 'Mentions', 'Citation share', 'Citation position', 'Retrievals', 'Total citations', 'Citation rate'])
  })
  it('the export prints the same columns', () => {
    render(<ExportModeProvider><AeoTable kind="socials" rows={[social(0)]} brands={BRANDS} showChange={false} /></ExportModeProvider>)
    expect(headers()).toEqual(['#', 'URL', 'URL type', 'Domain type', 'Example mentioned', 'Mentions', 'Retrievals', 'Total citations', 'Citation rate'])
  })
  it('with no own brand in the list, the column reads "Your brand mentioned"', () => {
    render(<AeoTable kind="socials" rows={[social(0)]} brands={BRANDS.filter((b) => !b.isOwn)} showChange={false} />)
    expect(headers()).toContain('Your brand mentioned')
  })
})

describe('the two screenshot columns', () => {
  it('Domain type shows the row\'s domain type', () => {
    render(<AeoTable kind="gaps" rows={[gap(0, { domainType: 'Organic Social' })]} brands={BRANDS} showChange={false} />)
    expect(within(rows()[0]).getByTestId('aeo-domain-type').textContent).toBe('Organic Social')
  })
  it('<own brand> mentioned reads Yes or No from the row, in the competitor table too', () => {
    render(<AeoTable kind="socials" rows={[social(0, { ownBrandMentioned: true }), social(1, { ownBrandMentioned: false, isOwnChannel: false, ownerBrandId: 'b_globex' })]} brands={BRANDS} showChange={false} />)
    expect(rows().map((r) => within(r).getByTestId('aeo-mentioned').textContent)).toEqual(['Yes', 'No'])
  })
  it('URL Gaps has no mentioned column (a gap never mentions our own brand)', () => {
    render(<AeoTable kind="gaps" rows={[gap(0)]} brands={BRANDS} showChange={false} />)
    expect(screen.queryByTestId('aeo-mentioned')).toBeNull()
  })
})

describe('values', () => {
  it('citation rate shows as a whole percent and is not capped (220 on 145 is 152%); a null rate is the empty mark', () => {
    render(<AeoTable kind="gaps" rows={[gap(0, { totalCitations: 220, retrievals: 145, citationRate: 220 / 145 }), gap(1, { citationRate: null, retrievals: 0 })]} brands={BRANDS} showChange={false} />)
    const [a, b] = rows()
    expect(within(a).getByTestId('aeo-rate').textContent).toBe('152%')
    expect(within(b).getByTestId('aeo-rate').textContent).toBe(EMPTY_MARK)
  })
  it('a zero rate or share reads 0%, never 0.0%', () => {
    render(<AeoTable kind="gaps" rows={[gap(0, { citationRate: 0, totalCitations: 0, citationShare: 0 })]} brands={BRANDS} showChange={false} />)
    expect(screen.getByTestId('aeo-rate').textContent).toBe('0%')
    expect(screen.getByTestId('aeo-share').textContent).toBe('0%')
  })
  it('citation share is a percent and a missing citation position is the empty mark', () => {
    render(<AeoTable kind="gaps" rows={[gap(0, { citationShare: 0.25 }), gap(1, { citationPosition: null })]} brands={BRANDS} showChange={false} />)
    expect(rows().map((r) => within(r).getByTestId('aeo-share').textContent)).toEqual(['25%', '50%'])
    expect(rows().map((r) => within(r).getByTestId('aeo-position').textContent)).toEqual(['2.5', EMPTY_MARK])
  })
  it('the URL links out to the source, safely, with its title and channel', () => {
    render(<AeoTable kind="socials" rows={[social(0)]} brands={BRANDS} showChange={false} />)
    const link = screen.getByRole('link', { name: 'Post 0' })
    expect(link.getAttribute('href')).toBe('https://www.linkedin.com/pulse/post-0')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    // our own channel carries a star; a competitor's channel does not
    expect(screen.getByText('★ Channel 0')).toBeTruthy()
  })
  it('a competitor channel has no star', () => {
    render(<AeoTable kind="socials" rows={[social(0, { isOwnChannel: false, ownerBrandId: 'b_globex', channelTitle: 'Globex Life' })]} brands={BRANDS} showChange={false} />)
    expect(screen.getByText('Globex Life')).toBeTruthy()
  })
  it('a URL that is not http or https is shown as text, never as a link', () => {
    render(<AeoTable kind="socials" rows={[social(0, { url: 'javascript:alert(1)', title: 'Bad' })]} brands={BRANDS} showChange={false} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Bad')).toBeTruthy()
  })
  it('Mentions shows one dot per brand id in that brand\'s color, own brand first, grey for a brand with no color (Review Focus 5)', () => {
    render(<AeoTable kind="socials" rows={[social(0, { mentionedBrandIds: 'b_own|b_globex|b_nocolor', mentionedBrandNames: 'Example|Globex|Initech', mentionedBrandCount: 3 })]} brands={BRANDS} showChange={false} />)
    const dots = screen.getAllByTestId('aeo-mention-dot')
    expect(dots.map((d) => d.getAttribute('title'))).toEqual(['Example', 'Globex', 'Initech'])
    expect(dots.map((d) => (d as HTMLElement).style.backgroundColor)).toEqual(['rgb(96, 253, 255)', 'rgb(255, 138, 61)', 'rgb(138, 138, 138)'])
    expect(CHART_COLORS.neutral).toBe('#8A8A8A')
    expect(screen.getByTestId('aeo-mention-count').textContent).toBe('3')
  })
  it('a row with no mentioned brand shows no dots and a count of 0', () => {
    render(<AeoTable kind="socials" rows={[social(0, { mentionedBrandIds: null, mentionedBrandNames: null, mentionedBrandCount: 0 })]} brands={BRANDS} showChange={false} />)
    expect(screen.queryAllByTestId('aeo-mention-dot')).toEqual([])
    expect(screen.getByTestId('aeo-mention-count').textContent).toBe('0')
  })
  it('changes show only when asked (Month): retrievals and citations as signed counts, the rate in points; a null change shows nothing', () => {
    const { unmount } = render(<AeoTable kind="socials" rows={[social(0), social(1, { retrievalsDelta: null, totalCitationsDelta: null, citationRateDelta: null })]} brands={BRANDS} showChange />)
    const [a, b] = rows()
    expect(within(a).getAllByTestId('aeo-change').map((c) => c.textContent)).toEqual(['+5', '-2', '+12 pts'])
    expect(within(b).queryAllByTestId('aeo-change')).toEqual([])
    unmount()
    render(<AeoTable kind="socials" rows={[social(0)]} brands={BRANDS} showChange={false} />)
    expect(screen.queryAllByTestId('aeo-change')).toEqual([])
  })
  it('no rows shows the empty state', () => {
    render(<AeoTable kind="socials" rows={[]} brands={BRANDS} showChange={false} />)
    expect(screen.getByText(TABLE_EMPTY)).toBeTruthy()
  })
})

describe('paging, search and sort', () => {
  const thirty = Array.from({ length: 30 }, (_, i) => social(i))
  it('14 rows a page, with the count and previous and next', () => {
    render(<AeoTable kind="socials" rows={thirty} brands={BRANDS} showChange={false} />)
    expect(rows()).toHaveLength(14)
    expect(screen.getByText('Showing 1 to 14 of 30')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByText('Showing 15 to 28 of 30')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByText('Showing 29 to 30 of 30')).toBeTruthy()
    expect(rows()).toHaveLength(2)
    expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }))
    expect(screen.getByText('Showing 15 to 28 of 30')).toBeTruthy()
  })
  it('search narrows by URL, title and channel, ignoring case, and returns to page 1', () => {
    render(<AeoTable kind="socials" rows={thirty} brands={BRANDS} showChange={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    const box = screen.getByRole('searchbox')
    fireEvent.change(box, { target: { value: 'POST-12' } })
    expect(rows()).toHaveLength(1)
    expect(screen.getByText('Showing 1 to 1 of 1')).toBeTruthy()
    fireEvent.change(box, { target: { value: 'post 2' } })
    expect(rows().length).toBe(11) // Post 2 and Post 20 to 29, by title
    fireEvent.change(box, { target: { value: 'channel 7' } })
    expect(rows()).toHaveLength(1)
    fireEvent.change(box, { target: { value: 'nothing like this' } })
    expect(screen.getByText(TABLE_EMPTY)).toBeTruthy()
  })
  it('a column sorts numerically, highest first, then lowest first', () => {
    render(<AeoTable kind="socials" rows={[social(0, { totalCitations: 9 }), social(1, { totalCitations: 100 }), social(2, { totalCitations: 10 })]} brands={BRANDS} showChange={false} />)
    const cites = () => rows().map((r) => within(r).getByTestId('aeo-citations').textContent)
    expect(cites()).toEqual(['9', '100', '10'])
    fireEvent.click(screen.getByRole('button', { name: /Total citations/ }))
    expect(cites()).toEqual(['100', '10', '9'])
    fireEvent.click(screen.getByRole('button', { name: /Total citations/ }))
    expect(cites()).toEqual(['9', '10', '100'])
  })
  it('a null rate sorts last whichever way', () => {
    render(<AeoTable kind="socials" rows={[social(0, { citationRate: null }), social(1, { citationRate: 0.5 }), social(2, { citationRate: 0.2 })]} brands={BRANDS} showChange={false} />)
    const rates = () => rows().map((r) => within(r).getByTestId('aeo-rate').textContent)
    fireEvent.click(screen.getByRole('button', { name: /Citation rate/ }))
    expect(rates()).toEqual(['50%', '20%', EMPTY_MARK])
    fireEvent.click(screen.getByRole('button', { name: /Citation rate/ }))
    expect(rates()).toEqual(['20%', '50%', EMPTY_MARK])
  })
})

// Feedback 2026-12-01 (spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.4): at most 50 rows after search and sort, and a sort shows that
// column's own best 50, so a row strong on one metric but low in the table's order is still reachable.
describe('the top 50', () => {
  // 120 gap rows: the table's order is by rank; ranks 71 to 120 are the most cited (rank 120 most of all); only ranks 10 (4) and 90 (1.2) have a position.
  const many = Array.from({ length: 120 }, (_, i) => gap(i, { totalCitations: i >= 70 ? i : 0, citationPosition: i === 89 ? 1.2 : i === 9 ? 4 : null }))
  it('no sort: the first 50 by rank, 14 a page, and the pager names the full count', () => {
    render(<AeoTable kind="gaps" rows={many} brands={BRANDS} showChange={false} />)
    expect(screen.getByText('Showing 1 to 14 of 50 (top 50 of 120)')).toBeTruthy()
    expect(rows()[0].textContent).toContain('Thread 0')
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByText('Showing 43 to 50 of 50 (top 50 of 120)')).toBeTruthy()
  })
  it('sorting a column shows that column\'s best 50, even rows past rank 50', () => {
    render(<AeoTable kind="gaps" rows={many} brands={BRANDS} showChange={false} />)
    fireEvent.click(screen.getByRole('button', { name: /Total citations/ }))
    const cites = () => rows().map((r) => within(r).getByTestId('aeo-citations').textContent)
    expect(cites().slice(0, 3)).toEqual(['119', '118', '117'])
    expect(screen.getByText('Showing 1 to 14 of 50 (top 50 of 120)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Total citations/ }))
    expect(cites().slice(0, 2)).toEqual(['70', '71']) // the same 50, lowest first
  })
  it('citation position sorts best first on the first click (1 is best), missing positions last', () => {
    render(<AeoTable kind="gaps" rows={many} brands={BRANDS} showChange={false} />)
    fireEvent.click(screen.getByRole('button', { name: /Citation position/ }))
    expect(within(rows()[0]).getByTestId('aeo-position').textContent).toBe('1.2')
    expect(rows()[0].textContent).toContain('Thread 89')
  })
  it('the server\'s full count is shown when it sent fewer rows than the table had', () => {
    render(<AeoTable kind="gaps" rows={many.slice(0, 60)} total={932} brands={BRANDS} showChange={false} />)
    expect(screen.getByText('Showing 1 to 14 of 50 (top 50 of 932)')).toBeTruthy()
  })
  // Issue #577 (Paul, #572 review): a search only covers the rows sent, so the pager says so while searching, and a search that finds
  // nothing never claims the URL is not in the window.
  it('a search finds matches among the rows sent, at most 50, and the pager says the search covers only the top 50', () => {
    render(<AeoTable kind="gaps" rows={many} brands={BRANDS} showChange={false} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'thread 1' } }) // Thread 1, 10 to 19, 100 to 119: 31
    expect(screen.getByText('Showing 1 to 14 of 31 (search covers the top 50 by any column, not all 120)')).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'r/x' } }) // every row
    expect(screen.getByText('Showing 1 to 14 of 50 (search covers the top 50 by any column, not all 120)')).toBeTruthy()
  })
  it('a search with no match in a cut table says it looked in the top 50, never that the URL is not in the window', () => {
    render(<AeoTable kind="gaps" rows={many.slice(0, 60)} total={932} brands={BRANDS} showChange={false} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing like this' } })
    expect(screen.getByText(SEARCH_CUT_EMPTY)).toBeTruthy()
    expect(screen.queryByText(TABLE_EMPTY)).toBeNull()
  })
  it('a search in a table that was not cut keeps today\'s wording', () => {
    render(<AeoTable kind="gaps" rows={many.slice(0, 50)} brands={BRANDS} showChange={false} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'thread 1' } }) // Thread 1, 10 to 19: 11
    expect(screen.getByText('Showing 1 to 11 of 11')).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing like this' } })
    expect(screen.getByText(TABLE_EMPTY)).toBeTruthy()
  })
  it('a table of 50 or fewer shows every row and no full count', () => {
    render(<AeoTable kind="gaps" rows={many.slice(0, 50)} brands={BRANDS} showChange={false} />)
    expect(screen.getByText('Showing 1 to 14 of 50')).toBeTruthy()
  })
})

describe('the PDF export (Review Focus 4)', () => {
  it('prints the first page and says how many there are, with no search box and no pager buttons', () => {
    const many = Array.from({ length: 987 }, (_, i) => social(i))
    render(<ExportModeProvider><AeoTable kind="socials" rows={many} brands={BRANDS} showChange={false} /></ExportModeProvider>)
    expect(rows()).toHaveLength(14)
    // Feedback 2026-12-01: at most the top 50, and the pager says how many there were.
    expect(screen.getByText('Showing 1 to 14 of 50 (top 50 of 987)')).toBeTruthy()
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByRole('button', { name: /page/ })).toBeNull()
  })
  // A row never splits across two PDF pages (staging PDF 2026-12-02: row 5 of Renaissance Only Socials printed its title on page 4 and its
  // link on page 5). The export keeps a [data-export-row] whole (app/export/export-theme.css:44), as every other report table does.
  it('in the PDF every row is kept whole across pages; on screen no row carries the mark', () => {
    const many = Array.from({ length: 20 }, (_, i) => social(i))
    const { unmount } = render(<ExportModeProvider><AeoTable kind="socials" rows={many} brands={BRANDS} showChange={false} /></ExportModeProvider>)
    expect(rows()).toHaveLength(14)
    for (const r of rows()) expect(r.getAttribute('data-export-row')).toBe('')
    unmount()
    render(<AeoTable kind="socials" rows={many} brands={BRANDS} showChange={false} />)
    for (const r of rows()) expect(r.hasAttribute('data-export-row')).toBe(false)
  })
  // The PDF's content box is 979 px wide (lib/export/render-pdf.ts:8) and cannot scroll sideways. Measured on the export page, 2026-11-13: at
  // the screen layout the tables needed 1,041 to 1,166 px, so their right columns were cut off (URL Gaps already was, at 1,089 px, before the
  // two screenshot columns). With these three print-only limits the widest needs 901 px, and still 901 px with 20 brands mentioned.
  it('in the PDF the URL column is capped at 220 px and may break a long word, cells are padded 8 px, and the Mentions dots wrap', () => {
    const { container } = render(<ExportModeProvider><AeoTable kind="gaps" rows={[gap(0)]} brands={BRANDS} showChange={false} /></ExportModeProvider>)
    const urlCell = within(rows()[0]).getAllByRole('cell')[1]
    expect(urlCell.className).toContain('max-w-[220px]')
    expect(urlCell.className).toContain('[overflow-wrap:anywhere]')
    for (const c of container.querySelectorAll('th, td')) expect(c.className).toContain('px-2')
    expect(screen.getAllByTestId('aeo-mention-dot')[0].parentElement!.className).toContain('flex-wrap')
  })
  it('on screen the layout is unchanged: a 360 px URL column, 12 px padding, dots on one line', () => {
    const { container } = render(<AeoTable kind="gaps" rows={[gap(0)]} brands={BRANDS} showChange={false} />)
    const urlCell = within(rows()[0]).getAllByRole('cell')[1]
    expect(urlCell.className).toContain('max-w-[360px]')
    expect(urlCell.className).not.toContain('overflow-wrap')
    for (const c of container.querySelectorAll('th, td')) expect(c.className).toContain('px-3')
    expect(screen.getAllByTestId('aeo-mention-dot')[0].parentElement!.className).not.toContain('flex-wrap')
  })
})
