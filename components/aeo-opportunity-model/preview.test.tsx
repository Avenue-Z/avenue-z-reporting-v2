import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PREVIEW_EXAMPLE } from '@/lib/aeo-opportunity-model/preview-example'
import { OpportunityModelPreview } from './preview'

vi.mock('@/components/charts/line-chart', () => ({ LineChart: () => <div /> }))
afterEach(cleanup)

function metricRow(metric: string) {
  const table = within(screen.getByRole('region', { name: 'Scenario comparison' })).getByRole('table')
  return within(table).getByRole('row', { name: new RegExp(`^${metric}`) })
}

it('defaults to Base, changes the selected projection, and reveals the bounded evidence review', () => {
  render(<OpportunityModelPreview example={PREVIEW_EXAMPLE} />)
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
  expect(screen.queryByRole('button', { name: /share|publish|send|export|save/i })).toBeNull()
})

it('handles invalid, capped, and reset lifts without retaining a stale projection', () => {
  render(<OpportunityModelPreview example={PREVIEW_EXAMPLE} />)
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
  render(<OpportunityModelPreview example={PREVIEW_EXAMPLE} />)
  const ltv = screen.getByRole('textbox', { name: 'Lifetime revenue per customer' })
  const cpc = screen.getByRole('textbox', { name: 'Paid search cost per click' })
  const projection = within(screen.getByRole('region', { name: 'Visibility projection' }))
  fireEvent.change(cpc, { target: { value: '4' } })
  expect(projection.getByText('$244,118.91')).toBeVisible()
  expect(within(metricRow('Equivalent search value')).getByText('$244,118.91')).toBeVisible()
  expect(within(metricRow('Modeled commercial value')).getAllByText('—')).toHaveLength(3)

  fireEvent.change(ltv, { target: { value: '$1,000' } })
  expect(projection.getByText('$6,957,388.93')).toBeVisible()
  expect(within(metricRow('Modeled commercial value')).getByText('$6,957,388.93')).toBeVisible()
  fireEvent.change(cpc, { target: { value: '-1' } })
  expect(cpc).toHaveAttribute('aria-invalid', 'true')
  expect(within(metricRow('Equivalent search value')).getAllByText('—')).toHaveLength(3)
  expect(within(metricRow('Modeled commercial value')).getByText('$6,957,388.93')).toBeVisible()

  fireEvent.change(cpc, { target: { value: '0' } })
  expect(within(metricRow('Equivalent search value')).getAllByText('$0.00')).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
  expect(ltv).toHaveValue('')
  expect(cpc).toHaveValue('')
})
