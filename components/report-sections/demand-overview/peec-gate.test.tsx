import { it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

// Demand Overview asks Peec only for a client with its own Peec project. Without one, getPeecOverview throws (it no
// longer falls back to the env project), and a thrown cached fetch marks the section down in the health beacon.
const getPeecOverview = vi.fn(async () => { throw new Error('must not be called') })
vi.mock('@/lib/peec/client', () => ({ getPeecOverview: (...a: unknown[]) => getPeecOverview(...(a as [])) }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: async () => ({ slug: 'profound-only', peecCustomerProjectId: null }) }))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: async () => ({ rows: [] }) }))
vi.mock('@/lib/hubspot/client', () => ({
  getContactStats: async () => { throw new Error('no hubspot') }, getYearlyContactStats: async () => { throw new Error('no hubspot') },
  getPipelineDeals: async () => { throw new Error('no hubspot') }, getContactBreakdown: async () => { throw new Error('no hubspot') },
}))

import { DemandOverviewReport } from './index'

it('a client with no Peec project never asks Peec, and shows no AI Citations stage rather than a 0', async () => {
  render(await DemandOverviewReport({ clientSlug: 'profound-only' }))
  expect(getPeecOverview).not.toHaveBeenCalled()
  expect(screen.queryByText('AI Citations')).toBeNull()
  expect(screen.queryByText(/times cited in AI answers/)).toBeNull()
  expect(screen.getByText('Organic Sessions')).toBeTruthy()
})
