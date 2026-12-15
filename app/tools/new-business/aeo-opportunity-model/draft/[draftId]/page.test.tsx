import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Draft } from '@/lib/aeo-opportunity-model/drafts-store'
import { evidenceSchema, type Evidence } from '@/lib/aeo-opportunity-model/evidence'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID } from '@/lib/aeo-opportunity-model/sheet/config'

const m = vi.hoisted(() => ({ access: vi.fn(), get: vi.fn(), read: vi.fn(), runModel: vi.fn(), openPitch: vi.fn(), readPrompts: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  notFound: () => { throw new Error('not found') },
}))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: vi.fn(async () => ({ user: { role: 'INTERNAL_ANALYST', email: 'ana@avenuez.com' } })) }))
vi.mock('@/lib/aeo-opportunity-model/access', () => ({ opportunityAccess: m.access }))
vi.mock('@/lib/db/client', () => ({ db: {} }))
vi.mock('@/lib/aeo-opportunity-model/drafts-store', async (original) => ({ ...await original<object>(), getDraft: m.get }))
vi.mock('@/lib/aeo-opportunity-model/sheet/current', () => ({ readCurrentModel: m.read }))
vi.mock('@/lib/aeo-opportunity-model/store', () => ({ latestRunModelId: m.runModel }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({
  listPitchesAction: vi.fn(), openPitchAction: m.openPitch, createDraftAction: vi.fn(), updateDraftAction: vi.fn(), readPromptsAction: m.readPrompts,
}))
import Page, { maxDuration } from './page'

const PATH = '/tools/new-business/aeo-opportunity-model'
const ID = '99999999-8888-4777-8666-555555555555'
const HELP = {
  prospect: "Pick the prospect's pitch. It's the AI visibility check we already ran for them. Then click Continue.",
  evidence: "Click Get evidence. It takes about a minute or two. You don't need to set anything first.",
  assumptions: 'Set how much visibility could grow in each case, then enter the industry average LTV and CPC. Then click See results.',
}
const EVIDENCE: Evidence = evidenceSchema.parse({
  version: 2, pitch: { id: 'or_abc', name: 'Now Sports' }, brandName: 'Now Sports', setupRevision: 5,
  loadedAt: new Date().toISOString(),
  peec: { startDate: '2026-11-08', endDate: '2026-12-07', engines: ['ChatGPT'] },
  profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
  ahrefs: { retrievedAt: null, units: null, requests: [] },
  observed: { promptCount: 1, zeroCount: 0, meanVisibility: 0.2, visibleChats: 5, totalChats: 20 },
  competitors: { status: 'none-tracked' },
  rows: [{ promptId: 'p1', topic: 'Protein', visibility: 0.2, profoundTerm: 'protein powder', profoundVolume: 1000, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'checked' }],
})
// Stored at Assumptions, so it has evidence: a pitch draft with none opens on Evidence (staging 2026-12-14).
const stored = (over: Partial<Draft> = {}): Draft => ({
  id: ID, runId: null, source: { kind: 'pitch', pitchId: 'or_abc' },
  prospect: { project: 'Now Sports', brand: 'Now Sports', domain: 'nowsports.com', market: 'US' }, step: 'assumptions',
  inputs: { lifts: { Low: '', Base: '', High: '' }, lifetimeRevenue: '', costPerClick: '', scenario: 'Base' },
  evidence: EVIDENCE, token: 'a'.repeat(64), revision: 3, updatedAt: '2026-12-08T16:02:00.000Z', updatedBy: 'tina@avenuez.com', ...over,
})

type Search = Record<string, string | string[]>
const call = (draftId: string, search: Search = {}) => Page({ params: Promise.resolve({ draftId }), searchParams: Promise.resolve(search) })
const open = async (search: Search = {}, draftId = ID) => render(await call(draftId, search))
const thrown = async (search: Search = {}, draftId = ID) => {
  try { await call(draftId, search) } catch (error) { return (error as Error).message }
  return 'no throw'
}

beforeEach(() => {
  m.access.mockResolvedValue({ ok: true, email: 'ana@avenuez.com', admin: false })
  m.get.mockResolvedValue(stored())
  m.read.mockResolvedValue({ ok: true, config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, checkedAt: new Date() })
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

it('keeps the page limit at 300 seconds (spec 4)', () => {
  expect(maxDuration).toBe(300)
})

it('keeps the access gate: a refusal shows No access and reads no draft', async () => {
  m.access.mockResolvedValue({ ok: false, reason: 'forbidden' })
  await open()
  expect(screen.getByText('This tool is open to Avenue Z staff who sign in with an @avenuez.com email.')).toBeVisible()
  expect(m.get).not.toHaveBeenCalled()
})

it('opens the step named in the URL', async () => {
  await open({ step: 'evidence' })
  expect(m.get).toHaveBeenCalledWith(ID)
  expect(screen.getByText(HELP.evidence)).toBeVisible()
})

// Issue map finding 12: Results' Check matches link adds matches=1, and Evidence then opens its matches table by itself.
it('passes ?matches=1 on the Evidence step through, so the step reads the questions with no click', async () => {
  m.openPitch.mockResolvedValue({
    ok: true, pitch: { id: 'or_abc', name: 'Now Sports', brand: { name: 'Now Sports', domains: ['nowsports.com'] }, channels: [{ id: 'ch-1', description: 'ChatGPT' }] },
    setup: null, defaultScope: { startDate: '2026-11-08', endDate: '2026-12-07', channelIds: ['ch-1'], profoundMonth: '2026-11' },
  })
  m.readPrompts.mockResolvedValue({ ok: true, rows: [] })
  await open({ step: 'evidence', matches: '1' })
  await waitFor(() => expect(m.readPrompts).toHaveBeenCalledTimes(1))
  cleanup()
  m.readPrompts.mockClear()
  // Without the flag, or with any other value, nothing is read until Check matches is clicked.
  for (const search of [{ step: 'evidence' }, { step: 'evidence', matches: 'yes' }] as Search[]) {
    m.openPitch.mockClear()
    await open(search)
    await waitFor(() => expect(m.openPitch).toHaveBeenCalledTimes(1))
    cleanup()
  }
  expect(m.readPrompts).not.toHaveBeenCalled()
})

it('with no ?step= opens the stored step', async () => {
  await open()
  expect(screen.getByText(HELP.assumptions)).toBeVisible()
})

it('a step that is not one of the four opens the stored step', async () => {
  await open({ step: 'nonsense' })
  expect(screen.getByText(HELP.assumptions)).toBeVisible()
  cleanup()
  await open({ step: ['evidence', 'results'] })
  expect(screen.getByText(HELP.evidence)).toBeVisible()
})

// Staging 2026-12-14: a deleted draft's link showed the bare 404 with no way back. A save deletes the draft too (store.ts).
it('a missing draft says it was deleted or saved as a version and links to the hub', async () => {
  m.get.mockResolvedValue(null)
  expect(await thrown()).toBe('no throw')
  await open({ step: 'results' })
  expect(screen.getByText('This draft was deleted or saved as a version.')).toBeVisible()
  expect(screen.getByRole('link', { name: '‹ All opportunities' })).toHaveAttribute('href', PATH)
  expect(screen.queryByRole('list', { name: 'Steps' })).toBeNull()
  expect(m.read).not.toHaveBeenCalled()
})

it('an id that is not a draft id is not found and reads nothing', async () => {
  expect(await thrown({}, 'not-a-uuid')).toBe('not found')
  expect(m.get).not.toHaveBeenCalled()
})

it('a stored draft that fails to parse says it cannot be opened and links to the hub', async () => {
  m.get.mockRejectedValue(new Error('draft-parse'))
  await open()
  expect(screen.getByText("This draft can't be opened. Delete it and start again.")).toBeVisible()
  expect(screen.getByRole('link', { name: '‹ All opportunities' })).toHaveAttribute('href', PATH)
})

it('any other read failure is not called corrupt: it throws to the error page', async () => {
  m.get.mockRejectedValue(new Error('connection reset'))
  expect(await thrown()).toBe('connection reset')
})

it('still opens when the model settings cannot be read', async () => {
  m.read.mockResolvedValue({ ok: false })
  await open({ step: 'prospect' })
  // A draft's step 1 has no pitch picker, so it has its own line (click-through item 1).
  expect(screen.getByText('Enter or check the project name, brand and domain. Then click Continue.')).toBeVisible()
})

// ---- "The model has changed since this version was saved." (sheet-sync spec :237, ruling R25) ----
const RUN = '11111111-2222-4333-8444-555555555555'
const CHANGED = 'The model has changed since this version was saved.'

it('a draft from a version saved on other rates says the model has changed, on every step', async () => {
  m.get.mockResolvedValue(stored({ runId: RUN }))
  m.runModel.mockResolvedValue('b'.repeat(64))
  for (const step of ['prospect', 'evidence', 'assumptions', 'results']) {
    await open({ step })
    expect(screen.getByText(CHANGED)).toBeVisible()
    cleanup()
  }
  expect(m.runModel).toHaveBeenCalledWith(RUN)
})

it('hides the line when the run was saved on the current rates', async () => {
  m.get.mockResolvedValue(stored({ runId: RUN }))
  m.runModel.mockResolvedValue(BUILTIN_MODEL_ID)
  await open()
  expect(screen.queryByText(CHANGED)).toBeNull()
})

it('hides the line on a draft with no run and reads nothing', async () => {
  await open()
  expect(screen.queryByText(CHANGED)).toBeNull()
  expect(m.runModel).not.toHaveBeenCalled()
})

it('compares with the built-in id when the model settings cannot be read, as the old page did', async () => {
  m.get.mockResolvedValue(stored({ runId: RUN }))
  m.read.mockResolvedValue({ ok: false })
  m.runModel.mockResolvedValue('b'.repeat(64))
  await open()
  expect(screen.getByText(CHANGED)).toBeVisible()
  expect(screen.getByText("Couldn't read the latest model settings. Showing the built-in values.")).toBeVisible()
})

it('a failed run read hides the line and logs a code, never the page', async () => {
  m.get.mockResolvedValue(stored({ runId: RUN }))
  m.runModel.mockRejectedValue(new Error('boom'))
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  await open()
  expect(screen.queryByText(CHANGED)).toBeNull()
  expect(screen.getByText(HELP.assumptions)).toBeVisible()
  expect(errors.mock.calls.map((c) => c.join(' '))).toEqual([expect.stringMatching(/^\[aeo-opportunity-model\] run model read failed reason=\S+ run=11111111/)])
  errors.mockRestore()
})

// ---- Audit finding 4: LTV and CPC are required, so a draft without both never opens on Results ----

const RESULTS_HELP = 'Walk the prospect through this. Switch Low, Base and High to compare. Edit the lifts here if they ask what if.'
const dollars = (lifetimeRevenue: string, costPerClick: string) => ({ lifts: { Low: '10', Base: '20', High: '30' }, lifetimeRevenue, costPerClick, scenario: 'Base' as const })

it('audit finding 4: a draft stored at Results with a blank LTV opens at Assumptions with the required line, and no Results', async () => {
  m.get.mockResolvedValue(stored({ step: 'results', inputs: dollars('', '1.50') }))
  await open()
  expect(screen.getByText(HELP.assumptions)).toBeVisible()
  expect(screen.getByText('Enter the industry average LTV.')).toBeVisible()
  expect(screen.queryByText(RESULTS_HELP)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Save version' })).toBeNull()
})

it('audit finding 4: ?step=results with a blank CPC opens at Assumptions too', async () => {
  m.get.mockResolvedValue(stored({ step: 'results', inputs: dollars('250.00', '') }))
  await open({ step: 'results' })
  expect(screen.getByText(HELP.assumptions)).toBeVisible()
  expect(screen.getByText('Enter the industry average CPC.')).toBeVisible()
})

it('audit finding 4: a draft with both figures opens at Results as stored', async () => {
  m.get.mockResolvedValue(stored({ step: 'results', inputs: dollars('250.00', '1.50') }))
  await open()
  expect(screen.getByText(RESULTS_HELP)).toBeVisible()
})

// ---- Staging 2026-12-14: a typed ?step= can't skip Evidence on a pitch draft with no evidence ----

const current = () => screen.getByRole('list', { name: 'Steps' }).querySelector('[aria-current="step"]')?.textContent

it('a pitch draft with no evidence that asks for Assumptions or Results opens on Evidence, and the header ticks nothing past it', async () => {
  const both = dollars('250.00', '1.50')
  const cases: [Partial<Draft>, Search][] = [
    [{ step: 'evidence' }, { step: 'assumptions' }],
    [{ step: 'evidence', inputs: both }, { step: 'results' }],
    // The stored step is held to the same rule, and it comes before the blank LTV rule.
    [{ step: 'results', inputs: both }, {}],
    [{ step: 'results', inputs: dollars('', '1.50') }, { step: 'results' }],
  ]
  for (const [over, search] of cases) {
    m.get.mockResolvedValue(stored({ evidence: null, token: null, ...over }))
    await open(search)
    expect(screen.getByText(HELP.evidence)).toBeVisible()
    expect(current()).toBe('2 Evidence')
    expect(screen.queryByText('✓ Evidence')).toBeNull()
    expect(screen.queryByText(HELP.assumptions)).toBeNull()
    expect(screen.queryByText(RESULTS_HELP)).toBeNull()
    cleanup()
  }
})

it('a pitch draft with no evidence still opens Prospect and Evidence as asked', async () => {
  m.get.mockResolvedValue(stored({ evidence: null, token: null, step: 'evidence' }))
  await open({ step: 'prospect' })
  expect(screen.getByText('Enter or check the project name, brand and domain. Then click Continue.')).toBeVisible()
})

it('a pitch draft with evidence opens Assumptions and Results as asked', async () => {
  m.get.mockResolvedValue(stored({ inputs: dollars('250.00', '1.50') }))
  await open({ step: 'assumptions' })
  expect(screen.getByText(HELP.assumptions)).toBeVisible()
  cleanup()
  await open({ step: 'results' })
  expect(screen.getByText(RESULTS_HELP)).toBeVisible()
  expect(current()).toBe('4 Results')
})

it('a sample draft has no evidence to get, so it opens Assumptions and Results as asked', async () => {
  m.get.mockResolvedValue(stored({ source: { kind: 'sample' }, evidence: null, token: null, inputs: dollars('250.00', '1.50') }))
  await open({ step: 'assumptions' })
  expect(screen.getByText(HELP.assumptions)).toBeVisible()
  cleanup()
  await open({ step: 'results' })
  expect(screen.getByText(RESULTS_HELP)).toBeVisible()
})
