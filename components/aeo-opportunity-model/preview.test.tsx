import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { buildReport, makePresentation, presentationSchema, savedSource, type SavedSource } from '@/lib/aeo-opportunity-model/presentation'
import { evidenceSchema, liveReportSource } from '@/lib/aeo-opportunity-model/evidence'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import { oldWords } from '@/lib/aeo-opportunity-model/old-words.test-support'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { SavedOpportunityPresentation } from './preview'
import { panelEntries } from './sources-panel'

// The old long working page's tests (OpportunityModelPreview) were retired with it in Task 16. Its behaviour now lives in
// the four steps and their tests (step-*.test.tsx, flow.test.tsx).
vi.mock('@/components/charts/line-chart', () => ({ LineChart: () => <div /> }))
const { mark, review } = vi.hoisted(() => ({ mark: vi.fn(), review: vi.fn() }))
// Next's Link drops `prefetch` from the DOM, so the mock writes it out to be read.
vi.mock('next/link', () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean | null }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>{children}</a>
  ),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({ markOpportunityPresentedAction: mark, reviewOpportunityVersionAction: review }))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

it('renders the stored figures and records that staff presented them', async () => {
  const inputs = { scenario: 'High', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null } as const
  const report = buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES)
  report.results!.High.values.visibility = '44.38%'
  const presentation = makePresentation({ project: 'Earlier walkthrough', brand: 'Example', domain: 'example.test', market: 'US' }, inputs, report)
  mark.mockResolvedValue({ ok: true })
  render(<SavedOpportunityPresentation id="test-version" presentation={presentation} isPresented={false} review={null} />)
  const projection = within(screen.getByRole('region', { name: 'Where visibility could go' }))
  expect(projection.getByText('44.38%')).toBeVisible()
  expect(projection.getByText('Modeled value at stake, not guaranteed traffic, customers, or revenue.')).toBeVisible()
  // Brief p.5: a saved version carries the same two interpretation lines as the live results.
  expect(projection.getByText('Current visibility is a one-time Peec snapshot, not a trend. Profound demand is directional and topic-level, not exact volume for each prompt.')).toBeVisible()
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.queryByRole('radio')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Mark presented' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Presented')
  expect(mark).toHaveBeenCalledWith('test-version')
})

// ---- Item B1 (review of e4675af1): one name per figure across Results and the saved view ----
it('item B1: the saved view uses the names Results uses, for a version stored with the older labels too', () => {
  const inputs = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null } as const
  const report = buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES)
  // The labels a version saved at 2101eb88 stores, in the same three places.
  const older = ['Observed visibility', 'Starting monthly AI demand', 'Positive demand coverage']
  report.summary = report.summary.map((stat, index) => ({ ...stat, label: older[index] }))
  render(<SavedOpportunityPresentation id="test-version" presentation={makePresentation(savedProspect, inputs, report)} isPresented review={null} />)
  expect(screen.getAllByRole('term').slice(0, 3).map((term) => term.textContent)).toEqual(['Current AI visibility', 'Monthly AI demand', 'Demand coverage'])
  for (const label of older) expect(screen.queryByText(label)).toBeNull()
  expect(screen.getByRole('region', { name: 'Where visibility could go' })).toBeVisible()
  expect(screen.queryByRole('region', { name: 'Visibility projection' })).toBeNull()
  // Summary!A18 names the table "Scenario comparison"; Results uses it too.
  const table = within(screen.getByRole('region', { name: 'Scenario comparison' })).getByRole('table')
  expect(within(table).getAllByRole('columnheader')[0]).toHaveTextContent('12 months')
})

// ---- the saved view's helpers, restored from the retired preview tests (1ed7ce0a, Task 16 fix round 1) ----
const savedProspect = { project: 'Earlier walkthrough', brand: 'Example', domain: 'example.test', market: 'US' } as const
function saved(inputs: { scenario: 'Low' | 'Base' | 'High'; lifts: { Low: number; Base: number; High: number }; lifetimeRevenue: number | null; costPerClick: number | null }) {
  const presentation = makePresentation(savedProspect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES))
  return render(<SavedOpportunityPresentation id="test-version" presentation={presentation} isPresented review={null} />)
}
function metricRow(metric: string) {
  const table = within(screen.getByRole('region', { name: 'Scenario comparison' })).getByRole('table')
  return within(table).getByRole('row', { name: new RegExp(`^${metric}`) })
}

it('keeps the evidence details closed until opened, with the Ahrefs fallback row for a missing Profound observation', () => {
  saved({ scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null })
  const evidence = screen.getByText('Evidence and demand mappings').closest('details')
  expect(evidence).not.toHaveAttribute('open')
  fireEvent.click(screen.getByText('Evidence and demand mappings'))
  expect(evidence).toHaveAttribute('open')
  const fallback = within(evidence!).getByRole('row', { name: /^Supplement certification/ })
  expect(within(fallback).getByText('No observation')).toBeVisible()
  expect(within(fallback).getByText('Ahrefs fallback')).toBeVisible()
  expect(within(fallback).getByText('220')).toBeVisible()
  expect(screen.queryByRole('button', { name: /share|publish|send|export/i })).toBeNull()
})

it('says when the shown scenario reaches the 100% visibility cap', () => {
  saved({ scenario: 'High', lifts: { Low: 10, Base: 20, High: 100 }, lifetimeRevenue: null, costPerClick: null })
  expect(screen.getByText('High reaches the 100% visibility cap.')).toBeVisible()
  cleanup()
  saved({ scenario: 'Base', lifts: { Low: 10, Base: 20, High: 100 }, lifetimeRevenue: null, costPerClick: null })
  expect(screen.queryByText(/reaches the 100% visibility cap/)).toBeNull()
})

it('the comparison shows a dash for a figure that was not entered and $0 for a real zero cost per click', () => {
  saved({ scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: 0 })
  expect(within(metricRow('Incremental modeled value')).getAllByText('—')).toHaveLength(3)
  expect(within(metricRow('Equivalent search value')).getAllByText('$0')).toHaveLength(3)
  cleanup()
  // Clarity round 2: whole dollars on screen (the stored strings keep their cents).
  saved({ scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 1000, costPerClick: 4 })
  expect(within(metricRow('Equivalent search value')).getByText('$244,119')).toBeVisible()
  expect(within(metricRow('Incremental modeled value')).getByText('$6,957,389')).toBeVisible()
})

it('clarity round 2: a saved version stored with cents shows whole dollars and whole customers, its entered LTV and CPC keep cents', () => {
  saved({ scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5 })
  const projection = within(screen.getByRole('region', { name: 'Where visibility could go' }))
  expect(projection.getByText('$1,739,347')).toBeVisible()
  // Paul review fix 5: customers keep one decimal, as the sheet shows them (stored 6,957.39 and 3,478.69).
  expect(within(metricRow('Modeled customers')).getByText('6,957.4')).toBeVisible()
  expect(within(metricRow('Modeled customers')).getByText('3,478.7')).toBeVisible()
  expect(within(metricRow('Modeled visits')).getByText('61,030')).toBeVisible()
  expect(screen.queryByText('$1,739,347.23')).toBeNull()
  // Protein powder, the sample's top topic: 36,507.6 x 6.4% x 11.4% x $250 = $66,589.82, in whole dollars.
  expect(within(screen.getByRole('region', { name: 'Topics with the most opportunity' })).getByText('$66,590')).toBeVisible()
  expect(screen.getAllByText('$250.00').length).toBeGreaterThan(0)
  expect(screen.getAllByText('$1.50').length).toBeGreaterThan(0)
})

// ---- Round A, item 2 (Thomas: option A): the saved page shows the topics table Results shows ----

// Item B2: Topic View!A4:F4 with each monthly column marked monthly (baseTopicPriority, model.ts).
const TOPIC_COLUMNS = ['Topic', 'Prompt count', 'Current visibility', 'Base addressable demand (monthly)', 'Base incremental exposure (monthly, directional)', 'Base incremental modeled value (monthly, directional)']
const TOPICS_NOTE = 'Directional, to rank topics, not a replacement for the 12-month totals. Each figure is an average month of the Base case, so the rows do not add up to those totals.'
const CAVEAT = 'Modeled value at stake, not guaranteed traffic, customers, or revenue.'
const base = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null } as const

it('item B2 and B3: the saved view says the topics are an average month and directional, and puts the caveat with both tables', () => {
  saved({ scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null })
  const topics = within(screen.getByRole('region', { name: 'Topics with the most opportunity' }))
  expect(topics.getByText(TOPICS_NOTE)).toBeVisible()
  expect(topics.getByText(CAVEAT)).toBeVisible()
  expect(within(screen.getByRole('region', { name: 'Scenario comparison' })).getByText(CAVEAT)).toBeVisible()
})

it('a version saved with topics shows the topics table in place of the priorities, with Results columns and Not available for a missing number', () => {
  const report = buildReport(SAMPLE_SOURCE, base, MODEL_RATES)
  expect(report.evidence.topics).toHaveLength(SAMPLE_SOURCE.groups.length)
  render(<SavedOpportunityPresentation id="test-version" presentation={makePresentation(savedProspect, base, report)} isPresented review={null} />)
  const topics = within(screen.getByRole('region', { name: 'Topics with the most opportunity' }))
  expect(topics.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(TOPIC_COLUMNS)
  const [row] = topics.getAllByRole('row').slice(1)
  const [shown] = report.evidence.topics!
  expect(within(row).getByRole('rowheader').textContent).toBe('Protein powder')
  // The sample has no visibility per group: stored as a dash, shown as Not available, like the missing value.
  expect(shown.visibility).toBe('\u2014')
  expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual([
    String(shown.promptCount), 'Not available', shown.demand, shown.exposure, 'Not available',
  ])
  // No lifetime revenue: Results shows Not available there too, never a dash or $0.00 (step-results.test.tsx, Brief p.5).
  expect(shown.value).toBe('\u2014')
  expect(screen.queryByText('Base topic priorities')).toBeNull()
})

it('a version saved before topics existed is unchanged: it shows its priorities and no topics table', () => {
  const report = buildReport(SAMPLE_SOURCE, base, MODEL_RATES)
  delete (report.evidence as { topics?: unknown }).topics
  render(<SavedOpportunityPresentation id="test-version" presentation={makePresentation(savedProspect, base, report)} isPresented review={null} />)
  expect(screen.getByText('Base topic priorities')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Topics with the most opportunity' })).toBeNull()
})

// ---- R33: the saved view shows the suggested label from the version's own count ----

const LABEL = 'Based on suggested matches, not yet checked.'
// A live version's source. Only suggestedCount matters here. savedSource stores it as the number of the version's
// evidence rows still 'suggested' at save time (presentation.ts:99), so > 0 is showsSuggestedLabel's rule (contract.ts:25).
const liveSource = (suggestedCount?: number): SavedSource => ({
  pitch: { id: 'pitch-1', name: 'Pitch' }, setupRevision: 1, loadedAt: '2026-12-08T10:00:00.000Z',
  peec: { startDate: '2026-11-01', endDate: '2026-11-30', engines: ['chatgpt'] },
  profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
  ahrefs: { retrievedAt: null, units: null, requestCount: 0 },
  ...(suggestedCount === undefined ? {} : { suggestedCount }),
  observed: { promptCount: 3, zeroCount: 1, meanVisibility: 0.2, visibleChats: 2, totalChats: 10 },
  groups: [],
})
function live(suggestedCount: number | undefined, topics = true) {
  const report = buildReport(SAMPLE_SOURCE, base, MODEL_RATES)
  if (!topics) delete (report.evidence as { topics?: unknown }).topics
  return render(<SavedOpportunityPresentation id="test-version" presentation={makePresentation(savedProspect, base, report, liveSource(suggestedCount))} isPresented review={null} />)
}

it('R33: a live version with topics and 2 suggested matches shows the label beside the topics table', () => {
  live(2)
  expect(screen.getByText(LABEL)).toBeVisible()
  expect(screen.getAllByText(LABEL)).toHaveLength(1)
  expect(screen.getByRole('region', { name: 'Topics with the most opportunity' })).toBeVisible()
})

it('R33: a live version with topics and 0 suggested matches shows no label', () => {
  live(0)
  expect(screen.getByRole('region', { name: 'Topics with the most opportunity' })).toBeVisible()
  expect(screen.queryByText(LABEL)).toBeNull()
})

it('R33: a live version with topics saved before suggestedCount existed shows no label', () => {
  live(undefined)
  expect(screen.getByRole('region', { name: 'Topics with the most opportunity' })).toBeVisible()
  expect(screen.queryByText(LABEL)).toBeNull()
})

it('R33: an old version with no topics is unchanged, priorities and no label, even with suggested matches', () => {
  live(2, false)
  expect(screen.getByText('Base topic priorities')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Topics with the most opportunity' })).toBeNull()
  expect(screen.queryByText(LABEL)).toBeNull()
})

it('R33: a sample version shows no label', () => {
  const report = buildReport(SAMPLE_SOURCE, base, MODEL_RATES)
  render(<SavedOpportunityPresentation id="test-version" presentation={makePresentation(savedProspect, base, report)} isPresented review={null} />)
  expect(screen.getByRole('region', { name: 'Topics with the most opportunity' })).toBeVisible()
  expect(screen.queryByText(LABEL)).toBeNull()
})

// ---- Staging issue B (2026-12-14): the saved view keeps Results' old-source warnings ----
// A saved version is a snapshot, so its age is measured from the evidence's loadedAt, never today: it reads the same each
// time it is opened, and the server and the browser render the same text. liveSource loads on 2026-12-08.
const STALE = /more than 30 days ago|newest full month/
function stored(source: Partial<SavedSource>) {
  const report = buildReport(SAMPLE_SOURCE, base, MODEL_RATES)
  return render(<SavedOpportunityPresentation id="test-version" presentation={makePresentation(savedProspect, base, report, { ...liveSource(0), ...source })} isPresented review={null} />)
}

it('issue B: a live version with old sources shows Results\' warnings near the top, measured from when it was loaded', () => {
  stored({
    peec: { startDate: '2026-10-02', endDate: '2026-10-31', engines: ['chatgpt'] },
    profound: { month: '2026-10', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
    ahrefs: { retrievedAt: '2026-11-01T09:00:00.000Z', units: 10, requestCount: 1 },
  })
  const peec = screen.getByText('Peec visibility is from October 31, 2026, more than 30 days ago.')
  expect(peec).toBeVisible()
  expect(screen.getByText('Profound demand is for October 2026, and November 2026 is the newest full month.')).toBeVisible()
  expect(screen.getByText('Ahrefs volume was checked November 1, 2026, more than 30 days ago.')).toBeVisible()
  // Above the figures, where Results puts them (step-results.tsx).
  const figures = screen.getByRole('region', { name: 'Where visibility could go' })
  expect(peec.compareDocumentPosition(figures) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('issue B: sources that were recent when the evidence was loaded show nothing, however long ago that was', () => {
  stored({
    loadedAt: '2025-03-10T12:00:00.000Z',
    peec: { startDate: '2025-02-08', endDate: '2025-03-09', engines: ['chatgpt'] },
    profound: { month: '2025-02', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
    ahrefs: { retrievedAt: '2025-03-10T11:00:00.000Z', units: 10, requestCount: 1 },
  })
  expect(screen.getByRole('region', { name: 'Where visibility could go' })).toBeVisible()
  expect(screen.queryByText(STALE)).toBeNull()
})

it('issue B: a version whose loadedAt does not parse shows no warnings and still renders', () => {
  stored({ loadedAt: 'not a date', peec: { startDate: '2020-01-01', endDate: '2020-01-31', engines: ['chatgpt'] } })
  expect(screen.getByRole('region', { name: 'Where visibility could go' })).toBeVisible()
  expect(screen.queryByText(STALE)).toBeNull()
})

it('issue B: a sample version shows no warnings, as Results shows none for the sample', () => {
  saved(base)
  expect(screen.getByRole('region', { name: 'Where visibility could go' })).toBeVisible()
  expect(screen.queryByText(STALE)).toBeNull()
})

// ---- New business call, 2026-12-16: one name for the value, on versions saved before it too ----

it('a version saved under the old name shows the new name and line everywhere, and the object it was given is unchanged', () => {
  const dollars = { ...base, lifetimeRevenue: 250, costPerClick: 1.5 }
  const old = oldWords(makePresentation(savedProspect, dollars, buildReport(SAMPLE_SOURCE, dollars, MODEL_RATES)))
  expect(old.report.results.Base.headline.label).toBe('Modeled commercial value')
  const copy = structuredClone(old)
  render(<SavedOpportunityPresentation id="test-version" presentation={old} isPresented review={null} />)
  const projection = within(screen.getByRole('region', { name: 'Where visibility could go' }))
  expect(projection.getByText('Incremental modeled value')).toBeVisible()
  expect(projection.getByText("Added value on top of today's visibility, using the entered LTV.")).toBeVisible()
  expect(projection.getByText('$1,739,347')).toBeVisible()
  expect(screen.queryByText(/modeled commercial value/i)).toBeNull()
  expect(old).toEqual(copy)
})

it('only the headline is renamed: a project called by the old name keeps it', () => {
  const dollars = { ...base, lifetimeRevenue: 250, costPerClick: 1.5 }
  render(<SavedOpportunityPresentation id="test-version" isPresented review={null}
    presentation={makePresentation({ ...savedProspect, project: 'Modeled commercial value' }, dollars, buildReport(SAMPLE_SOURCE, dollars, MODEL_RATES))} />)
  expect(screen.getByRole('heading', { level: 1, name: 'Modeled commercial value' })).toBeVisible()
})

it('an older version whose headline is the search value shows it as stored', () => {
  saved({ ...base, lifetimeRevenue: null, costPerClick: 1.5 })
  const projection = within(screen.getByRole('region', { name: 'Where visibility could go' }))
  expect(projection.getByText('Equivalent search value')).toBeVisible()
  expect(projection.getByText('Scenario estimate using the entered industry average CPC.')).toBeVisible()
})

// ---- Audit finding 5: the saved view uses the same labels as Results ----

it('audit finding 5: the saved view shows the brief and sheet labels, and none of the old ones', () => {
  saved({ scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5 })
  const projection = within(screen.getByRole('region', { name: 'Where visibility could go' }))
  expect(projection.getByText('Final target visibility')).toBeVisible()
  expect(projection.getByText('Incremental AI exposure')).toBeVisible()
  expect(projection.getByText("Added value on top of today's visibility, using the entered LTV.")).toBeVisible()
  expect(metricRow('Final target visibility')).toBeVisible()
  expect(metricRow('Incremental AI exposure')).toBeVisible()
  const assumptions = within(screen.getByRole('region', { name: 'Saved assumptions' }))
  expect(assumptions.getByText('Industry average LTV ($)')).toBeVisible()
  expect(assumptions.getByText('Industry average CPC ($)')).toBeVisible()
  expect(screen.getByText('Current AI visibility')).toBeVisible()
  expect(screen.getByText('Demand coverage')).toBeVisible()
  for (const old of ['Final visibility', 'Visibility at month 12', 'Extra AI exposure', 'Lifetime revenue per customer', 'Paid search cost per click', 'Observed visibility', 'Positive demand coverage']) {
    expect(screen.queryByText(old)).toBeNull()
  }
})

// ---- Audit finding 2: the saved view shows the panel Results shows, built from what the version stores ----

const panelEvidence = evidenceSchema.parse({
  version: 2, pitch: { id: 'or_now', name: 'Now Sports' }, brandName: 'Now Sports', setupRevision: 5, loadedAt: '2026-12-08T10:00:00.000Z',
  peec: { startDate: '2026-11-08', endDate: '2026-12-07', engines: ['ChatGPT', 'Gemini'] },
  profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
  ahrefs: { retrievedAt: null, units: null, requests: [] },
  observed: { promptCount: 2, zeroCount: 1, meanVisibility: 0.2, visibleChats: 5, totalChats: 20 },
  competitors: { status: 'none-tracked' },
  rows: [
    { promptId: 'p1', topic: 'Protein', visibility: 0.4, profoundTerm: 'protein powder', profoundVolume: 1000, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'checked' },
    { promptId: 'p2', topic: null, visibility: 0, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: null },
  ],
})
const panelInputs = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: null } as const
const sheetRates = { annualDemandGrowth: 0.5, ahrefsDemandFactor: 0.25, visitRate: 0.07, conversionRate: 0.12 }
function liveVersion(modelRates: boolean) {
  const source = liveReportSource(panelEvidence)
  const report = buildReport(source, panelInputs, sheetRates)
  return makePresentation(savedProspect, panelInputs, report, savedSource(panelEvidence, sheetRates), modelRates ? { id: 'a'.repeat(64), rates: sheetRates } : undefined)
}

it('audit finding 2: a live version with its rates shows the panel Results shows, with the methodology once, under How it\'s calculated', () => {
  const presentation = liveVersion(true)
  render(<SavedOpportunityPresentation id="test-version" presentation={presentation} isPresented review={null} />)
  fireEvent.click(screen.getByText('Assumptions and sources'))
  const panel = within(screen.getByRole('region', { name: 'Assumptions and sources' }))
  for (const name of ['Observed', 'You entered', 'Fixed by the model']) expect(panel.getByRole('heading', { name })).toBeVisible()
  // Every line equals a fresh build from the same evidence, inputs and rates: what Results showed (step-results.tsx).
  const expected = panelEntries(liveReportSource(panelEvidence), panelInputs, sheetRates)
  const rows = panel.getAllByRole('row').map((row) => [within(row).getByRole('rowheader').textContent, ...within(row).getAllByRole('cell').map((c) => c.textContent)])
  expect(rows).toEqual(expected.map((e) => [e.label, e.value, e.source]))
  expect(panel.getByText('Not entered')).toBeVisible()
  expect(panel.getByText("How it's calculated")).toBeInTheDocument()
  for (const note of presentation.report.evidence.methodology) expect(screen.getAllByText(note)).toHaveLength(1)
  expect(panel.getByText(/Incremental modeled value uses the entered LTV\./)).toBeInTheDocument()
  expect(screen.queryByText('Methodology')).toBeNull()
})

it('the saved page starts with the panel closed, and Saved assumptions still shows the lifts, LTV and CPC', () => {
  render(<SavedOpportunityPresentation id="test-version" presentation={liveVersion(true)} isPresented review={null} />)
  const region = screen.getByRole('region', { name: 'Assumptions and sources' })
  expect(region.querySelector('details')).not.toHaveAttribute('open')
  expect(within(region).getByText('Observed')).not.toBeVisible()
  const saved = within(screen.getByRole('region', { name: 'Saved assumptions' }))
  for (const label of ['Low visibility lift', 'Base visibility lift', 'High visibility lift', 'Industry average LTV ($)', 'Industry average CPC ($)']) expect(saved.getByText(label)).toBeVisible()
})

it('audit finding 2: a version saved without its rates shows no panel and keeps the Methodology details', () => {
  const presentation = liveVersion(false)
  render(<SavedOpportunityPresentation id="test-version" presentation={presentation} isPresented review={null} />)
  expect(screen.queryByRole('region', { name: 'Assumptions and sources' })).toBeNull()
  expect(screen.getByText('Methodology')).toBeInTheDocument()
  for (const note of presentation.report.evidence.methodology) expect(screen.getAllByText(note)).toHaveLength(1)
})

it('audit finding 2: a sample version shows no panel, even with its rates, and keeps the Methodology details', () => {
  const report = buildReport(SAMPLE_SOURCE, base, MODEL_RATES)
  render(<SavedOpportunityPresentation id="test-version" presentation={makePresentation(savedProspect, base, report, undefined, { id: 'b'.repeat(64), rates: MODEL_RATES })} isPresented review={null} />)
  expect(screen.queryByRole('region', { name: 'Assumptions and sources' })).toBeNull()
  expect(screen.getByText('Methodology')).toBeInTheDocument()
})

it('audit finding 4: a version saved before LTV and CPC were required, with both null, still reads and shows Not entered', () => {
  const blank = { ...panelInputs, lifetimeRevenue: null, costPerClick: null }
  const source = liveReportSource(panelEvidence)
  const stored = makePresentation(savedProspect, blank, buildReport(source, blank, sheetRates), savedSource(panelEvidence, sheetRates), { id: 'a'.repeat(64), rates: sheetRates })
  // The read schema (getSavedVersion parses with it) keeps null LTV and CPC, so an old version still opens.
  const presentation = presentationSchema.parse(JSON.parse(JSON.stringify(stored)))
  render(<SavedOpportunityPresentation id="test-version" presentation={presentation} isPresented review={null} />)
  fireEvent.click(screen.getByText('Assumptions and sources'))
  const panel = within(screen.getByRole('region', { name: 'Assumptions and sources' }))
  expect(within(panel.getByRole('row', { name: /Industry average LTV/ })).getByText('Not entered')).toBeVisible()
  expect(within(panel.getByRole('row', { name: /Industry average CPC/ })).getByText('Not entered')).toBeVisible()
  expect(panel.queryByText('$0.00')).toBeNull()
  // Saved assumptions reads the same as the panel: a blank amount is Not entered, never a dash or $0.00 (brief p.5).
  const assumptions = within(screen.getByRole('region', { name: 'Saved assumptions' }))
  expect(assumptions.getAllByText('Not entered')).toHaveLength(2)
  expect(assumptions.queryByText('—')).toBeNull()
  expect(assumptions.queryByText('$0.00')).toBeNull()
})

// ---- Staging issue A (2026-12-14): the back link must land on a tab that lists the opportunity ----
it('issue A: the back link opens the hub\'s All tab as All opportunities, since a presented run is not on the Saved tab', () => {
  saved({ scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null })
  const back = screen.getByRole('link', { name: '‹ All opportunities' })
  expect(back).toHaveAttribute('href', '/tools/new-business/aeo-opportunity-model')
  expect(screen.queryByRole('link', { name: 'Saved versions' })).toBeNull()
})

// ---- Forecast length (docs/superpowers/specs/2026-12-15-aeo-opportunity-horizon-market-design.md) ----

it('a 24 month version says 24 in the header, the comparison, the topics note and the panel, and 12 nowhere', () => {
  const inputs = { ...panelInputs, horizonMonths: 24 } as const
  const report = buildReport(liveReportSource(panelEvidence), inputs, sheetRates)
  const presentation = makePresentation(savedProspect, inputs, report, savedSource(panelEvidence, sheetRates), { id: 'a'.repeat(64), rates: sheetRates })
  render(<SavedOpportunityPresentation id="test-version" presentation={presentation} isPresented review={null} />)
  expect(screen.getByText(/24-month model$/)).toBeVisible()
  const table = within(screen.getByRole('region', { name: 'Scenario comparison' })).getByRole('table')
  expect(within(table).getAllByRole('columnheader')[0]).toHaveTextContent('24 months')
  expect(screen.getByText(TOPICS_NOTE.replace('12-month', '24-month'))).toBeVisible()
  fireEvent.click(screen.getByText('Assumptions and sources'))
  const panel = within(screen.getByRole('region', { name: 'Assumptions and sources' }))
  expect(panel.getByText('Forecast length')).toBeInTheDocument()
  expect(panel.getByText('24 months')).toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/12[- ]month|month 12|months 1–12/)
})

// ---- The branded PDF (docs/superpowers/specs/2026-12-16-aeo-opportunity-pdf-design.md) ----

it('the saved page offers the PDF, and keeps none of the PDF\'s own marks or words', () => {
  const { container } = render(<SavedOpportunityPresentation id="test-version" presentation={liveVersion(true)} isPresented review={{ by: 'ana@avenuez.com', at: '2026-12-17T03:30:00.000Z' }} />)
  expect(screen.getByRole('button', { name: 'Download PDF' })).toBeEnabled()
  expect([...container.querySelectorAll('*')].flatMap((el) => el.getAttributeNames()).filter((name) => name.startsWith('data-export'))).toEqual([])
  expect(screen.getAllByText('You entered').length).toBeGreaterThan(0)
  expect(screen.queryByText('Entered by Avenue Z')).toBeNull()
  expect(screen.getByText("How it's calculated").closest('details')).not.toHaveAttribute('open')
})

// ---- No PDF until the matches are checked and someone reviewed it (spec 2026-12-16 review follow-ups, 4.3) ----

const ASK_REVIEW = 'Read the report and check the terms in "Evidence and demand mappings" before it goes to a prospect.'
function withCount(suggestedCount: number | undefined) {
  const live = liveVersion(true)
  if (live.version !== 2) throw new Error('live fixture')
  return { ...live, source: { ...live.source, suggestedCount } }
}
const pdfButton = () => screen.queryByRole('button', { name: 'Download PDF' })

it.each([['suggested matches', 2], ['no count, saved before it existed', undefined]])('%s: no PDF and no review, and a link to check them that writes no draft until it is clicked', (_what, count) => {
  render(<SavedOpportunityPresentation id="test-version" presentation={withCount(count)} isPresented review={null} />)
  expect(screen.getByText('Check the matches before making a PDF.')).toBeVisible()
  const link = screen.getByRole('link', { name: 'Check matches' })
  expect(link).toHaveAttribute('href', '/tools/new-business/aeo-opportunity-model?from=test-version')
  expect(link).toHaveAttribute('data-prefetch', 'false')
  expect(pdfButton()).toBeNull()
  expect(screen.queryByRole('button', { name: 'Mark reviewed' })).toBeNull()
})

it('checked: one click records the review, then shows who the server stored and Download PDF with no reload', async () => {
  let answer = (_: unknown) => {}
  review.mockReturnValue(new Promise((resolve) => { answer = resolve }))
  const version = withCount(0)
  render(<SavedOpportunityPresentation id="test-version" presentation={version} isPresented={false} review={null} />)
  expect(screen.getByText(ASK_REVIEW)).toBeVisible()
  // The section it names is on the page with the terms in it, and stays closed: staff screenshare this page.
  const matches = screen.getByText('Evidence and demand mappings').closest('details')
  expect(matches).not.toHaveAttribute('open')
  const terms = version.report.evidence.rows.map((row) => row.profoundTerm)
  expect(terms.length).toBeGreaterThan(0)
  for (const term of terms) expect(within(matches!).getAllByRole('row', { hidden: true }).some((row) => row.textContent?.includes(term))).toBe(true)
  expect(pdfButton()).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Mark reviewed' }))
  expect(screen.getByRole('button', { name: 'Recording…' })).toBeDisabled()
  // Someone else was first: 03:30 UTC on the 17th is the 16th in New York.
  answer({ ok: true, reviewedBy: 'first@avenuez.com', reviewedAt: '2026-12-17T03:30:00.000Z' })
  expect(await screen.findByText('Reviewed by first@avenuez.com on December 16, 2026')).toBeVisible()
  expect(pdfButton()).toBeEnabled()
  expect(screen.queryByText(ASK_REVIEW)).toBeNull()
  expect(review.mock.calls).toEqual([['test-version']])
  // Presenting is its own record.
  expect(screen.getByRole('button', { name: 'Mark presented' })).toBeEnabled()
  expect(mark).not.toHaveBeenCalled()
})

it('a presented version still needs its review before a PDF', () => {
  render(<SavedOpportunityPresentation id="test-version" presentation={withCount(0)} isPresented review={null} />)
  expect(screen.getByText('Presented')).toBeVisible()
  expect(pdfButton()).toBeNull()
  expect(screen.getByRole('button', { name: 'Mark reviewed' })).toBeEnabled()
})

it('a refused or failed review says why, keeps the button and can be tried again', async () => {
  review.mockResolvedValueOnce({ ok: false, error: 'Could not record the review. Try again.' }).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ok: true, reviewedBy: 'ana@avenuez.com', reviewedAt: '2026-12-16T15:00:00.000Z' })
  render(<SavedOpportunityPresentation id="test-version" presentation={withCount(0)} isPresented review={null} />)
  for (const tries of [1, 2]) {
    fireEvent.click(screen.getByRole('button', { name: 'Mark reviewed' }))
    await waitFor(() => expect(review).toHaveBeenCalledTimes(tries))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not record the review. Try again.')
    expect(await screen.findByRole('button', { name: 'Mark reviewed' })).toBeEnabled()
    expect(pdfButton()).toBeNull()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Mark reviewed' }))
  expect(await screen.findByText(/^Reviewed by ana@avenuez.com/)).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('a sample downloads with no review, as before', () => {
  const inputs = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null } as const
  render(<SavedOpportunityPresentation id="test-version" presentation={makePresentation(savedProspect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES))} isPresented review={null} />)
  expect(pdfButton()).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Mark reviewed' })).toBeNull()
})
