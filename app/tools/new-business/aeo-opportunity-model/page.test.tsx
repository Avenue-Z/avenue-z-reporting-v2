import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildReport, makePresentation } from '@/lib/aeo-opportunity-model/presentation'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID, type ModelConfig } from '@/lib/aeo-opportunity-model/sheet/config'

const m = vi.hoisted(() => ({
  read: vi.fn(), check: vi.fn(), after: vi.fn(), saved: vi.fn(), open: vi.fn(),
}))
vi.mock('next/server', () => ({ after: m.after }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), notFound: () => { throw new Error('not found') } }))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: vi.fn(async () => ({ user: { role: 'INTERNAL_ANALYST', email: 'ana@avenuez.com' } })) }))
vi.mock('@/lib/aeo-outbound/access', () => ({ outboundAccess: vi.fn(async () => ({ ok: true, email: 'ana@avenuez.com', admin: false })) }))
vi.mock('@/lib/db/client', () => ({ db: {} }))
vi.mock('@/lib/aeo-opportunity-model/sheet/current', () => ({ readCurrentModel: m.read }))
vi.mock('@/lib/aeo-opportunity-model/sheet/run', async (original) => ({ ...await original<object>(), checkModelSheet: m.check }))
vi.mock('@/lib/aeo-opportunity-model/store', () => ({ getSavedVersion: m.saved }))
vi.mock('@/components/charts/line-chart', () => ({ LineChart: () => <div /> }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({
  saveOpportunityVersionAction: vi.fn(), markOpportunityPresentedAction: vi.fn(),
  listPitchesAction: async () => ({ ok: true, pitches: [] }), openPitchAction: m.open, readPromptsAction: vi.fn(),
  saveMatchesAction: vi.fn(), loadOpportunityEvidenceAction: vi.fn(),
}))
import Page from './page'

const FALLBACK = "Couldn't read the latest model settings. Showing the built-in values."
const CHANGED = 'The model has changed since this version was saved.'
const HOUR = 3_600_000
const sheetConfig: ModelConfig = {
  rates: { ...MODEL_RATES, visitRate: 0.07 },
  lifts: { Low: 4, Base: 8, High: 16 },
  guidance: { lift: 'Sheet lift hint.', ltv: 'Sheet LTV hint.', cpc: 'Sheet CPC hint.' },
}
const SHEET_ID = 'a'.repeat(64)

const open = async (from?: string) => render(await Page({ searchParams: Promise.resolve(from === undefined ? {} : { from }) }))
const scheduled = () => m.after.mock.calls.map(([callback]) => callback as () => Promise<void>)

beforeEach(() => {
  m.check.mockResolvedValue({ outcome: 'unchanged', problems: 0, posted: 'none' })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it('shows the built-in model with the fallback line when the model read fails, and still schedules one check', async () => {
  m.read.mockResolvedValue({ ok: false })
  await open()
  expect(screen.getByText(FALLBACK)).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Base' })).toHaveValue(String(BUILTIN_CONFIG.lifts.Base))
  expect(screen.getByText(/set them against the top competitor/)).toBeVisible()
  expect(scheduled()).toHaveLength(1)
  await scheduled()[0]()
  expect(m.check).toHaveBeenCalledTimes(1)
})

it('runs the scheduled check only when the last check is more than an hour old', async () => {
  m.read.mockResolvedValue({ ok: true, config: sheetConfig, id: SHEET_ID, notice: null, checkedAt: new Date(Date.now() - 2 * HOUR) })
  await open()
  expect(screen.queryByText(FALLBACK)).toBeNull()
  expect(screen.getByText('Sheet lift hint.')).toBeVisible()
  expect(scheduled()).toHaveLength(1)
  await scheduled()[0]()
  expect(m.check).toHaveBeenCalledTimes(1)

  cleanup()
  m.after.mockClear()
  m.check.mockClear()
  m.read.mockResolvedValue({ ok: true, config: sheetConfig, id: SHEET_ID, notice: null, checkedAt: new Date(Date.now() - 5 * 60_000) })
  await open()
  expect(scheduled()).toHaveLength(1)
  await scheduled()[0]()
  expect(m.check).not.toHaveBeenCalled()
})

it('logs a failed page check with a fixed line and never throws', async () => {
  m.read.mockResolvedValue({ ok: true, config: sheetConfig, id: SHEET_ID, notice: null, checkedAt: null })
  m.check.mockRejectedValue(new Error('SELECT secret params'))
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  await open()
  await expect(scheduled()[0]()).resolves.toBeUndefined()
  const lines = spy.mock.calls.map((call) => call.map(String).join(' '))
  expect(lines.filter((line) => line.startsWith('[aeo'))).toEqual(['[aeo-model-sheet] page check failed'])
  expect(lines.join('\n')).not.toContain('secret')
  spy.mockRestore()
})

it('shows the staff notice from the model read', async () => {
  const notice = "The model sheet changed on Dec 9 in a way the tool can't follow yet. Results still use the model checked on Dec 8."
  m.read.mockResolvedValue({ ok: true, config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice, checkedAt: new Date() })
  await open()
  expect(screen.getByText(notice)).toBeVisible()
})

const prospect = { project: 'Earlier walkthrough', brand: 'Example', domain: 'example.test', market: 'US' } as const
const inputs = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null } as const
const VERSION = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'

it('says the model changed when a version saved without rates is reopened on other accepted rates', async () => {
  m.read.mockResolvedValue({ ok: true, config: sheetConfig, id: SHEET_ID, notice: null, checkedAt: new Date() })
  m.saved.mockResolvedValue({ id: VERSION, presentation: makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES)) })
  await open(VERSION)
  expect(screen.getByText(CHANGED)).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Base' })).toHaveValue('20')
})

it('reopens a live version saved on the current rates on its own pitch, with no model change line', async () => {
  m.read.mockResolvedValue({ ok: true, config: sheetConfig, id: SHEET_ID, notice: null, checkedAt: new Date() })
  m.open.mockResolvedValue({ ok: false, error: 'closed' })
  const live = makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs, sheetConfig.rates), undefined, { id: SHEET_ID, rates: sheetConfig.rates })
  m.saved.mockResolvedValue({
    id: VERSION,
    presentation: { ...live, version: 2, model: 'live-v1', source: { pitch: { id: 'pitch-1', name: 'Pitch One' } } },
  })
  await open(VERSION)
  await waitFor(() => expect(m.open).toHaveBeenCalledWith('pitch-1'))
  expect(screen.queryByText(CHANGED)).toBeNull()
})
