import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { buildReport, makePresentation } from '@/lib/aeo-opportunity-model/presentation'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { SavedOpportunityPresentation } from './preview'

// The old long working page's tests (OpportunityModelPreview) were retired with it in Task 16. Its behaviour now lives in
// the four steps and their tests (step-*.test.tsx, flow.test.tsx).
vi.mock('@/components/charts/line-chart', () => ({ LineChart: () => <div /> }))
const { mark } = vi.hoisted(() => ({ mark: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({ markOpportunityPresentedAction: mark }))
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
  render(<SavedOpportunityPresentation id="test-version" presentation={presentation} isPresented={false} />)
  const projection = within(screen.getByRole('region', { name: 'Visibility projection' }))
  expect(projection.getByText('44.38%')).toBeVisible()
  expect(projection.getByText(/Actual visits, customers, and revenue may differ/)).toBeVisible()
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.queryByRole('radio')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Mark presented' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Presented')
  expect(mark).toHaveBeenCalledWith('test-version')
})

// ---- the saved view's helpers, restored from the retired preview tests (1ed7ce0a, Task 16 fix round 1) ----
const savedProspect = { project: 'Earlier walkthrough', brand: 'Example', domain: 'example.test', market: 'US' } as const
function saved(inputs: { scenario: 'Low' | 'Base' | 'High'; lifts: { Low: number; Base: number; High: number }; lifetimeRevenue: number | null; costPerClick: number | null }) {
  const presentation = makePresentation(savedProspect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES))
  return render(<SavedOpportunityPresentation id="test-version" presentation={presentation} isPresented />)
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

it('the comparison shows a dash for a figure that was not entered and $0.00 for a real zero cost per click', () => {
  saved({ scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: 0 })
  expect(within(metricRow('Modeled commercial value')).getAllByText('—')).toHaveLength(3)
  expect(within(metricRow('Equivalent search value')).getAllByText('$0.00')).toHaveLength(3)
  cleanup()
  saved({ scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 1000, costPerClick: 4 })
  expect(within(metricRow('Equivalent search value')).getByText('$244,118.91')).toBeVisible()
  expect(within(metricRow('Modeled commercial value')).getByText('$6,957,388.93')).toBeVisible()
})

// ---- Round A, item 2 (Thomas: option A): the saved page shows the topics table Results shows ----

const TOPIC_COLUMNS = ['Topic', 'Prompt count', 'Current visibility', 'Base addressable demand', 'Base incremental exposure (directional)', 'Base commercial value (directional)']
const base = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null } as const

it('a version saved with topics shows the topics table in place of the priorities, with Results columns and Not available for a missing number', () => {
  const report = buildReport(SAMPLE_SOURCE, base, MODEL_RATES)
  expect(report.evidence.topics).toHaveLength(1)
  render(<SavedOpportunityPresentation id="test-version" presentation={makePresentation(savedProspect, base, report)} isPresented />)
  const topics = within(screen.getByRole('region', { name: 'Topics with the most opportunity' }))
  expect(topics.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(TOPIC_COLUMNS)
  const [row] = topics.getAllByRole('row').slice(1)
  const [shown] = report.evidence.topics!
  expect(within(row).getByRole('rowheader').textContent).toBe('Uncategorized')
  expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual([
    String(shown.promptCount), shown.visibility, shown.demand, shown.exposure, 'Not available',
  ])
  // No lifetime revenue: Results shows Not available there too, never a dash or $0.00 (step-results.test.tsx, Brief p.5).
  expect(shown.value).toBe('\u2014')
  expect(screen.queryByText('Base topic priorities')).toBeNull()
})

it('a version saved before topics existed is unchanged: it shows its priorities and no topics table', () => {
  const report = buildReport(SAMPLE_SOURCE, base, MODEL_RATES)
  delete (report.evidence as { topics?: unknown }).topics
  render(<SavedOpportunityPresentation id="test-version" presentation={makePresentation(savedProspect, base, report)} isPresented />)
  expect(screen.getByText('Base topic priorities')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Topics with the most opportunity' })).toBeNull()
})
