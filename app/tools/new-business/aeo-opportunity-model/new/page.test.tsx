import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ access: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: vi.fn(async () => ({ user: { role: 'INTERNAL_ANALYST', email: 'ana@avenuez.com' } })) }))
vi.mock('@/lib/aeo-outbound/access', () => ({ outboundAccess: m.access }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({
  listPitchesAction: vi.fn(async () => ({ ok: true, pitches: [] })), openPitchAction: vi.fn(), createDraftAction: vi.fn(), updateDraftAction: vi.fn(),
}))
import Page, { maxDuration } from './page'

beforeEach(() => m.access.mockResolvedValue({ ok: true, email: 'ana@avenuez.com', admin: false }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

it('keeps the 300 second page limit the pitch reads ran under before (spec 4)', () => {
  expect(maxDuration).toBe(300)
})

it('keeps the access gate: a refusal shows No access and no step', async () => {
  m.access.mockResolvedValue({ ok: false, admins: ['boss@avenuez.com'], reason: 'forbidden' })
  render(await Page())
  expect(screen.getByText('This tool is limited to the New Business team.')).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'New opportunity' })).toBeNull()
})

it('an access check that could not run says so, not no access', async () => {
  m.access.mockResolvedValue({ ok: false, admins: [], reason: 'unavailable' })
  render(await Page())
  expect(screen.getByText("Couldn't check access just now. Reload in a moment.")).toBeVisible()
})

it('opens step 1 of a new opportunity with its What to do line', async () => {
  render(await Page())
  expect(screen.getByRole('heading', { level: 1, name: 'New opportunity' })).toBeVisible()
  expect(screen.getByText("Pick the prospect's pitch. It's the AI visibility check we already ran for them. Then click Continue.")).toBeVisible()
  expect(screen.getByRole('button', { name: 'Try it with sample data' })).toBeVisible()
})
