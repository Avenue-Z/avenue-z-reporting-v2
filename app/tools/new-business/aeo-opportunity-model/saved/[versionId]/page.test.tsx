import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildReport, makePresentation } from '@/lib/aeo-opportunity-model/presentation'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'

const m = vi.hoisted(() => ({ access: vi.fn(), saved: vi.fn() }))
// Next's Link drops `prefetch` from the DOM, so the mock writes it out to be read.
vi.mock('next/link', () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean | null }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>{children}</a>
  ),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), notFound: () => { throw new Error('not found') } }))
vi.mock('@/components/charts/line-chart', () => ({ LineChart: () => <div /> }))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: vi.fn(async () => ({ user: { role: 'INTERNAL_ANALYST', email: 'ana@avenuez.com' } })) }))
vi.mock('@/lib/aeo-opportunity-model/access', () => ({ opportunityAccess: m.access }))
vi.mock('@/lib/db/client', () => ({ db: {} }))
vi.mock('@/lib/aeo-opportunity-model/store', async (original) => ({ ...await original<object>(), getSavedVersion: m.saved }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({ markOpportunityPresentedAction: vi.fn(), saveOpportunityVersionAction: vi.fn() }))
import Page, { metadata } from './page'

const PATH = '/tools/new-business/aeo-opportunity-model'
const VERSION = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
const inputs = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null } as const
const presentation = makePresentation({ project: 'Earlier walkthrough', brand: 'Example', domain: 'example.test', market: 'US' }, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES))

beforeEach(() => {
  m.access.mockResolvedValue({ ok: true, email: 'ana@avenuez.com', admin: false })
  m.saved.mockResolvedValue({ id: VERSION, runId: '11111111-2222-4333-8444-555555555555', presentation, presentedAt: null })
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

it('Make a new version links to ?from=<version>, with prefetch off because that request writes a draft (spec 4)', async () => {
  render(await Page({ params: Promise.resolve({ versionId: VERSION }) }))
  const link = screen.getByRole('link', { name: 'Make a new version' })
  expect(link).toHaveAttribute('href', `${PATH}?from=${VERSION}`)
  expect(link).toHaveAttribute('data-prefetch', 'false')
})

it('the screenshare tab is titled as the tool, not the generic site title (click-through 2026-12-10)', () => {
  expect(metadata.title).toBe('AEO Opportunity Model Tool')
})
