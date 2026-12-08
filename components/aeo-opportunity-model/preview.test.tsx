import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { webcrypto } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { buildReport, makePresentation, presentationFingerprint } from '@/lib/aeo-opportunity-model/presentation'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID, type ModelConfig } from '@/lib/aeo-opportunity-model/sheet/config'
import { modelId } from '@/lib/aeo-opportunity-model/sheet/model-id'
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

const BUILTIN_MODEL = { config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, fallback: false }

function metricRow(metric: string) {
  const table = within(screen.getByRole('region', { name: 'Scenario comparison' })).getByRole('table')
  return within(table).getByRole('row', { name: new RegExp(`^${metric}`) })
}

it('defaults to Base, changes the selected projection, and reveals the bounded evidence review', () => {
  render(<OpportunityModelPreview model={BUILTIN_MODEL} />)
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

it('handles invalid, capped, and reset lifts without retaining a stale projection', () => {
  render(<OpportunityModelPreview model={BUILTIN_MODEL} />)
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
  render(<OpportunityModelPreview model={BUILTIN_MODEL} />)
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
  render(<OpportunityModelPreview model={BUILTIN_MODEL} />)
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

// ---- the accepted model (sheet sync, spec section 9) ----
const sheetConfig: ModelConfig = {
  rates: { ...MODEL_RATES, visitRate: 0.07 },
  lifts: { Low: 5, Base: 12.5, High: 25 },
  guidance: { lift: 'Sheet lift hint.', ltv: 'Sheet LTV hint.', cpc: 'Sheet CPC hint.' },
}
const sheetModel = { config: sheetConfig, id: modelId(sheetConfig.rates), notice: null, fallback: false }
const savedInputs = { scenario: 'Base', lifts: { Low: 1, Base: 2, High: 3 }, lifetimeRevenue: null, costPerClick: null } as const
const savedProspect = { project: 'Earlier walkthrough', brand: 'Example', domain: 'example.test', market: 'US' } as const
const CHANGED = 'The model has changed since this version was saved.'

it('takes the lift defaults, the Reset lifts and the hints from the accepted model', () => {
  render(<OpportunityModelPreview model={sheetModel} />)
  expect(screen.getByRole('textbox', { name: 'Low' })).toHaveValue('5')
  expect(screen.getByRole('textbox', { name: 'Base' })).toHaveValue('12.5')
  expect(screen.getByRole('textbox', { name: 'High' })).toHaveValue('25')
  expect(screen.getByText('Sheet lift hint.')).toBeVisible()
  expect(screen.queryByText(/set them against the top competitor/)).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Lifetime revenue per customer' })).toHaveAccessibleDescription(/Sheet LTV hint\./)
  expect(screen.getByRole('textbox', { name: 'Paid search cost per click' })).toHaveAccessibleDescription(/Sheet CPC hint\./)
  fireEvent.change(screen.getByRole('textbox', { name: 'Base' }), { target: { value: '7' } })
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
  expect(screen.getByRole('textbox', { name: 'Base' })).toHaveValue('12.5')
})

it('computes with the accepted rates', () => {
  render(<OpportunityModelPreview model={sheetModel} />)
  const expected = buildReport(SAMPLE_SOURCE, { lifts: sheetConfig.lifts, lifetimeRevenue: null, costPerClick: null }, sheetConfig.rates)
  expect(within(metricRow('Modeled visits')).getAllByRole('cell').map((cell) => cell.textContent))
    .toEqual([expected.results!.Low.values.visits, expected.results!.Base.values.visits, expected.results!.High.values.visits])
  expect(screen.getByText(/The 7% modeled visit rate/)).toBeInTheDocument()
})

it('shows the staff notice and the fallback line only when they apply', () => {
  const { unmount } = render(<OpportunityModelPreview model={BUILTIN_MODEL} />)
  expect(screen.queryByText(/Couldn't read the latest model settings/)).toBeNull()
  unmount()
  const notice = "The model sheet changed on Dec 9 in a way the tool can't follow yet. Results still use the model checked on Dec 8."
  render(<OpportunityModelPreview model={{ ...BUILTIN_MODEL, notice, fallback: true }} />)
  expect(screen.getByText(notice)).toBeVisible()
  expect(screen.getByText("Couldn't read the latest model settings. Showing the built-in values.")).toBeVisible()
})

it('says the model changed on a reopened version only when its rate id differs from the current one', () => {
  const { unmount } = render(<OpportunityModelPreview model={BUILTIN_MODEL} previous={{ id: 'v1', prospect: savedProspect, inputs: savedInputs, source: 'sample', modelId: BUILTIN_MODEL_ID }} />)
  expect(screen.queryByText(CHANGED)).toBeNull()
  unmount()
  const second = render(<OpportunityModelPreview model={sheetModel} previous={{ id: 'v1', prospect: savedProspect, inputs: savedInputs, source: 'sample', modelId: BUILTIN_MODEL_ID }} />)
  expect(screen.getByText(CHANGED)).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Base' })).toHaveValue('2')
  second.unmount()
  render(<OpportunityModelPreview model={BUILTIN_MODEL} />)
  expect(screen.queryByText(CHANGED)).toBeNull()
})

it('sends the model id and the fingerprint the server rebuilds on the sample, for the built-in and the accepted rates', async () => {
  vi.stubGlobal('crypto', webcrypto)
  for (const model of [BUILTIN_MODEL, sheetModel]) {
    const id = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
    save.mockResolvedValue({ ok: true, id })
    const view = render(<OpportunityModelPreview model={model} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Sample meeting' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Brand name' }), { target: { value: 'Example' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Domain' }), { target: { value: 'example.test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save version' }))
    await waitFor(() => expect(push).toHaveBeenCalled())
    const body = save.mock.calls[0][0]
    expect(body.modelId).toBe(model.id)
    const rates = model.config.rates
    const server = makePresentation(body.prospect, body.inputs, buildReport(SAMPLE_SOURCE, body.inputs, rates), undefined, { id: modelId(rates), rates })
    expect(body.reviewed).toBe(await presentationFingerprint(server))
    view.unmount()
    save.mockReset()
    push.mockReset()
  }
})
