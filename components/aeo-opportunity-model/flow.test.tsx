import { afterEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { webcrypto } from 'node:crypto'
import type { Draft, DraftStep } from '@/lib/aeo-opportunity-model/drafts-store'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID } from '@/lib/aeo-opportunity-model/sheet/config'
import { DraftCannotOpen, Flow, NewOpportunityFlow, STEP_HELP, type ToolModel } from './flow'
import { DRAFT_CORRUPT } from './messages'
import { clearDraftWrites } from './draft-save-queue'
import { loadOpportunityEvidenceAction, openPitchAction, suggestMatchesAction } from '@/app/actions/aeo-opportunity-model'
import { evidenceSchema } from '@/lib/aeo-opportunity-model/evidence'

const { push, updateDraftAction, saveOpportunityVersionAction } = vi.hoisted(() => ({ push: vi.fn(), updateDraftAction: vi.fn(), saveOpportunityVersionAction: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }))
vi.mock('@/components/charts/line-chart', () => ({ LineChart: () => <div /> }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({
  listPitchesAction: vi.fn(async () => ({ ok: true, pitches: [] })), openPitchAction: vi.fn(),
  createDraftAction: vi.fn(), updateDraftAction, suggestMatchesAction: vi.fn(), loadOpportunityEvidenceAction: vi.fn(),
  readPromptsAction: vi.fn(), saveMatchesAction: vi.fn(), saveOpportunityVersionAction,
}))
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); clearDraftWrites() })

const PATH = '/tools/new-business/aeo-opportunity-model'
const ID = '99999999-8888-4777-8666-555555555555'
const MODEL: ToolModel = { config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, fallback: false }
const draft = (over: Partial<Draft> = {}): Draft => ({
  id: ID, runId: null, source: { kind: 'pitch', pitchId: 'or_abc' },
  prospect: { project: 'Now Sports', brand: 'Now Sports', domain: 'nowsports.com', market: 'US' }, step: 'prospect',
  inputs: { lifts: { Low: '', Base: '', High: '' }, lifetimeRevenue: '', costPerClick: '', scenario: 'Base' },
  evidence: null, token: null, revision: 3, updatedAt: '2026-12-08T16:02:00.000Z', updatedBy: 'tina@avenuez.com', ...over,
})
const flow = (step: DraftStep, over: Partial<Draft> = {}) => render(<Flow draft={draft(over)} step={step} model={MODEL} admin={false} />)

// Spec 5.2 to 5.5, word for word. Written out here so a change to STEP_HELP cannot pass by changing both.
const SPEC_HELP: Record<DraftStep, string> = {
  prospect: "Pick the prospect's pitch. It's the AI visibility check we already ran for them. Then click Continue.",
  evidence: "Click Get evidence. It takes about a minute or two. You don't need to set anything first.",
  assumptions: 'Set how much visibility could grow in each case, then enter the industry average LTV and CPC. Then click See results.',
  results: 'Walk the prospect through this. Switch Low, Base and High to compare. Edit the lifts here if they ask what if.',
}
const STEPS: DraftStep[] = ['prospect', 'evidence', 'assumptions', 'results']

test('STEP_HELP holds the four What to do lines from spec 5.2 to 5.5 word for word', () => {
  expect(STEP_HELP).toEqual(SPEC_HELP)
})

test.each(STEPS.filter((s) => s !== 'prospect'))('the %s step shows its own What to do line and no other', (step) => {
  flow(step)
  expect(screen.getByText('What to do:')).toBeVisible()
  expect(screen.getByText(SPEC_HELP[step])).toBeVisible()
  for (const other of STEPS.filter((s) => s !== step)) expect(screen.queryByText(SPEC_HELP[other])).toBeNull()
})

// Click-through item 1 (2026-12-09). The pitch picker shows only on …/new (step-prospect.tsx), so a draft's step 1 cannot
// tell you to pick a pitch. My wording, wording approved 2026-12-09: written out here so a change cannot pass by changing both.
const DRAFT_PROSPECT = 'Enter or check the project name, brand and domain. Then click Continue.'
const SAVED_PROSPECT = "This prospect is from the saved version and can't be changed here. Click Continue."

test.each([
  ['a sample draft', { source: { kind: 'sample' } as const }],
  ['a pitch draft', {}],
])('step 1 of %s has no pitch picker and says to check the prospect, not to pick a pitch (item 1)', (_name, over) => {
  flow('prospect', over)
  expect(screen.getByText(DRAFT_PROSPECT)).toBeVisible()
  expect(screen.queryByText(SPEC_HELP.prospect)).toBeNull()
  expect(screen.queryByRole('searchbox')).toBeNull()
  for (const other of STEPS.filter((s) => s !== 'prospect')) expect(screen.queryByText(SPEC_HELP[other])).toBeNull()
})

// Click-through item 2: a sample has no Get evidence button (spec 11). My wording, wording approved 2026-12-09.
const SAMPLE_EVIDENCE = "This is sample data, so there's no evidence to get. Check what came back, then click Continue."

test('step 2 of a sample draft does not say to click Get evidence (item 2)', () => {
  flow('evidence', { source: { kind: 'sample' } })
  expect(screen.getByText(SAMPLE_EVIDENCE)).toBeVisible()
  expect(screen.queryByText(SPEC_HELP.evidence)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Get evidence' })).toBeNull()
})

// Click-through 2026-12-10: a pitch with more than 20 engines starts with none picked, so "You don't need to set anything
// first" was wrong there. My wording: written out here so a change cannot pass by changing both.
const PICK_HELP = "Pick up to 20 AI engines under Change what's included, then click Get evidence. It takes about a minute or two."

test('step 2 says to pick engines while none is picked on a pitch with more than 20, and the spec line once one is', async () => {
  const many = Array.from({ length: 21 }, (_, i) => ({ id: `ch-${i}`, description: `Engine ${i}` }))
  vi.mocked(openPitchAction).mockResolvedValue({
    ok: true, setup: null, pitch: { id: 'or_abc', name: 'Now Sports', brand: { name: 'Now Sports', domains: [] }, channels: many },
    defaultScope: { startDate: '2026-11-08', endDate: '2026-12-07', channelIds: [], profoundMonth: '2026-11' },
  } as never)
  flow('evidence')
  expect(await screen.findByText(PICK_HELP)).toBeVisible()
  expect(screen.queryByText(SPEC_HELP.evidence)).toBeNull()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Engine 0' }))
  expect(await screen.findByText(SPEC_HELP.evidence)).toBeVisible()
  expect(screen.queryByText(PICK_HELP)).toBeNull()
})

test('step 2 of a pitch draft keeps the spec line (item 2)', () => {
  flow('evidence')
  expect(screen.getByText(SPEC_HELP.evidence)).toBeVisible()
  expect(screen.queryByText(SAMPLE_EVIDENCE)).toBeNull()
})

// Click-through 2026-12-14: once the evidence was in, step 2 still said "Click Get evidence", beside a yellow "not yet
// checked" note and Check matches (200), so it read as if the 200 matches had to be checked first. My wording: written out
// here so a change cannot pass by changing both.
const READY_HELP = 'The evidence is in. Click Continue. Check matches is optional, only if a search term looks wrong.'
const SCOPE = { startDate: '2026-11-08', endDate: '2026-12-07', channelIds: ['ch-1'], profoundMonth: '2026-11' }
const loaded = (over: { setupRevision?: number; loadedAt?: string } = {}) => evidenceSchema.parse({
  version: 2, pitch: { id: 'or_abc', name: 'Now Sports' }, brandName: 'Now Sports', setupRevision: over.setupRevision ?? 5,
  loadedAt: over.loadedAt ?? new Date().toISOString(),
  peec: { startDate: SCOPE.startDate, endDate: SCOPE.endDate, engines: ['ChatGPT'] },
  profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
  ahrefs: { retrievedAt: null, units: null, requests: [] },
  observed: { promptCount: 1, zeroCount: 0, meanVisibility: 0.2, visibleChats: 4, totalChats: 20 },
  competitors: { status: 'none-tracked' },
  rows: [{ promptId: 'p1', topic: null, visibility: 0.2, profoundTerm: 'protein powder', profoundVolume: 1000, ahrefsKeyword: 'protein powder',
    ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'suggested' }],
})
const openedAt = (revision: number) => ({
  ok: true, pitch: { id: 'or_abc', name: 'Now Sports', brand: { name: 'Now Sports', domains: [] }, channels: [{ id: 'ch-1', description: 'ChatGPT' }] },
  setup: { projectId: 'or_abc', scope: SCOPE, matches: [], revision, updatedBy: 'tina@avenuez.com', updatedAt: '2026-12-08T15:00:00.000Z' },
  defaultScope: null,
}) as never
const opened = () => waitFor(() => expect(openPitchAction).toHaveBeenCalled()).then(() => act(async () => {}))

test('step 2 says to click Continue once the evidence is in and current (click-through 2026-12-14)', async () => {
  vi.mocked(openPitchAction).mockResolvedValue(openedAt(5))
  flow('evidence', { evidence: loaded(), token: 'b'.repeat(64) })
  expect(await screen.findByText(READY_HELP)).toBeVisible()
  expect(screen.queryByText(SPEC_HELP.evidence)).toBeNull()
})

test.each([
  ['the matches changed after it loaded, so Continue is locked', { setupRevision: 5 }, 6],
  ['it is more than a day old, so it says to get it again', { loadedAt: '2026-01-01T00:00:00.000Z' }, 5],
])('step 2 keeps the spec line when the evidence is in but %s', async (_name, over, revision) => {
  vi.mocked(openPitchAction).mockResolvedValue(openedAt(revision))
  flow('evidence', { evidence: loaded(over), token: 'b'.repeat(64) })
  await opened()
  expect(screen.getByText(SPEC_HELP.evidence)).toBeVisible()
  expect(screen.queryByText(READY_HELP)).toBeNull()
})

test('step 2 switches to the Continue line when Get evidence finishes, not while it runs', async () => {
  vi.mocked(openPitchAction).mockResolvedValue(openedAt(5))
  vi.mocked(suggestMatchesAction).mockResolvedValue({ ok: true, revision: 7, suggested: 1, checked: 0, needsTerm: 0, failed: null } as never)
  let finish: (value: unknown) => void = () => {}
  vi.mocked(loadOpportunityEvidenceAction).mockReturnValue(new Promise((done) => { finish = done }) as never)
  flow('evidence')
  await opened()
  expect(screen.getByText(SPEC_HELP.evidence)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Get evidence' }))
  await waitFor(() => expect(loadOpportunityEvidenceAction).toHaveBeenCalled())
  expect(screen.queryByText(READY_HELP)).toBeNull()
  await act(async () => finish({ ok: true, evidence: loaded({ setupRevision: 7 }), token: 'a'.repeat(64), promptText: { p1: 'Q' }, droppedMatches: 0, revision: 9 }))
  expect(await screen.findByText(READY_HELP)).toBeVisible()
  expect(screen.queryByText(SPEC_HELP.evidence)).toBeNull()
})

test('step 1 of a saved opportunity draft says its prospect cannot be changed (item 1)', () => {
  flow('prospect', { runId: '11111111-2222-4333-8444-555555555555' })
  expect(screen.getByText(SAVED_PROSPECT)).toBeVisible()
  expect(screen.queryByText(DRAFT_PROSPECT)).toBeNull()
  expect(screen.queryByText(SPEC_HELP.prospect)).toBeNull()
  for (const box of screen.getAllByRole('textbox')) expect(box).toHaveAttribute('readonly')
})

test('a new opportunity shows the title, step 1 and its What to do line', () => {
  render(<NewOpportunityFlow />)
  expect(screen.getByRole('heading', { level: 1, name: 'New opportunity' })).toBeVisible()
  expect(screen.getByText(SPEC_HELP.prospect)).toBeVisible()
  expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('1 Prospect')
})

test('the header names the draft by its project, and a draft with no project yet is a new opportunity', () => {
  flow('evidence')
  expect(screen.getByRole('heading', { level: 1, name: 'Now Sports' })).toBeVisible()
  cleanup()
  flow('prospect', { prospect: { project: '', brand: '', domain: '', market: 'US' } })
  expect(screen.getByRole('heading', { level: 1, name: 'New opportunity' })).toBeVisible()
})

test('the step bar marks the steps done before this one and the current one, as the mockup does', () => {
  flow('assumptions')
  const steps = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem')
  expect(steps.map((s) => s.textContent)).toEqual(['✓ Prospect', '✓ Evidence', '3 Assumptions', '4 Results'])
  expect(steps[2]).toHaveAttribute('aria-current', 'step')
})

test('every step links back to all opportunities', () => {
  for (const step of STEPS) {
    flow(step)
    expect(screen.getByRole('link', { name: '‹ All opportunities' })).toHaveAttribute('href', PATH)
    cleanup()
  }
})

test('Back goes to the step before in the URL on steps 2 to 4', () => {
  const back: Record<Exclude<DraftStep, 'prospect'>, string> = {
    evidence: `${PATH}/draft/${ID}?step=prospect`,
    assumptions: `${PATH}/draft/${ID}?step=evidence`,
    results: `${PATH}/draft/${ID}?step=assumptions`,
  }
  for (const step of ['evidence', 'assumptions', 'results'] as const) {
    flow(step)
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', back[step])
    cleanup()
  }
})

test('C6: step 1 has one way back to the hub, All opportunities, and no Back, on a draft and on a new opportunity', () => {
  flow('prospect')
  expect(screen.queryByRole('link', { name: 'Back' })).toBeNull()
  expect(screen.getAllByRole('link', { name: '‹ All opportunities' })).toHaveLength(1)
  cleanup()
  render(<NewOpportunityFlow />)
  expect(screen.queryByRole('link', { name: 'Back' })).toBeNull()
  expect(screen.getByRole('link', { name: '‹ All opportunities' })).toHaveAttribute('href', PATH)
})

test('step 1 of a draft shows the prospect step, step 2 the evidence step, step 3 the assumptions step, step 4 the results step', () => {
  flow('prospect')
  expect(screen.getByRole('button', { name: 'Continue' })).toBeVisible()
  cleanup()
  flow('evidence')
  expect(screen.getByRole('button', { name: 'Get evidence' })).toBeVisible()
  cleanup()
  flow('assumptions')
  expect(screen.getByRole('button', { name: 'See results' })).toBeVisible()
  expect(screen.getAllByRole('textbox')).toHaveLength(5)
  expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Get evidence' })).toBeNull()
  cleanup()
  // A sample draft, so Results has numbers to show (a pitch draft with no evidence shows only the way back, step-results.test.tsx).
  flow('results', { source: { kind: 'sample' }, inputs: { lifts: { Low: '10', Base: '20', High: '30' }, lifetimeRevenue: '250', costPerClick: '1.5', scenario: 'Base' } })
  expect(screen.getByRole('button', { name: 'Save version' })).toBeVisible()
  expect(screen.getByRole('region', { name: 'Where visibility could go' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Get evidence' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'See results' })).toBeNull()
  // The lifts are edited behind Edit (spec 5.5), so no field shows until it is clicked.
  expect(screen.queryByRole('textbox')).toBeNull()
})

test('a draft that cannot be read says so in one line and links back to the hub', () => {
  render(<DraftCannotOpen />)
  expect(DRAFT_CORRUPT).toBe("This draft can't be opened. Delete it and start again.")
  expect(screen.getByText(DRAFT_CORRUPT)).toBeVisible()
  expect(screen.getByRole('link', { name: '‹ All opportunities' })).toHaveAttribute('href', PATH)
})

// ---- R26: the header's Back on Assumptions and Results sends what is waiting first (final review I1) ----

const TYPED = { lifts: { Low: '10', Base: '20', High: '30' }, lifetimeRevenue: '250', costPerClick: '1.5', scenario: 'Base' as const }

test.each([
  ['results', 'assumptions'],
  ['assumptions', 'evidence'],
] as const)('Back on %s sends the edit still waiting, and opens the step before only once it has answered', async (step, before) => {
  let answer: (value: unknown) => void = () => {}
  updateDraftAction.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
  flow(step, { source: { kind: 'sample' }, step, inputs: TYPED })
  if (step === 'results') fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Base' }), { target: { value: '25' } })
  fireEvent.click(screen.getByRole('link', { name: 'Back' }))
  await waitFor(() => expect(updateDraftAction).toHaveBeenCalledWith({ draftId: ID, revision: 3, inputs: { ...TYPED, lifts: { ...TYPED.lifts, Base: '25' } } }))
  expect(push).not.toHaveBeenCalled()
  await act(async () => { answer({ ok: true, revision: 4 }) })
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=${before}`))
  expect(push).toHaveBeenCalledTimes(1)
})

test('Back with nothing waiting opens the step before at once and writes nothing', async () => {
  flow('results', { source: { kind: 'sample' }, step: 'results', inputs: TYPED })
  fireEvent.click(screen.getByRole('link', { name: 'Back' }))
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=assumptions`))
  expect(updateDraftAction).not.toHaveBeenCalled()
})

// ---- Round A, R28: Back clicked while Save version is moving the user ----

test('R28: Back clicked during a pending save stands down once the save lands, so only the saved page opens', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const SAVED = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
  let answer: (value: unknown) => void = () => {}
  saveOpportunityVersionAction.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
  flow('results', { source: { kind: 'sample' }, step: 'results', inputs: TYPED })
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }))
  await waitFor(() => expect(saveOpportunityVersionAction).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('link', { name: 'Back' }))
  await act(async () => { await Promise.resolve() })
  expect(push).not.toHaveBeenCalled()
  await act(async () => { answer({ ok: true, id: SAVED }) })
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/saved/${SAVED}`))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
  expect(push).toHaveBeenCalledTimes(1)
})

test('R28: Back during a save that is refused still goes back', async () => {
  vi.stubGlobal('crypto', webcrypto)
  let answer: (value: unknown) => void = () => {}
  saveOpportunityVersionAction.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
  flow('results', { source: { kind: 'sample' }, step: 'results', inputs: TYPED })
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }))
  await waitFor(() => expect(saveOpportunityVersionAction).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('link', { name: 'Back' }))
  await act(async () => { answer({ ok: false, error: 'Could not save the version. Try again.' }) })
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=assumptions`))
  expect(push).toHaveBeenCalledTimes(1)
})

// ---- Round A minors, R28: the leaving mark is set when Save version starts ----

test('R28: Back clicked at once with Save version, before the save registers its write, ends only on the saved page', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const SAVED = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
  let answer: (value: unknown) => void = () => {}
  saveOpportunityVersionAction.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
  flow('results', { source: { kind: 'sample' }, step: 'results', inputs: TYPED })
  // Same tick: the save is still in its flush, so it has no draft write for Back to wait on.
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }))
  fireEvent.click(screen.getByRole('link', { name: 'Back' }))
  expect(saveOpportunityVersionAction).not.toHaveBeenCalled()
  await waitFor(() => expect(saveOpportunityVersionAction).toHaveBeenCalledTimes(1))
  expect(push).not.toHaveBeenCalled()
  await act(async () => { answer({ ok: true, id: SAVED }) })
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/saved/${SAVED}`))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
  expect(push).toHaveBeenCalledTimes(1)
})

test('R28: Back clicked after a refused save still goes back', async () => {
  vi.stubGlobal('crypto', webcrypto)
  saveOpportunityVersionAction.mockResolvedValue({ ok: false, error: 'Could not save the version. Try again.' })
  flow('results', { source: { kind: 'sample' }, step: 'results', inputs: TYPED })
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }))
  expect(await screen.findByText('Could not save the version. Try again.')).toBeVisible()
  fireEvent.click(screen.getByRole('link', { name: 'Back' }))
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=assumptions`))
  expect(push).toHaveBeenCalledTimes(1)
})

test('R28: Back clicked at once with a save that throws still goes back', async () => {
  vi.stubGlobal('crypto', webcrypto)
  let fail: (error: Error) => void = () => {}
  saveOpportunityVersionAction.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject }))
  flow('results', { source: { kind: 'sample' }, step: 'results', inputs: TYPED })
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }))
  fireEvent.click(screen.getByRole('link', { name: 'Back' }))
  await waitFor(() => expect(saveOpportunityVersionAction).toHaveBeenCalledTimes(1))
  await act(async () => { fail(new Error('network')) })
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=assumptions`))
  expect(push).toHaveBeenCalledTimes(1)
})
