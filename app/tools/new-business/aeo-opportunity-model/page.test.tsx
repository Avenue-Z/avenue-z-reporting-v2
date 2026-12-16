import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildReport, makePresentation, OPPORTUNITY_PATH, type Assumptions } from '@/lib/aeo-opportunity-model/presentation'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID } from '@/lib/aeo-opportunity-model/sheet/config'

const m = vi.hoisted(() => ({
  read: vi.fn(), check: vi.fn(), after: vi.fn(), saved: vi.fn(), list: vi.fn(), create: vi.fn(), access: vi.fn(),
}))
vi.mock('next/server', () => ({ after: m.after }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  notFound: () => { throw new Error('not found') },
  redirect: (url: string) => { throw new Error(`redirect ${url}`) },
}))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: vi.fn(async () => ({ user: { role: 'INTERNAL_ANALYST', email: 'ana@avenuez.com' } })) }))
vi.mock('@/lib/aeo-opportunity-model/access', () => ({ opportunityAccess: m.access }))
vi.mock('@/lib/db/client', () => ({ db: {} }))
vi.mock('@/lib/aeo-opportunity-model/sheet/current', () => ({ readCurrentModel: m.read }))
vi.mock('@/lib/aeo-opportunity-model/sheet/run', async (original) => ({ ...await original<object>(), checkModelSheet: m.check }))
vi.mock('@/lib/aeo-opportunity-model/store', async (original) => ({ ...await original<object>(), getSavedVersion: m.saved, listOpportunities: m.list }))
vi.mock('@/lib/aeo-opportunity-model/drafts-store', async (original) => ({ ...await original<object>(), createDraft: m.create }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({ listOpportunitiesAction: vi.fn(), deleteDraftAction: vi.fn() }))
import Page from './page'
import SavedListPage from './saved/page'

const HOUR = 3_600_000
const EMPTY = { rows: [], counts: { all: 0, drafts: 0, saved: 0, presented: 0 }, next: null }
const VERSION = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
const RUN = '11111111-2222-4333-8444-555555555555'
const DRAFT = '99999999-8888-4777-8666-555555555555'
const prospect = { project: 'Earlier walkthrough', brand: 'Example', domain: 'example.test', market: 'US' } as const
const inputs = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null } as const

type Params = Record<string, string | string[]>
const open = async (params: Params = {}) => render(await Page({ searchParams: Promise.resolve(params) }))
const thrown = async (params: Params) => {
  try { await Page({ searchParams: Promise.resolve(params) }) } catch (error) { return (error as Error).message }
  return 'no throw'
}
const scheduled = () => m.after.mock.calls.map(([callback]) => callback as () => Promise<void>)

beforeEach(() => {
  m.access.mockResolvedValue({ ok: true, email: 'ana@avenuez.com', admin: false })
  m.read.mockResolvedValue({ ok: true, config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, checkedAt: new Date() })
  m.check.mockResolvedValue({ outcome: 'unchanged', problems: 0, posted: 'none' })
  m.list.mockResolvedValue(EMPTY)
  m.create.mockResolvedValue({ id: DRAFT, revision: 1 })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it('keeps the access gate: a refusal shows No access and reads no list', async () => {
  m.access.mockResolvedValue({ ok: false, reason: 'forbidden' })
  await open()
  expect(screen.queryByRole('heading', { name: 'AEO Opportunity Model' })).toBeNull()
  expect(m.list).not.toHaveBeenCalled()
})

it('opens on the hub: the All tab, first page, and the Settings button only for admins', async () => {
  await open()
  expect(screen.getByRole('heading', { name: 'AEO Opportunity Model' })).toBeVisible()
  expect(screen.getByText('No opportunities yet. Click New opportunity to start one.')).toBeVisible()
  expect(m.list).toHaveBeenCalledWith({ tab: 'all', q: undefined })
  expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull()
  cleanup()
  m.access.mockResolvedValue({ ok: true, email: 'boss@avenuez.com', admin: true })
  await open()
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/tools/new-business/settings')
})

it('reads the tab and the cleaned search from the URL, and an unknown tab is All', async () => {
  await open({ tab: 'saved', q: '  Acme   co ' })
  expect(m.list).toHaveBeenLastCalledWith({ tab: 'saved', q: 'Acme co' })
  cleanup()
  await open({ tab: 'nonsense' })
  expect(m.list).toHaveBeenLastCalledWith({ tab: 'all', q: undefined })
})

it('always loads the first page: a before in the URL is never read (Show older goes through the list action)', async () => {
  await open({ before: '2026-12-08T10:00:00.000Z', beforeId: RUN })
  await open({ before: VERSION })
  expect(m.list).toHaveBeenCalledTimes(2)
  for (const [request] of m.list.mock.calls) expect(request).not.toHaveProperty('before')
})

it('says the list could not load when the first page fails too, and logs a fixed line', async () => {
  m.list.mockRejectedValue(new Error('SELECT secret params'))
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  await open()
  expect(screen.getByRole('status')).toHaveTextContent('Could not load the list. Try again.')
  const lines = spy.mock.calls.map((call) => call.map(String).join(' '))
  expect(lines.join('\n')).not.toContain('secret')
  expect(lines.some((line) => line.startsWith('[aeo-opportunity-model] hub list failed reason='))).toBe(true)
  spy.mockRestore()
})

it('runs the sheet check after the response when the last check is over an hour old, or unknown after a failed read', async () => {
  m.read.mockResolvedValue({ ok: true, config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, checkedAt: new Date(Date.now() - 2 * HOUR) })
  await open()
  expect(scheduled()).toHaveLength(1)
  await scheduled()[0]()
  expect(m.check).toHaveBeenCalledTimes(1)
  cleanup()
  m.after.mockClear()
  m.check.mockClear()
  m.read.mockResolvedValue({ ok: false })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await open()
  await scheduled()[0]()
  expect(m.check).toHaveBeenCalledTimes(1)
})

it('runs no sheet check when the last check is under an hour old', async () => {
  m.read.mockResolvedValue({ ok: true, config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, checkedAt: new Date(Date.now() - 5 * 60_000) })
  await open()
  expect(scheduled()).toHaveLength(1)
  await scheduled()[0]()
  expect(m.check).not.toHaveBeenCalled()
})

it('logs a failed page check with a fixed line and never throws', async () => {
  m.read.mockResolvedValue({ ok: true, config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, checkedAt: null })
  m.check.mockRejectedValue(new Error('SELECT secret params'))
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  await open()
  await expect(scheduled()[0]()).resolves.toBeUndefined()
  const lines = spy.mock.calls.map((call) => call.map(String).join(' '))
  expect(lines.filter((line) => line.startsWith('[aeo'))).toEqual(['[aeo-model-sheet] page check failed'])
  expect(lines.join('\n')).not.toContain('secret')
  spy.mockRestore()
})

it('?from=<version> makes a draft from that version, stored on Evidence, and redirects to it with no step', async () => {
  const sample = makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES))
  m.saved.mockResolvedValue({ id: VERSION, runId: RUN, presentation: sample })
  expect(await thrown({ from: VERSION, q: 'ignored' })).toBe(`redirect ${OPPORTUNITY_PATH}/draft/${DRAFT}`)
  expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ runId: RUN, source: { kind: 'sample' }, prospect, step: 'evidence', staff: 'ana@avenuez.com' }))
  expect(m.list).not.toHaveBeenCalled()

  m.create.mockClear()
  const live = { ...sample, version: 2, model: 'live-v1', source: { pitch: { id: 'pitch-1', name: 'Pitch One' } } }
  m.saved.mockResolvedValue({ id: VERSION, runId: RUN, presentation: live })
  expect(await thrown({ from: VERSION })).toBe(`redirect ${OPPORTUNITY_PATH}/draft/${DRAFT}`)
  expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ runId: RUN, source: { kind: 'pitch', pitchId: 'pitch-1' }, prospect }))
})

it('?from= carries the version inputs as the form strings the old reopen used (ruling R17)', async () => {
  const saved = { scenario: 'High', lifts: { Low: 2.5, Base: 7, High: 12.25 }, lifetimeRevenue: 1200.5, costPerClick: null } as const
  m.saved.mockResolvedValue({ id: VERSION, runId: RUN, presentation: makePresentation(prospect, saved, buildReport(SAMPLE_SOURCE, saved, MODEL_RATES)) })
  await thrown({ from: VERSION })
  expect(m.create).toHaveBeenCalledWith(expect.objectContaining({
    inputs: { scenario: 'High', lifts: { Low: '2.5', Base: '7', High: '12.25' }, lifetimeRevenue: '1200.50', costPerClick: '' },
  }))
})

it('?from= carries a forecast length that is not 12, and a 12 month version carries none', async () => {
  const from = async (saved: Assumptions) => {
    m.create.mockClear()
    m.saved.mockResolvedValue({ id: VERSION, runId: RUN, presentation: makePresentation(prospect, saved, buildReport(SAMPLE_SOURCE, saved, MODEL_RATES)) })
    await thrown({ from: VERSION })
    return m.create.mock.calls[0][0].inputs
  }
  expect((await from({ ...inputs, horizonMonths: 24 })).horizonMonths).toBe(24)
  expect(Object.keys(await from(inputs))).not.toContain('horizonMonths')
})

it('?from= on a version whose opportunity already has a draft opens that draft, with no step so it opens where it was', async () => {
  const OPEN_DRAFT = '77777777-6666-4555-8444-333333333333'
  m.saved.mockResolvedValue({ id: VERSION, runId: RUN, presentation: makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES)) })
  m.create.mockResolvedValue({ id: OPEN_DRAFT, revision: 4 })
  expect(await thrown({ from: VERSION })).toBe(`redirect ${OPPORTUNITY_PATH}/draft/${OPEN_DRAFT}`)
})

it('?from= with an invalid or unknown id is not found, and makes no draft', async () => {
  expect(await thrown({ from: 'not-a-uuid' })).toBe('not found')
  m.saved.mockResolvedValue(null)
  expect(await thrown({ from: VERSION })).toBe('not found')
  expect(m.create).not.toHaveBeenCalled()
})

it('?from= says it could not open the version when the read or the draft write fails', async () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  m.saved.mockRejectedValue(new Error('read failed'))
  await open({ from: VERSION })
  expect(screen.getByRole('status')).toHaveTextContent('Could not open the saved version. Reload to try again.')
  cleanup()
  m.saved.mockResolvedValue({ id: VERSION, runId: RUN, presentation: makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES)) })
  m.create.mockRejectedValue(new Error('insert failed'))
  await open({ from: VERSION })
  expect(screen.getByRole('status')).toHaveTextContent('Could not open the saved version. Reload to try again.')
  const lines = spy.mock.calls.map((call) => call.map(String).join(' '))
  expect(lines).toContain('[aeo-opportunity-model] open for edit failed reason=Error')
  expect(lines).toContain(`[aeo-opportunity-model] draft from version failed reason=Error version=${VERSION}`)
  spy.mockRestore()
})

const savedThrown = async () => {
  try { await SavedListPage() } catch (error) { return (error as Error).message }
  return 'no throw'
}

it('/saved and /saved?before= both redirect to the Saved tab first page, dropping the old cursor', async () => {
  // The page takes no searchParams, so an old `before` cannot reach the redirect: both land on the same URL.
  expect(SavedListPage.length).toBe(0)
  expect(await savedThrown()).toBe(`redirect ${OPPORTUNITY_PATH}?tab=saved`)
})

it('/saved keeps the access gate before redirecting', async () => {
  m.access.mockResolvedValue({ ok: false, reason: 'forbidden' })
  render(await SavedListPage() as React.ReactElement)
  expect(screen.queryByRole('heading', { name: 'AEO Opportunity Model' })).toBeNull()
})
