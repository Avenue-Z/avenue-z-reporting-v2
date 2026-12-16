// Dollars outside the U.S. on the saved page (Paul, PR 803 review). Through the page itself, with the version it would read.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { evidenceSchema, liveReportSource } from '@/lib/aeo-opportunity-model/evidence'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import { buildReport, makePresentation, savedSource } from '@/lib/aeo-opportunity-model/presentation'

const m = vi.hoisted(() => ({ saved: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), notFound: () => { throw new Error('not found') } }))
vi.mock('@/components/charts/line-chart', () => ({ LineChart: () => <div /> }))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: vi.fn(async () => ({ user: { role: 'INTERNAL_ANALYST', email: 'ana@avenuez.com' } })) }))
vi.mock('@/lib/aeo-opportunity-model/access', () => ({ opportunityAccess: vi.fn(async () => ({ ok: true, email: 'ana@avenuez.com', admin: false })) }))
vi.mock('@/lib/aeo-opportunity-model/store', () => ({ getSavedVersion: m.saved }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({}))
import Page from './page'

const VERSION = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
const inputs = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5 } as const
const open = async (market: 'US' | 'GB' | 'CA', region: 'USA' | 'UK' | 'CAN') => {
  const evidence = evidenceSchema.parse({
    version: 2, pitch: { id: 'or_now', name: 'Now Sports' }, brandName: 'Now Sports', setupRevision: 5, loadedAt: '2026-12-16T10:00:00.000Z',
    peec: { startDate: '2026-11-08', endDate: '2026-12-07', engines: ['ChatGPT'] },
    profound: { month: '2026-11', region, platform: 'chatgpt.com', matchType: 'phrase_match' },
    ahrefs: { retrievedAt: null, units: null, requests: [] },
    observed: { promptCount: 1, zeroCount: 0, meanVisibility: 0.2, visibleChats: 1, totalChats: 5 }, competitors: { status: 'none-tracked' },
    rows: [{ promptId: 'p1', topic: 'Protein', visibility: 0.2, profoundTerm: 'protein powder', profoundVolume: 1000, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'checked' }],
  })
  const prospect = { project: 'Now', brand: 'Now Sports', domain: 'nowsports.com', market }
  const presentation = makePresentation(prospect, inputs, buildReport(liveReportSource(evidence), inputs, MODEL_RATES), savedSource(evidence, MODEL_RATES))
  m.saved.mockResolvedValue({ id: VERSION, presentation, presentedAt: null })
  return render(await Page({ params: Promise.resolve({ versionId: VERSION }) }))
}
afterEach(cleanup)

it.each([['GB', 'UK'], ['CA', 'CAN']] as const)('a %s version says its dollars are U.S. dollars beside the projection, the comparison and the topics', async (market, region) => {
  await open(market, region)
  const line = 'Modeled value at stake, not guaranteed traffic, customers, or revenue. Dollar figures are in U.S. dollars.'
  for (const name of ['Where visibility could go', 'Scenario comparison', 'Topics with the most opportunity']) expect(within(screen.getByRole('region', { name })).getByText(line)).toBeVisible()
})

it('a U.S. version says nothing about the currency', async () => {
  const { container } = await open('US', 'USA')
  expect(container).toHaveTextContent('Modeled value at stake')
  expect(container).not.toHaveTextContent('U.S. dollars')
})
