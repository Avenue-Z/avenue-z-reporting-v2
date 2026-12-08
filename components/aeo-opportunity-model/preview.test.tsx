import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { webcrypto } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { buildReport, makePresentation } from '@/lib/aeo-opportunity-model/presentation'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { OpportunityModelPreview, SavedOpportunityPresentation } from './preview'

vi.mock('@/components/charts/line-chart', () => ({ LineChart: () => <div /> }))
const { push, save, mark } = vi.hoisted(() => ({ push: vi.fn(), save: vi.fn(), mark: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({
  saveOpportunityVersionAction: save, markOpportunityPresentedAction: mark,
  listPitchesAction: async () => ({ ok: true, pitches: [] }), openPitchAction: vi.fn(), readPromptsAction: vi.fn(),
  saveMatchesAction: vi.fn(), loadOpportunityEvidenceAction: vi.fn(),
}))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

function metricRow(metric: string) {
  const table = within(screen.getByRole('region', { name: 'Scenario comparison' })).getByRole('table')
  return within(table).getByRole('row', { name: new RegExp(`^${metric}`) })
}

it('defaults to Base, changes the selected projection, and reveals the bounded evidence review', () => {
  render(<OpportunityModelPreview />)
  const projection = within(screen.getByRole('region', { name: 'Visibility projection' }))
  expect(projection.getByRole('radio', { name: 'Base' })).toBeChecked()
  expect(projection.getByText('34.39%')).toBeVisible()

  fireEvent.click(projection.getByRole('radio', { name: 'High' }))
  expect(projection.getByText('44.39%')).toBeVisible()
  expect(projection.getByRole('figure', { name: 'High visibility by month' })).toBeInTheDocument()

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

it('shows admins a Settings link to the access list, and hides it from everyone else', () => {
  render(<OpportunityModelPreview admin />)
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/tools/new-business/settings')
  cleanup()
  render(<OpportunityModelPreview />)
  expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull()
})

it('handles invalid, capped, and reset lifts without retaining a stale projection', () => {
  render(<OpportunityModelPreview />)
  const base = screen.getByRole('textbox', { name: 'Base' })
  const high = screen.getByRole('textbox', { name: 'High' })
  fireEvent.change(base, { target: { value: '40' } })
  expect(screen.getByRole('alert')).toHaveTextContent('Low ≤ Base ≤ High')
  expect(screen.getByRole('status')).toHaveTextContent('Enter valid Low, Base, and High lifts')
  expect(within(metricRow('Final visibility')).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['—', '—', '—'])

  fireEvent.change(high, { target: { value: '100' } })
  fireEvent.click(screen.getByRole('radio', { name: 'High' }))
  expect(screen.getByText('High reaches the 100% visibility cap.')).toBeVisible()

  fireEvent.change(high, { target: { value: '101' } })
  expect(high).toHaveAttribute('aria-invalid', 'true')
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
  expect(screen.getByRole('radio', { name: 'Base' })).toBeChecked()
  expect(base).toHaveValue('20')
  expect(high).toHaveValue('30')
})

it('recalculates each commercial estimate independently and handles a legitimate zero', () => {
  render(<OpportunityModelPreview />)
  const ltv = screen.getByRole('textbox', { name: 'Lifetime revenue per customer' })
  const cpc = screen.getByRole('textbox', { name: 'Paid search cost per click' })
  const projection = within(screen.getByRole('region', { name: 'Visibility projection' }))
  expect(ltv).toHaveAccessibleDescription(/USD.*industry average from FirstPageSage or Shopify LTV benchmarks/)
  expect(cpc).toHaveAccessibleDescription(/USD.*WordStream’s Google Ads benchmarks/)
  expect(screen.getByText(/set them against the top competitor/)).toBeVisible()
  expect(projection.getByText(/Actual visits, customers, and revenue may differ/)).toBeVisible()
  fireEvent.change(cpc, { target: { value: '4' } })
  expect(projection.getByText('$244,118.91')).toBeVisible()
  expect(within(metricRow('Equivalent search value')).getByText('$244,118.91')).toBeVisible()
  expect(within(metricRow('Modeled commercial value')).getAllByText('—')).toHaveLength(3)

  fireEvent.change(ltv, { target: { value: '$1,000' } })
  expect(projection.getByText('$6,957,388.93')).toBeVisible()
  expect(within(metricRow('Modeled commercial value')).getByText('$6,957,388.93')).toBeVisible()
  fireEvent.change(cpc, { target: { value: '-1' } })
  expect(cpc).toHaveAttribute('aria-invalid', 'true')
  expect(cpc).toHaveAccessibleDescription(/Google Ads benchmarks.*Enter a non-negative USD amount/)
  expect(within(metricRow('Equivalent search value')).getAllByText('—')).toHaveLength(3)
  expect(within(metricRow('Modeled commercial value')).getByText('$6,957,388.93')).toBeVisible()

  fireEvent.change(cpc, { target: { value: '0' } })
  expect(within(metricRow('Equivalent search value')).getAllByText('$0.00')).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
  expect(ltv).toHaveValue('')
  expect(cpc).toHaveValue('')
})

it('opens the saved version, reusing the same request after a lost response', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const id = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
  save.mockRejectedValueOnce(new Error('connection lost')).mockResolvedValueOnce({ ok: true, id })
  render(<OpportunityModelPreview />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Sample meeting' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Brand name' }), { target: { value: 'Example' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Domain' }), { target: { value: 'example.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the version')
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }))
  await waitFor(() => expect(push).toHaveBeenCalledWith(`/tools/new-business/aeo-opportunity-model/saved/${id}`))
  expect(save.mock.calls[0][0]).toEqual(save.mock.calls[1][0])
})

it('renders the stored figures and records that staff presented them', async () => {
  const inputs = { scenario: 'High', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null } as const
  const report = buildReport(SAMPLE_SOURCE, inputs)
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
