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
