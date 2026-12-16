import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { evidenceSchema, liveReportSource } from '@/lib/aeo-opportunity-model/evidence'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import { oldWords } from '@/lib/aeo-opportunity-model/old-words.test-support'
import { buildReport, makePresentation, savedSource, type Presentation } from '@/lib/aeo-opportunity-model/presentation'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { OpportunityReportPdf } from './report-pdf'

const chart = vi.hoisted(() => vi.fn())
vi.mock('@/components/charts/line-chart', () => ({ LineChart: (props: object) => { chart(props); return <div data-testid="chart" /> } }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({ markOpportunityPresentedAction: vi.fn() }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

const row = (n: number, topic: string | null, matchStatus: 'checked' | 'suggested' = 'checked') => ({
  promptId: `p${n}`, topic, visibility: 0.4, profoundTerm: `term ${n}`, profoundVolume: 1000 * n, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus,
})
const evidence = (rows: ReturnType<typeof row>[], over: object = {}) => evidenceSchema.parse({
  version: 2, pitch: { id: 'or_now', name: 'INTERNAL pitch name' }, brandName: 'Now Sports', setupRevision: 5, loadedAt: '2026-12-08T10:00:00.000Z',
  peec: { startDate: '2026-11-08', endDate: '2026-12-07', engines: ['ChatGPT', 'Gemini'] },
  profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
  ahrefs: { retrievedAt: null, units: null, requests: [] },
  observed: { promptCount: rows.length, zeroCount: 0, meanVisibility: 0.4, visibleChats: 5, totalChats: 20 },
  competitors: { status: 'none-tracked' }, rows, ...over,
})
const inputs = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5 } as const
const prospect = { project: 'INTERNAL project name', brand: 'Now Sports', domain: 'nowfoods.test', market: 'US' } as const
const two = [row(1, 'Protein'), row(2, 'Creatine')]
function live(rows = two, over: { inputs?: object; prospect?: object; evidence?: object; rates?: false } = {}): Presentation {
  const ev = evidence(rows, over.evidence)
  const typed = { ...inputs, ...over.inputs }
  const who = { ...prospect, ...over.prospect }
  return makePresentation(who, typed, buildReport(liveReportSource(ev), typed, MODEL_RATES), savedSource(ev, MODEL_RATES), over.rates === false ? undefined : { id: 'a'.repeat(64), rates: MODEL_RATES })
}
const sample = () => makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES))
const show = (p: Presentation) => render(<OpportunityReportPdf presentation={p} savedOn="December 16, 2026" />)
const region = (name: string) => screen.getByRole('region', { name })
const marked = (el: Element, mark: string) => el.closest(`[${mark}]`) !== null

it('the header has the Avenue Z logo, the title, the brand, the domain, the country, the length and the saved date', () => {
  show(live())
  const header = within(screen.getByRole('banner'))
  expect(header.getByAltText('Avenue Z')).toHaveAttribute('src', '/logos/AvenueZ_White.png')
  expect(header.getByText('AEO Opportunity Report')).toBeVisible()
  expect(header.getByRole('heading', { level: 1, name: 'Now Sports' })).toBeVisible()
  expect(header.getByText('nowfoods.test · United States · 12-month model')).toBeVisible()
  expect(header.getByText('Saved December 16, 2026')).toBeVisible()
})

it('never prints the project name or the Peec pitch name, which are internal', () => {
  show(live())
  expect(document.body.textContent).not.toContain('INTERNAL')
})

it('has no control, link or form on it: it is paper', () => {
  show(live())
  for (const role of ['button', 'link', 'textbox', 'radio']) expect(screen.queryByRole(role)).toBeNull()
  expect(document.querySelector('details')).toBeNull()
})

it('shows the same figures as the saved version: headline, projection on its scenario, and the comparison', () => {
  const p = live(two, { inputs: { scenario: 'High' } })
  show(p)
  for (const stat of p.report.summary) expect(screen.getAllByText(stat.value).length).toBeGreaterThan(0)
  const projection = within(region('Where visibility could go'))
  expect(projection.getByText(p.report.results.High.values.visibility)).toBeVisible()
  expect(projection.getByText('High scenario')).toBeVisible()
  expect(projection.getByText('Modeled value at stake, not guaranteed traffic, customers, or revenue.')).toBeVisible()
  expect(projection.getByText(/one-time Peec snapshot, not a trend/)).toBeVisible()
  expect(chart.mock.calls[0][0].data).toEqual(p.report.results.High.points)
  const comparison = within(region('Scenario comparison'))
  expect(comparison.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['12 months', 'Low', 'Base', 'High'])
  expect(comparison.getByText('Modeled value at stake, not guaranteed traffic, customers, or revenue.')).toBeVisible()
})

// New business call, 2026-12-16, and Paul's review of its spec: the PDF is what a prospect keeps, so its line has the amount.
// Paul's review of #822: staff enter the client's own LTV when they know it, so the line never calls it an industry average.
const LTV_LINE = "Added value on top of today's visibility, using an LTV of "
it.each([[0, '$0.'], [220, '$220.'], [220.5, '$220.50.'], [1250, '$1,250.']])('an LTV of %s prints in the line under the value, unrounded, in a new version and one saved under the old name', (lifetimeRevenue, amount) => {
  const built = live(two, { inputs: { lifetimeRevenue } })
  for (const version of [built, oldWords(built)]) {
    show(version)
    const projection = within(region('Where visibility could go'))
    expect(projection.getByText('Incremental modeled value')).toBeVisible()
    expect(projection.getByText(LTV_LINE + amount)).toBeVisible()
    expect(projection.queryByText(/the entered LTV|industry average/)).toBeNull()
    cleanup()
  }
})

it('a sample has the amount too, and the old names are nowhere in a new version', () => {
  for (const version of [sample(), live()]) {
    show(version)
    expect(within(region('Where visibility could go')).getByText(`${LTV_LINE}$250.`)).toBeVisible()
    expect(within(region('Scenario comparison')).getByText('Incremental modeled value')).toBeVisible()
    expect(within(region('Topics with the most opportunity')).getByText('Base incremental modeled value (monthly, directional)')).toBeVisible()
    for (const old of [/modeled commercial value/i, /base commercial value/i]) expect(screen.queryByText(old)).toBeNull()
    cleanup()
  }
})

it('with demand missing the headline is Modeled visits, and the LTV line stays off it', () => {
  show(live([{ ...row(1, 'Protein'), profoundTerm: null, profoundVolume: null, matchStatus: null } as never]))
  const projection = within(region('Where visibility could go'))
  expect(projection.getByText('Modeled visits')).toBeVisible()
  expect(projection.queryByText(/LTV/)).toBeNull()
})

it('an old version with no LTV leads with its search value and its own line, as stored', () => {
  show(live(two, { inputs: { lifetimeRevenue: null } }))
  const projection = within(region('Where visibility could go'))
  expect(projection.getByText('Equivalent search value')).toBeVisible()
  expect(projection.getByText('Scenario estimate using the entered industry average CPC.')).toBeVisible()
  expect(projection.queryByText(/LTV/)).toBeNull()
})

it('a 24 month version says 24 everywhere and 12 nowhere', () => {
  show(live(two, { inputs: { horizonMonths: 24 } }))
  expect(screen.getByText(/24-month model$/)).toBeVisible()
  expect(screen.getByText('24 months', { selector: 'td' })).toBeVisible()
  expect(document.body.textContent).not.toMatch(/12[- ]month|month 12|months 1–12/)
})

it('a UK version names the country', () => {
  show(live(two, { prospect: { market: 'GB' }, evidence: { profound: { month: '2026-11', region: 'UK', platform: 'chatgpt.com', matchType: 'phrase_match' } } }))
  expect(screen.getByText('nowfoods.test · United Kingdom · 12-month model')).toBeVisible()
})

it('only a sample says Sample data', () => {
  show(sample())
  expect(screen.getByText('Sample data')).toBeVisible()
  cleanup()
  show(live())
  expect(screen.queryByText('Sample data')).toBeNull()
})

const LABEL = 'Based on suggested matches, not yet checked.'
it('says the matches were suggested whenever any was, with or without topics, and never on a sample', () => {
  const p = live([row(1, 'Protein', 'suggested'), row(2, 'Creatine')])
  show(p)
  expect(screen.getAllByText(LABEL)).toHaveLength(1)
  cleanup()
  delete (p.report.evidence as { topics?: unknown }).topics
  show(p)
  expect(screen.getAllByText(LABEL)).toHaveLength(1)
  for (const none of [live(), sample()]) { cleanup(); show(none); expect(screen.queryByText(LABEL)).toBeNull() }
})

it('keeps the old source notes of a live version', () => {
  show(live(two, { evidence: { peec: { startDate: '2026-10-02', endDate: '2026-10-31', engines: ['ChatGPT'] } } }))
  expect(screen.getByText('Peec visibility is from October 31, 2026, more than 30 days ago.')).toBeVisible()
})

const TOPICS = 'Topics with the most opportunity'
it('prints up to 10 topics whole, and past 10 the first 10 with a line that says so', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1, `Topic ${i + 1}`))
  show(live(many(10)))
  expect(within(region(TOPICS)).getAllByRole('row')).toHaveLength(11)
  expect(screen.queryByText(/Showing the top/)).toBeNull()
  cleanup()
  const p = live(many(12))
  show(p)
  expect(within(region(TOPICS)).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(p.report.evidence.topics!.slice(0, 10).map((t) => t.topic))
  expect(screen.getByText('Showing the top 10 of 12 topics.')).toBeVisible()
})

it('leaves the topics out when Uncategorized is the only one, and keeps a mix that has one', () => {
  show(live([row(1, null), row(2, null)]))
  expect(screen.queryByText(TOPICS)).toBeNull()
  cleanup()
  show(live([row(1, 'Protein'), row(2, null)]))
  expect(within(region(TOPICS)).getAllByRole('rowheader')).toHaveLength(2)
})

it('the panel speaks to the prospect: Entered by Avenue Z, never You entered, with how it is calculated printed open', () => {
  const p = live()
  show(p)
  const panel = within(region('Assumptions and sources'))
  expect(panel.getByRole('heading', { name: 'Entered by Avenue Z' })).toBeVisible()
  expect(within(panel.getByRole('row', { name: /Industry average LTV/ })).getAllByRole('cell').map((c) => c.textContent)).toEqual(['$250.00', 'Entered by Avenue Z'])
  expect(document.body.textContent).not.toContain('You entered')
  expect(panel.getByRole('heading', { name: "How it's calculated" })).toBeVisible()
  for (const note of p.report.evidence.methodology) expect(screen.getAllByText(note)).toHaveLength(1)
})

it('a version with no panel data, and a sample, show Saved assumptions and the methodology in its place', () => {
  for (const p of [live(two, { rates: false }), sample()]) {
    show(p)
    expect(screen.queryByText('Assumptions and sources')).toBeNull()
    expect(within(region('Saved assumptions')).getByText('$250.00')).toBeVisible()
    const methodology = region('Methodology')
    for (const note of p.report.evidence.methodology) expect(within(methodology).getByText(note)).toBeVisible()
    expect([marked(region('Saved assumptions'), 'data-export-block'), marked(methodology, 'data-export-block')]).toEqual([true, true])
    cleanup()
  }
})

it('an older version with no topics has no topics block and no priorities list', () => {
  const p = live()
  delete (p.report.evidence as { topics?: unknown }).topics
  show(p)
  expect(screen.queryByText(TOPICS)).toBeNull()
  expect(screen.queryByText('Base topic priorities')).toBeNull()
  expect(region('Assumptions and sources')).toBeVisible()
})

it('marks what may not split across pages, and where a long table may', () => {
  show(live())
  for (const el of [screen.getByRole('banner'), screen.getAllByText('Current AI visibility')[0], region('Where visibility could go'), region('Scenario comparison')]) expect(marked(el, 'data-export-block')).toBe(true)
  for (const name of [TOPICS, 'Assumptions and sources']) {
    const card = region(name)
    expect(marked(card, 'data-export-block')).toBe(false)
    const tables = [...card.querySelectorAll('table')]
    expect(tables.length).toBeGreaterThan(0)
    for (const table of tables) {
      expect(table.parentElement).toHaveAttribute('data-export-table')
      for (const tr of table.querySelectorAll('tbody tr')) expect(tr).toHaveAttribute('data-export-row')
    }
    expect(within(card).getByRole('heading', { level: 2 })).toHaveAttribute('data-export-keep-with-next')
    for (const h of within(card).queryAllByRole('heading', { level: 3 })) expect(marked(h, 'data-export-keep-with-next') || marked(h, 'data-export-block')).toBe(true)
  }
  expect(within(region(TOPICS)).getByText(/^Directional, to rank topics/)).toHaveAttribute('data-export-keep-with-next')
})

it.each([['GB', 'UK'], ['CA', 'CAN']] as const)('a %s PDF says its dollars are U.S. dollars beside the projection, the comparison and the topics, and a U.S. one or a sample does not', (market, code) => {
  const line = 'Modeled value at stake, not guaranteed traffic, customers, or revenue. Dollar figures are in U.S. dollars.'
  show(live(two, { prospect: { market }, evidence: { profound: { month: '2026-11', region: code, platform: 'chatgpt.com', matchType: 'phrase_match' } } }))
  for (const name of ['Where visibility could go', 'Scenario comparison', 'Topics with the most opportunity']) expect(within(region(name)).getByText(line)).toBeVisible()
  for (const other of [live(), sample()]) { cleanup(); show(other); expect(document.body).not.toHaveTextContent('U.S. dollars') }
})
