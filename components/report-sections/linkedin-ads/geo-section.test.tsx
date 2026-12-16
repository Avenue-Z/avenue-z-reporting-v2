import { describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'

vi.mock('@/components/charts/bar-chart', () => ({ BarChart: () => <div data-testid="chart" /> }))

import { GEO_TOOLTIP, LinkedInGeoSection } from './geo-section'

describe('LinkedIn Geography panel', () => {
  test.each(['preset-only', 'delayed', 'unavailable'] as const)('%s: every tile is a dash with the reason as its tooltip; the chart slot says it; no "no data"', (state) => {
    const { container, queryByTestId, queryByText, getAllByText } = render(<LinkedInGeoSection rows={state} />)
    expect(getAllByText(GEO_TOOLTIP[state])).toHaveLength(4) // 3 tooltips, and the chart slot, which the PDF keeps
    expect([...container.querySelectorAll('p.text-3xl')].map((p) => p.textContent)).toEqual(['—', '—', '—'])
    expect([...container.querySelectorAll('[role="tooltip"]')].map((t) => t.textContent)).toEqual(Array(3).fill(GEO_TOOLTIP[state]))
    expect(queryByTestId('chart')).toBeNull()
    expect(queryByText(/No geo data/)).toBeNull()
  })
  test('the tooltips say what reach says, for geography', () => {
    expect(GEO_TOOLTIP).toEqual({
      'preset-only': 'Geography is shown for the preset date ranges only.',
      delayed: "Geography is waiting on today's snapshot.",
      unavailable: "Geography can't be loaded right now.",
    })
  })
  test('rows: unchanged, the chart and the tiles; no regions is still "no data"', () => {
    const { getByTestId, container } = render(<LinkedInGeoSection rows={[{ region: 'Ohio', spend: 9, impressions: 1, clicks: 1, leads: 0 }]} />)
    expect(getByTestId('chart')).toBeTruthy()
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
    expect(render(<LinkedInGeoSection rows={[]} />).getByText('No geo data available for this period.')).toBeTruthy()
  })
})
