import { afterEach, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

// The pipeline page follows the calendar: this year's close dates against last year's, whatever year it is.
const deal = (id: string, dealstage: string, closedate: string, amount: string) => ({
  id, properties: { dealname: id, dealstage, closedate, amount, createdate: '2025-01-01', hubspot_owner_id: null, hs_deal_stage_probability: '0.5', deal_source_1: 'Web' },
})
const OPEN = '1043842406', WON = '1043842411'
vi.mock('@/lib/hubspot/client', () => ({
  getOwnerMap: async () => ({}),
  getPipelineDeals: async () => [
    deal('open-25', OPEN, '2025-06-01T00:00:00Z', '1000'), deal('open-26a', OPEN, '2026-06-01T00:00:00Z', '2000'), deal('open-26b', OPEN, '2026-12-31T23:00:00Z', '2000'),
    deal('open-27a', OPEN, '2027-01-01T00:00:00Z', '3000'), deal('open-27b', OPEN, '2027-02-01T00:00:00Z', '3000'), deal('open-27c', OPEN, '2027-03-01T00:00:00Z', '3000'),
    deal('won-26', WON, '2026-03-01T00:00:00Z', '7000'), deal('won-27', WON, '2027-01-02T00:00:00Z', '8000'),
  ],
}))
import { HubSpotPerformanceReport } from './index'

afterEach(() => vi.useRealTimers())
const page = async (now: string) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) })
  return render(await HubSpotPerformanceReport({ clientSlug: 'z' })).container.textContent ?? ''
}

it('in 2026 shows 2026 deals against 2025', async () => {
  const text = await page('2026-12-29T12:00:00Z')
  expect(text).toContain('1 in 2025')
  expect(text).toContain('$4,000')
  expect(text).toContain('Deals with a 2025 close date still in active stages')
  expect(text).not.toContain('2027')
})

it('from January 1, 2027 shows 2027 deals against 2026, and last year’s open deals move to the Graveyard', async () => {
  const text = await page('2027-01-01T00:01:00Z')
  expect(text).toContain('2 in 2026')
  expect(text).toContain('$9,000')
  expect(text).toContain('$8,000')
  expect(text).toContain('$7,000 in 2026')
  expect(text).toContain('with a 2027 close date')
  expect(text).toContain('Deals with a 2026 close date still in active stages')
  expect(text).not.toContain('2025')
  expect(screen.getByText('Graveyard')).toBeTruthy()
})
