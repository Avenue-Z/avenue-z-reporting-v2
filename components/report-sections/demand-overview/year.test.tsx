import { afterEach, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'

// The Demand Overview labels and deal filters follow the calendar, never a fixed year.
vi.mock('@/lib/peec/client', () => ({ getPeecOverview: async () => null }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: async () => ({ slug: 'z', peecCustomerProjectId: null }) }))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: async () => ({ rows: [] }) }))
const deal = (dealstage: string, closedate: string, amount: string) => ({ id: closedate, properties: { dealstage, closedate, amount } })
vi.mock('@/lib/hubspot/client', () => ({
  getContactStats: async () => ({ online: 12, icp: 5, mcp: 3, offline: 1 }),
  getYearlyContactStats: async () => ({ samePeriodLastYearTotal: 10 }),
  getContactBreakdown: async () => [],
  getPipelineDeals: async () => [
    deal('1043842406', '2025-05-01T00:00:00Z', '250000'), deal('1043842406', '2026-05-01T00:00:00Z', '260000'), deal('1043842406', '2027-05-01T00:00:00Z', '270000'),
    deal('1043842411', '2025-05-02T00:00:00Z', '25000'), deal('1043842411', '2026-05-02T00:00:00Z', '26000'), deal('1043842411', '2027-01-02T00:00:00Z', '27000'),
  ],
}))
import { DemandOverviewReport } from './index'

afterEach(() => vi.useRealTimers())
it.each([['2026-12-29T12:00:00Z', 2026, '$260K', '$250K'], ['2027-01-01T00:01:00Z', 2027, '$270K', '$260K']])('on %s', async (now, year, open, prior) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) })
  const text = render(await DemandOverviewReport({ clientSlug: 'z' })).container.textContent ?? ''
  expect(text).toContain(`contacts created in ${year} (YTD)`)
  expect(text).toContain(`${year - 1} Online (YTD)`)
  expect(text).toContain(`${year - 1} Open Pipeline${prior}`)
  expect(text).toContain(open)
  expect(text).not.toContain(String(year - 2))
})
