'use client'
// A test renders the client component with function props. The directive keeps check:rsc from reading this file as a Server Component.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Draft } from '@/lib/aeo-opportunity-model/drafts-store'
import { evidenceSchema, type Evidence, type EvidenceRow } from '@/lib/aeo-opportunity-model/evidence'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import type { Match, SetupScope } from '@/lib/aeo-opportunity-model/setup'
import { StepEvidence } from './step-evidence'
import { StepResults } from './step-results'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID } from '@/lib/aeo-opportunity-model/sheet/config'
import { clearDraftWrites } from './draft-save-queue'

const { push, actions } = vi.hoisted(() => ({
  push: vi.fn(),
  actions: {
    openPitchAction: vi.fn(), suggestMatchesAction: vi.fn(), loadOpportunityEvidenceAction: vi.fn(),
    updateDraftAction: vi.fn(), readPromptsAction: vi.fn(), saveMatchesAction: vi.fn(), listPitchesAction: vi.fn(),
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }) }))
vi.mock('@/app/actions/aeo-opportunity-model', () => actions)
// Only the Step 2 and Results missing and zero-volume count test renders Results, which draws a chart.
vi.mock('@/components/charts/line-chart', () => ({ LineChart: () => <div /> }))

const PATH = '/tools/new-business/aeo-opportunity-model'
const ID = '99999999-8888-4777-8666-555555555555'
const PITCH = 'or_now'
const Q1 = 'Which protein brands offer both dairy-based and plant-based options?'
const Q2 = 'Which supplements have certification or testing programs for athletes?'
const Q3 = 'Which sports nutrition brands offer products designed for endurance training?'
const SCOPE = { startDate: '2026-11-08', endDate: '2026-12-07', channelIds: ['ch-1'], profoundMonth: '2026-11' }
const CHANNELS = [{ id: 'ch-1', description: 'ChatGPT' }]

// Spec 5.3, word for word.
const CHECKLIST = ['How often AI mentions them', 'A search term for each question', 'How many people ask AI about it', 'Google search volume where AI demand is missing']
const SCOPE_SUMMARY = "Change what's included (dates, AI engines, demand month)"
const PICK_ENGINES = 'Pick up to 20 AI engines, then Get evidence.'
const TERMS_CHANGED = 'The matches or settings for this pitch changed after these numbers were loaded. Get evidence again to update them.'
const DAY_OLD = 'This evidence is more than a day old. Get it again.'
const CHECKS_SAVED_UPDATING = 'Checks saved. Getting evidence again so the numbers use them.'
const CHECKS_SAVED_DONE = 'Checks saved. The numbers now use them.'
const SUGGESTED_LABEL = 'Based on suggested matches, not yet checked.'
// Spec 9.
const DRAFT_CONFLICT = 'Someone else changed this draft. Reload it.'
// Spec 6.3.
const SUGGEST_FAILED = "Search terms couldn't be suggested right now. You can add them under Check matches."

const row = (promptId: string, over: Partial<EvidenceRow>): EvidenceRow => ({
  promptId, topic: null, visibility: 0.2, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null,
  ahrefsQueried: false, matchStatus: null, ...over,
})
function evidence(over: { setupRevision?: number; loadedAt?: string; statuses?: ('suggested' | 'checked')[] } = {}): Evidence {
  const [s1, s2] = over.statuses ?? ['suggested', 'checked']
  return evidenceSchema.parse({
    version: 2, pitch: { id: PITCH, name: 'Now Sports' }, brandName: 'Now Sports', setupRevision: over.setupRevision ?? 5,
    loadedAt: over.loadedAt ?? new Date().toISOString(),
    peec: { startDate: SCOPE.startDate, endDate: SCOPE.endDate, engines: ['ChatGPT'] },
    profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
    ahrefs: { retrievedAt: null, units: null, requests: [] },
    observed: { promptCount: 3, zeroCount: 1, meanVisibility: 0.1439, visibleChats: 5, totalChats: 20 },
    competitors: { status: 'none-tracked' },
    rows: [
      row('p1', { profoundTerm: 'protein powder', profoundVolume: 336_993, ahrefsKeyword: 'protein powder', matchStatus: s1 }),
      // Measured zero demand: counts as no demand.
      row('p2', { profoundTerm: 'certified sports supplements', profoundVolume: 0, ahrefsKeyword: 'certified sports supplements', matchStatus: s2 }),
      // No match: Needs a term.
      row('p3', { visibility: 0 }),
    ],
  })
}
const MATCHES: Match[] = [
  { promptId: 'p1', profoundTerm: 'protein powder', ahrefsKeyword: 'protein powder', status: 'suggested', checkedBy: null },
  { promptId: 'p2', profoundTerm: 'certified sports supplements', ahrefsKeyword: 'certified sports supplements', status: 'checked', checkedBy: 'tina@avenuez.com' },
]
const setup = (revision = 5, matches = MATCHES, scope = SCOPE) => ({ projectId: PITCH, scope, matches, revision, updatedBy: 'tina@avenuez.com', updatedAt: '2026-12-08T15:00:00.000Z' })
// The server's default for a pitch with no saved scope (openPitchAction): it checks every engine up to 20, else none.
const opened = (over: { setup?: ReturnType<typeof setup> | null; channels?: typeof CHANNELS; defaultScope?: SetupScope } = {}) => {
  const channels = over.channels ?? CHANNELS
  const saved = over.setup === undefined ? setup() : over.setup
  return {
    ok: true, pitch: { id: PITCH, name: 'Now Sports', brand: { name: 'Now Sports', domains: ['nowsports.com'] }, channels },
    setup: saved,
    defaultScope: saved !== null ? null : over.defaultScope ?? { ...SCOPE, channelIds: channels.length > 20 ? [] : channels.map((c) => c.id) },
  }
}
const loadAnswer = (e = evidence({ setupRevision: 7 }), revision = 9) => ({
  ok: true, evidence: e, token: 'a'.repeat(64), promptText: { p1: Q1, p2: Q2, p3: Q3 }, droppedMatches: 0, revision,
})
const draft = (over: Partial<Draft> = {}): Draft => ({
  id: ID, runId: null, source: { kind: 'pitch', pitchId: PITCH },
  prospect: { project: 'Now Sports', brand: 'Now Sports', domain: 'nowsports.com', market: 'US' }, step: 'evidence',
  inputs: { lifts: { Low: '', Base: '', High: '' }, lifetimeRevenue: '', costPerClick: '', scenario: 'Base' },
  evidence: null, token: null, revision: 3, updatedAt: '2026-12-08T16:02:00.000Z', updatedBy: 'tina@avenuez.com', ...over,
})
const loadedDraft = (e = evidence()) => draft({ evidence: e, token: 'b'.repeat(64) })
const step = (d: Draft = draft(), suggestOn = true) => render(<StepEvidence draft={d} rates={MODEL_RATES} suggestOn={suggestOn} />)

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
const getEvidence = () => screen.getByRole('button', { name: 'Get evidence' })
const continueButton = () => screen.getByRole('button', { name: 'Continue' })
const checklist = () => within(screen.getByRole('list', { name: 'Get evidence' })).getAllByRole('listitem')
const states = () => checklist().map((item) => item.getAttribute('data-state'))
const scopeSection = () => screen.getByText(SCOPE_SUMMARY).closest('details') as HTMLDetailsElement
const opens = () => waitFor(() => expect(actions.openPitchAction).toHaveBeenCalled())

beforeEach(() => {
  actions.openPitchAction.mockResolvedValue(opened())
  actions.suggestMatchesAction.mockResolvedValue({ ok: true, revision: 7, suggested: 1, checked: 1, needsTerm: 1, failed: null })
  actions.loadOpportunityEvidenceAction.mockResolvedValue(loadAnswer())
  actions.updateDraftAction.mockResolvedValue({ ok: true, revision: 10 })
  actions.readPromptsAction.mockResolvedValue({ ok: true, rows: [
    { promptId: 'p1', text: Q1, topic: null, visibility: 0.2 }, { promptId: 'p2', text: Q2, topic: null, visibility: 0.2 },
    { promptId: 'p3', text: Q3, topic: null, visibility: 0 },
  ] })
  actions.saveMatchesAction.mockResolvedValue({ ok: true, revision: 6, dropped: 0, matches: MATCHES.map((m) => ({ ...m, status: 'checked', checkedBy: 'tina@avenuez.com' })) })
})
// Each test starts with no record of the draft's writes (draft-save-queue.ts writeDraft, ruling R24).
afterEach(() => { cleanup(); vi.resetAllMocks(); clearDraftWrites() })

// ---- Get evidence ----

test('a draft with no evidence shows Get evidence and Check matches (C1), and nothing came back yet', async () => {
  step()
  await opens()
  expect(getEvidence()).toBeEnabled()
  // No prompt has been read yet, so the control carries no count.
  expect(screen.getByRole('button', { name: 'Check matches' })).toBeEnabled()
  expect(screen.queryByRole('heading', { name: 'What came back' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
  expect(actions.suggestMatchesAction).not.toHaveBeenCalled()
  expect(actions.loadOpportunityEvidenceAction).not.toHaveBeenCalled()
})

test('clarity round 4: the Get evidence card says it suggests missing search terms with AI, with or without evidence', async () => {
  const line = 'Get evidence first uses AI to suggest a search term for any question without one.'
  step()
  await opens()
  expect(screen.getByText(line)).toBeVisible()
  expect(getEvidence().closest('section')).toContainElement(screen.getByText(line))
  cleanup()
  step(loadedDraft())
  await opens()
  expect(screen.getByText(line)).toBeVisible()
})

test('Paul review fix 1: with suggest switched off the AI line is gone, Get evidence still loads, and a question without a term needs one', async () => {
  // The server answers with no suggestions when AEO_OPPORTUNITY_SUGGEST is off (suggest.ts): stored terms only.
  actions.suggestMatchesAction.mockResolvedValue({ ok: true, revision: 5, suggested: 0, checked: 2, needsTerm: 1, failed: null })
  step(draft(), false)
  await opens()
  expect(screen.queryByText(/uses AI/)).toBeNull()
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledWith(expect.objectContaining({ projectId: PITCH, revision: 5 })))
  expect(await screen.findByRole('heading', { name: 'What came back' })).toBeVisible()
  expect(screen.queryByText(/uses AI/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Check matches (3)' }))
  const rows = (await screen.findAllByRole('row')).slice(1)
  expect(within(rows[2]).getByText('Needs a term')).toBeVisible()
})

test('Get evidence runs suggest then the load, and ticks the checklist lines in order with the spec words', async () => {
  const suggest = deferred<unknown>()
  const load = deferred<unknown>()
  actions.suggestMatchesAction.mockReturnValue(suggest.promise)
  actions.loadOpportunityEvidenceAction.mockReturnValue(load.promise)
  step()
  await opens()
  fireEvent.click(getEvidence())
  // Each line is its state glyph (hidden from screen readers) then the spec words.
  expect(checklist().map((item) => item.textContent?.replace(/^[✓●○]/, ''))).toEqual(CHECKLIST)
  expect(states()).toEqual(['running', 'running', 'waiting', 'waiting'])
  expect(actions.suggestMatchesAction).toHaveBeenCalledWith({ draftId: ID, pitchId: PITCH })
  expect(actions.loadOpportunityEvidenceAction).not.toHaveBeenCalled()

  await act(async () => { suggest.resolve({ ok: true, revision: 7, suggested: 2, checked: 0, needsTerm: 1, failed: null }) })
  expect(states()).toEqual(['done', 'done', 'running', 'running'])
  // `revision` is the SETUP revision suggest answered. `draftRevision` is the draft's, kept apart (Paul review fix 3).
  expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledWith({ projectId: PITCH, revision: 7, draftId: ID, draftRevision: 3 })

  await act(async () => { load.resolve(loadAnswer()) })
  expect(states()).toEqual(['done', 'done', 'done', 'done'])
  expect(screen.getByRole('heading', { name: 'What came back' })).toBeVisible()
  expect(screen.getByText('14.39%')).toBeVisible()
  expect(screen.getByText('336,993')).toBeVisible()
  expect(screen.getByText('33.33%')).toBeVisible() // Demand coverage, 1 of 3 as a percent (Summary!B9, audit finding 5)
  expect(screen.getByRole('button', { name: 'Check matches (3)' })).toBeVisible()
})

test('no draft write goes out while Get evidence runs, and Continue then carries the revision the load answered', async () => {
  const suggest = deferred<unknown>()
  const load = deferred<unknown>()
  actions.suggestMatchesAction.mockReturnValue(suggest.promise)
  actions.loadOpportunityEvidenceAction.mockReturnValue(load.promise)
  // The pitch's setup now matches the new evidence (setupRevision 7).
  actions.openPitchAction.mockResolvedValue(opened({ setup: setup(7) }))
  step(loadedDraft(evidence({ setupRevision: 7 })))
  await opens()
  fireEvent.click(getEvidence())
  expect(continueButton()).toBeDisabled()
  fireEvent.click(continueButton())
  await act(async () => { suggest.resolve({ ok: true, revision: 7, suggested: 2, checked: 0, needsTerm: 1, failed: null }) })
  fireEvent.click(continueButton())
  expect(actions.updateDraftAction).not.toHaveBeenCalled()
  await act(async () => { load.resolve(loadAnswer(evidence({ setupRevision: 7 }), 9)) })
  expect(actions.updateDraftAction).not.toHaveBeenCalled()

  fireEvent.click(continueButton())
  await waitFor(() => expect(actions.updateDraftAction).toHaveBeenCalledWith({ draftId: ID, revision: 9, step: 'assumptions' }))
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=assumptions`))
})

test('a second click on Get evidence while it runs starts nothing more', async () => {
  const suggest = deferred<unknown>()
  actions.suggestMatchesAction.mockReturnValue(suggest.promise)
  step()
  await opens()
  fireEvent.click(getEvidence())
  fireEvent.click(getEvidence())
  expect(getEvidence()).toBeDisabled()
  await act(async () => { suggest.resolve({ ok: true, revision: 7, suggested: 2, checked: 0, needsTerm: 1, failed: null }) })
  await waitFor(() => expect(states()).toEqual(['done', 'done', 'done', 'done']))
  expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1)
  expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledTimes(1)
})

test('a suggest that failed for some questions shows the spec 6.3 line, and the load still runs', async () => {
  actions.suggestMatchesAction.mockResolvedValue({ ok: true, revision: 7, suggested: 0, checked: 1, needsTerm: 2, failed: SUGGEST_FAILED })
  step()
  await opens()
  fireEvent.click(getEvidence())
  expect(await screen.findByText(SUGGEST_FAILED)).toBeVisible()
  await waitFor(() => expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledTimes(1))
})

test('a suggest refusal shows its message and makes no load call', async () => {
  const refusal = 'No search terms yet. Add some under Check matches, then Get evidence.'
  actions.suggestMatchesAction.mockResolvedValue({ ok: false, error: refusal })
  step()
  await opens()
  fireEvent.click(getEvidence())
  expect(await screen.findByText(refusal)).toBeVisible()
  expect(actions.loadOpportunityEvidenceAction).not.toHaveBeenCalled()
  expect(getEvidence()).toBeEnabled()
})

// C1 (final review): the refusals that send the user to Check matches must be acted on before any evidence exists.
test.each([
  ['no terms (spec 6.3)', 'No search terms yet. Add some under Check matches, then Get evidence.'],
  ['too many terms (spec 6.2 step 5)', 'This pitch has too many different questions to suggest terms for. Add them under Check matches.'],
])('a suggest refusal for %s: Check matches opens the table, Save checks saves, then Get evidence loads', async (_case, refusal) => {
  actions.openPitchAction.mockResolvedValue(opened({ setup: null }))
  actions.suggestMatchesAction.mockResolvedValueOnce({ ok: false, error: refusal })
  actions.saveMatchesAction.mockResolvedValue({ ok: true, revision: 1, dropped: 0, matches: [
    { promptId: 'p1', profoundTerm: 'protein powder', ahrefsKeyword: 'protein powder', status: 'checked', checkedBy: 'tina@avenuez.com' },
  ] })
  step()
  await opens()
  fireEvent.click(getEvidence())
  expect(await screen.findByText(refusal)).toBeVisible()
  expect(actions.loadOpportunityEvidenceAction).not.toHaveBeenCalled()

  // No evidence yet, so the count comes from the prompts once they are read.
  fireEvent.click(screen.getByRole('button', { name: /^Check matches/ }))
  const term = await screen.findByRole('textbox', { name: `Search term ${Q1}` })
  expect(actions.readPromptsAction).toHaveBeenCalledWith({ projectId: PITCH, market: 'US', scope: expect.objectContaining({ channelIds: ['ch-1'] }) })
  expect(screen.getByRole('button', { name: 'Check matches (3)' })).toBeVisible()
  // With no evidence there is no demand yet: every row says it isn't loaded, never Not available or 0 (clarity round 4).
  expect(screen.getAllByText('Not loaded yet')).toHaveLength(3)
  expect(screen.queryByText('Not available')).toBeNull()
  fireEvent.change(term, { target: { value: 'protein powder' } })
  fireEvent.click(screen.getByRole('checkbox', { name: `Looks right ${Q1}` }))
  fireEvent.click(screen.getByRole('button', { name: 'Save checks' }))
  // Two saves now: the first Get evidence saved the shown scope of this no-setup pitch (preselect spec 3.2), then Save checks.
  await waitFor(() => expect(actions.saveMatchesAction).toHaveBeenCalledTimes(2))
  expect(actions.saveMatchesAction).toHaveBeenLastCalledWith({
    projectId: PITCH, market: 'US', expectedRevision: null, scope: expect.objectContaining({ channelIds: ['ch-1'] }), confirmedPromptIds: ['p1'],
    matches: [{ promptId: 'p1', profoundTerm: 'protein powder', ahrefsKeyword: 'protein powder' }],
  })

  await waitFor(() => expect(getEvidence()).toBeEnabled())
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledWith({ projectId: PITCH, revision: 7, draftId: ID, draftRevision: 3 }))
  expect(await screen.findByRole('heading', { name: 'What came back' })).toBeVisible()
})

test('Check matches waits for a running Get evidence, and Get evidence waits for an open table read', async () => {
  const suggest = deferred<unknown>()
  actions.suggestMatchesAction.mockReturnValue(suggest.promise)
  step()
  await opens()
  fireEvent.click(getEvidence())
  expect(screen.getByRole('button', { name: /^Check matches/ })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: /^Check matches/ }))
  expect(actions.readPromptsAction).not.toHaveBeenCalled()
  await act(async () => { suggest.resolve({ ok: false, error: 'No search terms yet. Add some under Check matches, then Get evidence.' }) })

  const read = deferred<unknown>()
  actions.readPromptsAction.mockReturnValue(read.promise)
  fireEvent.click(screen.getByRole('button', { name: /^Check matches/ }))
  await waitFor(() => expect(actions.readPromptsAction).toHaveBeenCalledTimes(1))
  expect(getEvidence()).toBeDisabled()
  fireEvent.click(getEvidence())
  expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1)
  await act(async () => { read.resolve({ ok: true, rows: [{ promptId: 'p1', text: Q1, topic: null, visibility: 0.2 }] }) })
  expect(getEvidence()).toBeEnabled()
})

test('a load that answers conflict says so, and the evidence on screen stays', async () => {
  actions.loadOpportunityEvidenceAction.mockResolvedValue({ ok: false, error: 'conflict' })
  step(loadedDraft())
  await opens()
  fireEvent.click(getEvidence())
  expect(await screen.findByText(DRAFT_CONFLICT)).toBeVisible()
  expect(screen.getByText('14.39%')).toBeVisible()
  expect(continueButton()).toBeVisible()
})

// ---- What came back ----

test('the suggested label shows when any match is suggested, and not when all are checked (H3)', async () => {
  step(loadedDraft(evidence({ statuses: ['suggested', 'checked'] })))
  await opens()
  expect(screen.getByText(SUGGESTED_LABEL)).toBeVisible()
  cleanup()
  step(loadedDraft(evidence({ statuses: ['checked', 'checked'] })))
  await opens()
  expect(screen.queryByText(SUGGESTED_LABEL)).toBeNull()
})

test('Step 2 and Results count the same questions, a missing one apart from a measured zero (audit finding 3)', async () => {
  // p1 has demand, p2 has a measured zero, p3 has no match: 1 of 3 with demand, 1 missing, 1 at zero volume.
  step(loadedDraft())
  await opens()
  expect(screen.getByText('1 question is missing demand and 1 has zero volume. Neither adds to the demand total.')).toBeVisible()
  cleanup()
  const results = loadedDraft()
  render(<StepResults draft={{ ...results, step: 'results', inputs: { ...results.inputs, lifts: { Low: '10', Base: '20', High: '30' }, lifetimeRevenue: '250', costPerClick: '1.5' } }}
    model={{ config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, fallback: false }} />)
  expect(within(screen.getByRole('region', { name: 'Key figures' })).getByText('1 of 3 questions, 1 missing, 1 at zero volume')).toBeVisible()
  expect(screen.queryByText(/unknown/)).toBeNull()
})

test('questions without demand are said to be missing or at zero volume, never unknown', async () => {
  step(loadedDraft())
  await opens()
  expect(screen.getByText('1 question is missing demand and 1 has zero volume. Neither adds to the demand total.')).toBeVisible()
  expect(screen.queryByText(/unknown/)).toBeNull()
  expect(screen.getByText('Current AI visibility')).toBeVisible()
  expect(screen.getByText('Monthly AI demand')).toBeVisible()
  expect(screen.getByText('Demand coverage')).toBeVisible()
  expect(screen.queryByText('Visibility today')).toBeNull()
  expect(screen.queryByText('Questions with demand')).toBeNull()
})

test('evidence over a day old says so', async () => {
  step(loadedDraft(evidence({ loadedAt: new Date(Date.now() - 25 * 3_600_000).toISOString() })))
  await opens()
  expect(screen.getByText(DAY_OLD)).toBeVisible()
  cleanup()
  step(loadedDraft(evidence({ loadedAt: new Date(Date.now() - 23 * 3_600_000).toISOString() })))
  await opens()
  expect(screen.queryByText(DAY_OLD)).toBeNull()
})

test('old sources say so beside what came back (brief: flag stale data); recent ones say nothing', async () => {
  const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10)
  const now = new Date()
  const monthsAgo = (n: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 1)).toISOString().slice(0, 7)
  const base = evidence()
  step(loadedDraft(evidenceSchema.parse({ ...base, peec: { ...base.peec, startDate: day(70), endDate: day(40) }, profound: { ...base.profound, month: monthsAgo(3) } })))
  await opens()
  expect(screen.getByText(/^Peec visibility is from .+, more than 30 days ago\.$/)).toBeVisible()
  expect(screen.getByText(/^Profound demand is for .+, and .+ is the newest full month\.$/)).toBeVisible()
  cleanup()
  step(loadedDraft(evidenceSchema.parse({ ...base, peec: { ...base.peec, startDate: day(30), endDate: day(1) }, profound: { ...base.profound, month: monthsAgo(1) } })))
  await opens()
  expect(screen.queryByText(/more than 30 days ago/)).toBeNull()
  expect(screen.queryByText(/newest full month/)).toBeNull()
})

// ---- the setup revision check (spec 5.3) ----

test('matches changed since the evidence was loaded block Continue with the spec line', async () => {
  actions.openPitchAction.mockResolvedValue(opened({ setup: setup(6) }))
  step(loadedDraft(evidence({ setupRevision: 5 })))
  expect(await screen.findByText(TERMS_CHANGED)).toBeVisible()
  expect(continueButton()).toBeDisabled()
  expect(actions.updateDraftAction).not.toHaveBeenCalled()
})

test('Continue makes no Peec call: the server compares the revisions and its refusal shows the spec line (R22)', async () => {
  // Someone changed the matches after the page opened: the draft write is refused on the server.
  actions.updateDraftAction.mockResolvedValue({ ok: false, error: TERMS_CHANGED })
  step(loadedDraft(evidence({ setupRevision: 5 })))
  await opens()
  expect(screen.queryByText(TERMS_CHANGED)).toBeNull()
  fireEvent.click(continueButton())
  expect(await screen.findByText(TERMS_CHANGED)).toBeVisible()
  expect(actions.updateDraftAction).toHaveBeenCalledWith({ draftId: ID, revision: 3, step: 'assumptions' })
  // The one openPitchAction call is the step's own read on mount.
  expect(actions.openPitchAction).toHaveBeenCalledTimes(1)
  expect(push).not.toHaveBeenCalled()
  expect(continueButton()).toBeEnabled()
})

test('Continue with current evidence moves the draft to Assumptions on its own revision', async () => {
  step(loadedDraft())
  await opens()
  fireEvent.click(continueButton())
  await waitFor(() => expect(actions.updateDraftAction).toHaveBeenCalledWith({ draftId: ID, revision: 3, step: 'assumptions' }))
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=assumptions`))
  expect(actions.openPitchAction).toHaveBeenCalledTimes(1)
  // Busy until the next page loads: a second click writes nothing more.
  fireEvent.click(continueButton())
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(1)
})

// ---- Change what's included ----

test("Change what's included is closed by default and says it applies to every draft on the pitch", async () => {
  step()
  await opens()
  expect(scopeSection()).not.toHaveAttribute('open')
  expect(within(scopeSection()).getByText('This applies to every draft on this pitch.')).toBeInTheDocument()
  expect(await within(scopeSection()).findByLabelText('Peec start date')).toHaveValue(SCOPE.startDate)
  expect(screen.queryByText(PICK_ENGINES)).toBeNull()
})

// Click-through 2026-12-10: the default comes from the server, which reads the days Peec has data for the pitch.
test("a pitch with no saved scope shows the server's default dates", async () => {
  const WINDOW = { startDate: '2026-09-17', endDate: '2026-09-29', channelIds: ['ch-1'], profoundMonth: '2026-11' }
  actions.openPitchAction.mockResolvedValue(opened({ setup: null, defaultScope: WINDOW }))
  step()
  expect(await within(scopeSection()).findByLabelText('Peec start date')).toHaveValue('2026-09-17')
  expect(within(scopeSection()).getByLabelText('Peec end date')).toHaveValue('2026-09-29')
})

test('a pitch with more than 20 engines and no saved scope opens the section with the spec line', async () => {
  const many = Array.from({ length: 21 }, (_, i) => ({ id: `ch-${i}`, description: `Engine ${i}` }))
  actions.openPitchAction.mockResolvedValue(opened({ setup: null, channels: many }))
  step()
  expect(await screen.findByText(PICK_ENGINES)).toBeVisible()
  expect(scopeSection()).toHaveAttribute('open')
  // Ticking the first engine clears the line and leaves the section open.
  fireEvent.click(screen.getByRole('checkbox', { name: 'Engine 0' }))
  expect(screen.queryByText(PICK_ENGINES)).toBeNull()
  expect(scopeSection()).toHaveAttribute('open')
})

test('a Peec failure when the step opens is shown outside the closed section', async () => {
  actions.openPitchAction.mockResolvedValue({ ok: false, error: 'Peec is unavailable.' })
  step()
  expect(await screen.findByText('Peec is unavailable.')).toBeVisible()
  expect(scopeSection()).not.toHaveAttribute('open')
})

test('a suggest that answers "pick engines" opens the section with that line and makes no load call', async () => {
  actions.suggestMatchesAction.mockResolvedValue({ ok: false, error: PICK_ENGINES })
  step()
  await opens()
  fireEvent.click(getEvidence())
  expect(await screen.findByText(PICK_ENGINES)).toBeVisible()
  expect(scopeSection()).toHaveAttribute('open')
  expect(actions.loadOpportunityEvidenceAction).not.toHaveBeenCalled()
})

test('a changed scope is saved to the pitch before suggest, with the pitch matches as they are', async () => {
  step()
  await opens()
  fireEvent.change(await screen.findByLabelText('Peec start date'), { target: { value: '2026-11-15' } })
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).toHaveBeenCalledWith({
    projectId: PITCH, market: 'US', expectedRevision: 5, scope: { ...SCOPE, startDate: '2026-11-15' }, confirmedPromptIds: [],
    matches: MATCHES.map(({ promptId, profoundTerm, ahrefsKeyword }) => ({ promptId, profoundTerm, ahrefsKeyword })),
  })
  expect(actions.saveMatchesAction.mock.invocationCallOrder[0]).toBeLessThan(actions.suggestMatchesAction.mock.invocationCallOrder[0])
  expect(actions.updateDraftAction).not.toHaveBeenCalled()
})

test('an unchanged scope is not saved', async () => {
  step()
  await opens()
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).not.toHaveBeenCalled()
})

test('a pitch that lost an engine: an untouched scope is still not saved (R23)', async () => {
  // The saved scope names an engine the pitch no longer has. The screen leaves it out, and that alone is not a change.
  actions.openPitchAction.mockResolvedValue(opened({ setup: setup(5, MATCHES, { ...SCOPE, channelIds: ['ch-1', 'ch-gone'] }) }))
  step()
  await opens()
  await screen.findByLabelText('Peec start date')
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).not.toHaveBeenCalled()
})

test('matches dropped by a scope save are shown in the shipped words (R23)', async () => {
  actions.saveMatchesAction.mockResolvedValue({ ok: true, revision: 6, dropped: 2, matches: [] })
  step()
  await opens()
  fireEvent.change(await screen.findByLabelText('Peec start date'), { target: { value: '2026-11-15' } })
  fireEvent.click(getEvidence())
  expect(await screen.findByText('2 saved matches belong to prompts no longer in this pitch.')).toBeVisible()
})

test('matches dropped by the load are shown in the shipped words (R23)', async () => {
  actions.loadOpportunityEvidenceAction.mockResolvedValue({ ...loadAnswer(), droppedMatches: 1 })
  step()
  await opens()
  fireEvent.click(getEvidence())
  expect(await screen.findByText('1 saved match belongs to prompts no longer in this pitch.')).toBeVisible()
})

// ---- The picker tags the engines with answers (preselect spec 3.3) ----

const THREE = [{ id: 'a', description: 'Alpha' }, { id: 'b', description: 'Beta' }, { id: 'c', description: 'Gamma' }]
const engineOrder = () => within(scopeSection()).getAllByRole('checkbox').map((box) => (box.closest('label') as HTMLElement).textContent)

test('the picker lists engines with answers first, tagged Has answers, and the rest after', async () => {
  const answer = opened({ setup: null, channels: THREE, defaultScope: { ...SCOPE, channelIds: ['c'] } })
  actions.openPitchAction.mockResolvedValue({ ...answer, pitch: { ...answer.pitch, enginesWithData: ['c'] } })
  step()
  await screen.findByRole('checkbox', { name: /Gamma/ })
  expect(engineOrder()).toEqual(['Gamma Has answers', 'Alpha', 'Beta'])
  expect(screen.getAllByText('Has answers')).toHaveLength(1)
})

test('ticking an engine sends ids in the pitch order, whatever the display order', async () => {
  const answer = opened({ setup: setup(5, MATCHES, { ...SCOPE, channelIds: ['c'] }), channels: THREE })
  actions.openPitchAction.mockResolvedValue({ ...answer, pitch: { ...answer.pitch, enginesWithData: ['c'] } })
  step()
  fireEvent.click(await screen.findByRole('checkbox', { name: /Alpha/ }))
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.saveMatchesAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction.mock.calls[0][0].scope.channelIds).toEqual(['a', 'c'])
})

test('with no list the picker is as today: pitch order, no tags', async () => {
  const answer = opened({ channels: THREE })
  actions.openPitchAction.mockResolvedValue({ ...answer, pitch: { ...answer.pitch, enginesWithData: null } })
  step()
  await screen.findByRole('checkbox', { name: /Gamma/ })
  expect(engineOrder()).toEqual(['Alpha', 'Beta', 'Gamma'])
  expect(screen.queryByText('Has answers')).toBeNull()
})

test('an engine in the list that the pitch does not have is ignored', async () => {
  const answer = opened({ channels: THREE })
  actions.openPitchAction.mockResolvedValue({ ...answer, pitch: { ...answer.pitch, enginesWithData: ['gone', 'b'] } })
  step()
  await screen.findByRole('checkbox', { name: /Beta/ })
  expect(engineOrder()).toEqual(['Beta Has answers', 'Alpha', 'Gamma'])
})

// ---- Check matches ----

// Opens Check matches on a draft with evidence, ticks Looks right on the first question and clicks Save checks.
async function saveOneCheck() {
  step(loadedDraft())
  await opens()
  fireEvent.click(screen.getByRole('button', { name: 'Check matches (3)' }))
  fireEvent.click(await screen.findByRole('checkbox', { name: `Looks right ${Q1}` }))
  fireEvent.click(screen.getByRole('button', { name: 'Save checks' }))
  await waitFor(() => expect(actions.saveMatchesAction).toHaveBeenCalledTimes(1))
}

test('Check matches re-reads the matches and the questions, and Save checks sends confirmedPromptIds', async () => {
  await saveOneCheck()
  expect(actions.readPromptsAction).toHaveBeenCalledWith({ projectId: PITCH, market: 'US', scope: SCOPE })
  expect(actions.saveMatchesAction).toHaveBeenCalledWith({
    projectId: PITCH, market: 'US', expectedRevision: 5, scope: SCOPE, confirmedPromptIds: ['p1'],
    matches: MATCHES.map(({ promptId, profoundTerm, ahrefsKeyword }) => ({ promptId, profoundTerm, ahrefsKeyword })),
  })
  // The save starts Get evidence by itself. Let it finish here, so none of it runs into the next test.
  expect(await screen.findByText(CHECKS_SAVED_DONE)).toBeVisible()
})

test('Save checks on a draft with evidence gets the evidence again by itself, once, and Continue then works', async () => {
  await saveOneCheck()
  // The save moved the setup to revision 6. Get evidence runs at once, on the saved revision, with no click.
  await waitFor(() => expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledTimes(1))
  expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1)
  expect(actions.suggestMatchesAction.mock.invocationCallOrder[0]).toBeGreaterThan(actions.saveMatchesAction.mock.invocationCallOrder[0])
  expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledWith(expect.objectContaining({ projectId: PITCH, revision: 7, draftId: ID }))
  // The load answered evidence on revision 7, the setup's revision: nothing is out of date.
  expect(await screen.findByText(CHECKS_SAVED_DONE)).toBeVisible()
  await waitFor(() => expect(continueButton()).toBeEnabled())
  expect(screen.queryByText(TERMS_CHANGED)).toBeNull()
  expect(screen.queryByText(CHECKS_SAVED_UPDATING)).toBeNull()
  // No second save, suggest or load follows.
  await act(async () => { await new Promise((done) => setTimeout(done, 20)) })
  expect(actions.saveMatchesAction).toHaveBeenCalledTimes(1)
  expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1)
  expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledTimes(1)
})

test('the Get evidence that Save checks starts reads the state the save left, not the state before it', async () => {
  // A pitch with no setup row yet: the table opens at revision null and Save checks inserts revision 6. Read from before
  // the save, Get evidence would see no setup and insert the scope again (expectedRevision null), a second save.
  actions.openPitchAction.mockResolvedValue(opened({ setup: null }))
  await saveOneCheck()
  expect(actions.saveMatchesAction).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: null }))
  await waitFor(() => expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).toHaveBeenCalledTimes(1)
  expect(await screen.findByText(CHECKS_SAVED_DONE)).toBeVisible()
})

test('nothing can be clicked between Save checks and the Get evidence it starts', async () => {
  const load = deferred<ReturnType<typeof loadAnswer>>()
  actions.loadOpportunityEvidenceAction.mockReturnValue(load.promise)
  await saveOneCheck()
  // From the save's answer to the load's, Get evidence and Check matches stay off.
  await screen.findAllByText(CHECKS_SAVED_UPDATING)
  expect(getEvidence()).toBeDisabled()
  expect(screen.getByRole('button', { name: /^Check matches/ })).toBeDisabled()
  await act(async () => { load.resolve(loadAnswer()) })
  await waitFor(() => expect(getEvidence()).toBeEnabled())
})

test('the saved line goes when Check matches is opened again', async () => {
  await saveOneCheck()
  expect(await screen.findByText(CHECKS_SAVED_DONE)).toBeVisible()
  await waitFor(() => expect(getEvidence()).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: /^Check matches/ }))
  await screen.findByRole('checkbox', { name: `Looks right ${Q1}` })
  expect(screen.queryByText(CHECKS_SAVED_DONE)).toBeNull()
})

test('while the evidence is got again after Save checks, the step says why and Continue stays off', async () => {
  const load = deferred<ReturnType<typeof loadAnswer>>()
  actions.loadOpportunityEvidenceAction.mockReturnValue(load.promise)
  await saveOneCheck()
  expect((await screen.findAllByText(CHECKS_SAVED_UPDATING))[0]).toBeVisible()
  expect(continueButton()).toBeDisabled()
  await act(async () => { load.resolve(loadAnswer()) })
  expect(await screen.findByText(CHECKS_SAVED_DONE)).toBeVisible()
  expect(screen.queryByText(CHECKS_SAVED_UPDATING)).toBeNull()
})

test('a Save checks the server refuses gets no evidence', async () => {
  actions.saveMatchesAction.mockResolvedValue({ ok: false, error: CONFLICT })
  await saveOneCheck()
  expect(await screen.findByText(CONFLICT)).toBeVisible()
  await act(async () => { await new Promise((done) => setTimeout(done, 20)) })
  expect(actions.suggestMatchesAction).not.toHaveBeenCalled()
  expect(actions.loadOpportunityEvidenceAction).not.toHaveBeenCalled()
  expect(screen.queryByText(CHECKS_SAVED_UPDATING)).toBeNull()
})

test('when getting the evidence again after Save checks fails, the error shows, the old numbers are out of date and Continue stays off', async () => {
  actions.loadOpportunityEvidenceAction.mockResolvedValue({ ok: false, error: 'Peec did not answer. Try again.' })
  await saveOneCheck()
  expect(await screen.findByText('Peec did not answer. Try again.')).toBeVisible()
  expect(screen.getByText(TERMS_CHANGED)).toBeVisible()
  expect(continueButton()).toBeDisabled()
  expect(screen.queryByText(CHECKS_SAVED_UPDATING)).toBeNull()
  expect(screen.queryByText(CHECKS_SAVED_DONE)).toBeNull()
})

test('the saved line goes when Get evidence is clicked by hand', async () => {
  await saveOneCheck()
  expect(await screen.findByText(CHECKS_SAVED_DONE)).toBeVisible()
  await waitFor(() => expect(getEvidence()).toBeEnabled())
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(2))
  expect(screen.queryByText(CHECKS_SAVED_DONE)).toBeNull()
})

// ---- Check matches with no engines, and the shown scope saved before suggest (preselect spec 3.2, 3.4) ----

const NO_SETUP_SCOPE = { ...SCOPE, channelIds: ['ch-1'] }
const noSetup = (defaultScope: SetupScope = NO_SETUP_SCOPE) => opened({ setup: null, defaultScope })
const CONFLICT = 'Someone else changed these matches. Reload them before saving.'

test('Check matches with no engine shows the pick-engines line, opens the scope section, and reads no prompts', async () => {
  actions.openPitchAction.mockResolvedValue(noSetup({ ...SCOPE, channelIds: [] }))
  step()
  await opens()
  fireEvent.click(screen.getByRole('button', { name: 'Check matches' }))
  expect(await screen.findByText(PICK_ENGINES)).toBeVisible()
  expect(scopeSection()).toHaveAttribute('open')
  expect(actions.readPromptsAction).not.toHaveBeenCalled()
  // The step is unlocked again: Get evidence can be clicked.
  await waitFor(() => expect(getEvidence()).toBeEnabled())
})

test('Get evidence on a pitch with no setup and no engine ticked asks for engines and calls neither save nor suggest', async () => {
  actions.openPitchAction.mockResolvedValue(noSetup({ ...SCOPE, channelIds: [] }))
  step()
  await opens()
  await screen.findByLabelText('Peec start date')
  fireEvent.click(getEvidence())
  expect(await screen.findByText(PICK_ENGINES)).toBeVisible()
  expect(actions.saveMatchesAction).not.toHaveBeenCalled()
  expect(actions.suggestMatchesAction).not.toHaveBeenCalled()
  expect(actions.loadOpportunityEvidenceAction).not.toHaveBeenCalled()
})

// Staging 2026-12-14: 21 ticked engines got the generic scope message from the server. Too many asks for engines, as none does.
test('Get evidence with more than 20 engines ticked asks for engines, tells the page, and calls nothing', async () => {
  const many = Array.from({ length: 21 }, (_, i) => ({ id: `ch-${i}`, description: `Engine ${i}` }))
  const twenty = { ...SCOPE, channelIds: many.slice(0, 20).map((c) => c.id) }
  actions.openPitchAction.mockResolvedValue(opened({ setup: setup(5, MATCHES, twenty), channels: many }))
  const onPickEngines = vi.fn()
  render(<StepEvidence draft={draft()} rates={MODEL_RATES} suggestOn onPickEngines={onPickEngines} />)
  await opens()
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Engine 20' }))
  fireEvent.click(getEvidence())
  expect(await screen.findByText(PICK_ENGINES)).toBeVisible()
  expect(scopeSection()).toHaveAttribute('open')
  expect(onPickEngines).toHaveBeenLastCalledWith(true)
  expect(actions.openPitchAction).toHaveBeenCalledTimes(1)
  expect(actions.saveMatchesAction).not.toHaveBeenCalled()
  expect(actions.suggestMatchesAction).not.toHaveBeenCalled()
  expect(actions.loadOpportunityEvidenceAction).not.toHaveBeenCalled()
  // Unticking one clears the line, and the page hears it.
  fireEvent.click(screen.getByRole('checkbox', { name: 'Engine 0' }))
  expect(screen.queryByText(PICK_ENGINES)).toBeNull()
  expect(onPickEngines).toHaveBeenLastCalledWith(false)
})

test('Get evidence on a pitch with no setup saves the shown scope first, with expectedRevision null and no matches', async () => {
  actions.openPitchAction.mockResolvedValue(noSetup())
  step()
  await opens()
  await screen.findByLabelText('Peec start date')
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).toHaveBeenCalledTimes(1)
  expect(actions.saveMatchesAction).toHaveBeenCalledWith({
    projectId: PITCH, market: 'US', expectedRevision: null, scope: NO_SETUP_SCOPE, matches: [], confirmedPromptIds: [],
  })
  expect(actions.saveMatchesAction.mock.invocationCallOrder[0]).toBeLessThan(actions.suggestMatchesAction.mock.invocationCallOrder[0])
  // The step's own open only: the save path does not re-open the pitch.
  expect(actions.openPitchAction).toHaveBeenCalledTimes(1)
})

test('a second Get evidence after that save makes no save', async () => {
  actions.openPitchAction.mockResolvedValue(noSetup())
  actions.suggestMatchesAction.mockResolvedValue({ ok: true, revision: 6, suggested: 1, checked: 1, needsTerm: 1, failed: null })
  step()
  await opens()
  await screen.findByLabelText('Peec start date')
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(getEvidence()).toBeEnabled())
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(2))
  expect(actions.saveMatchesAction).toHaveBeenCalledTimes(1)
})

test('when another tab saved first, the conflict message shows and suggest is not called', async () => {
  actions.openPitchAction.mockResolvedValue(noSetup())
  actions.saveMatchesAction.mockResolvedValue({ ok: false, error: CONFLICT })
  step()
  await opens()
  await screen.findByLabelText('Peec start date')
  fireEvent.click(getEvidence())
  expect(await screen.findByText(CONFLICT)).toBeVisible()
  expect(actions.suggestMatchesAction).not.toHaveBeenCalled()
  expect(actions.loadOpportunityEvidenceAction).not.toHaveBeenCalled()
})

// ---- the page follows the saved scope (Paul's review of #754, issue #756) ----

const THEIRS = { ...SCOPE, profoundMonth: '2026-10' }
const month = () => within(scopeSection()).getByLabelText('Profound month')
const start = () => within(scopeSection()).getByLabelText('Peec start date')
const asInput = MATCHES.map(({ promptId, profoundTerm, ahrefsKeyword }) => ({ promptId, profoundTerm, ahrefsKeyword }))

test('a lost first save follows the saved scope: the picker shows it, and a retry runs on it with no second save', async () => {
  actions.openPitchAction.mockResolvedValueOnce(noSetup()).mockResolvedValue(opened({ setup: setup(8, MATCHES, THEIRS) }))
  actions.saveMatchesAction.mockResolvedValue({ ok: false, error: CONFLICT })
  step()
  await opens()
  await screen.findByLabelText('Peec start date')
  fireEvent.click(getEvidence())
  expect(await screen.findByText(CONFLICT)).toBeVisible()
  await waitFor(() => expect(month()).toHaveValue('2026-10'))
  expect(actions.suggestMatchesAction).not.toHaveBeenCalled()
  await waitFor(() => expect(getEvidence()).toBeEnabled())
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.loadOpportunityEvidenceAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).toHaveBeenCalledTimes(1)
  expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1)
})

test('a lost first save keeps a picker edit not saved yet, and the retry saves it at the saved revision', async () => {
  actions.openPitchAction.mockResolvedValueOnce(noSetup()).mockResolvedValue(opened({ setup: setup(8, MATCHES, THEIRS) }))
  actions.saveMatchesAction.mockResolvedValueOnce({ ok: false, error: CONFLICT })
  step()
  await opens()
  fireEvent.change(await screen.findByLabelText('Peec start date'), { target: { value: '2026-11-15' } })
  fireEvent.click(getEvidence())
  expect(await screen.findByText(CONFLICT)).toBeVisible()
  await waitFor(() => expect(getEvidence()).toBeEnabled())
  expect(start()).toHaveValue('2026-11-15')
  expect(month()).toHaveValue('2026-11')
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).toHaveBeenLastCalledWith({
    projectId: PITCH, market: 'US', expectedRevision: 8, scope: { ...NO_SETUP_SCOPE, startDate: '2026-11-15' }, matches: asInput, confirmedPromptIds: [],
  })
})

test.each([
  ['answers an error', () => actions.openPitchAction.mockResolvedValue({ ok: false, error: 'Peec is not answering.' })],
  ['throws', () => actions.openPitchAction.mockRejectedValue(new Error('network'))],
])('a first save that fails for another reason keeps its own message when the re-read %s, and the next press saves again', async (_what, reread) => {
  actions.openPitchAction.mockResolvedValueOnce(noSetup())
  reread()
  actions.saveMatchesAction.mockResolvedValueOnce({ ok: false, error: 'Could not save. Try again.' })
  step()
  await opens()
  await screen.findByLabelText('Peec start date')
  fireEvent.click(getEvidence())
  expect(await screen.findByText('Could not save. Try again.')).toBeVisible()
  expect(screen.queryByText('Peec is not answering.')).toBeNull()
  await waitFor(() => expect(getEvidence()).toBeEnabled())
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).toHaveBeenLastCalledWith({ projectId: PITCH, market: 'US', expectedRevision: null, scope: NO_SETUP_SCOPE, matches: [], confirmedPromptIds: [] })
})

test('Check matches follows a scope someone else saved: the picker shows it, and Get evidence runs on it with no save', async () => {
  actions.openPitchAction.mockResolvedValueOnce(opened()).mockResolvedValue(opened({ setup: setup(8, MATCHES, THEIRS) }))
  step()
  await opens()
  await screen.findByLabelText('Peec start date')
  fireEvent.click(screen.getByRole('button', { name: 'Check matches' }))
  await waitFor(() => expect(actions.readPromptsAction).toHaveBeenCalledWith({ projectId: PITCH, market: 'US', scope: THEIRS }))
  await waitFor(() => expect(month()).toHaveValue('2026-10'))
  await waitFor(() => expect(getEvidence()).toBeEnabled())
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).not.toHaveBeenCalled()
})

test('Check matches keeps a picker edit not saved yet, and Get evidence saves it at the saved revision', async () => {
  actions.openPitchAction.mockResolvedValueOnce(opened()).mockResolvedValue(opened({ setup: setup(8, MATCHES, THEIRS) }))
  step()
  await opens()
  fireEvent.change(await screen.findByLabelText('Peec start date'), { target: { value: '2026-11-15' } })
  fireEvent.click(screen.getByRole('button', { name: 'Check matches' }))
  await waitFor(() => expect(actions.readPromptsAction).toHaveBeenCalled())
  await waitFor(() => expect(getEvidence()).toBeEnabled())
  expect(start()).toHaveValue('2026-11-15')
  expect(month()).toHaveValue('2026-11')
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).toHaveBeenCalledWith({
    projectId: PITCH, market: 'US', expectedRevision: 8, scope: { ...SCOPE, startDate: '2026-11-15' }, matches: asInput, confirmedPromptIds: [],
  })
})

test('with nothing saved, Check matches leaves the picker as it is, and Save checks then follows the scope it saved', async () => {
  const moved = { ...NO_SETUP_SCOPE, startDate: '2026-11-09', endDate: '2026-12-08' }
  actions.openPitchAction.mockResolvedValueOnce(noSetup()).mockResolvedValue(noSetup(moved))
  step()
  await opens()
  await screen.findByLabelText('Peec start date')
  fireEvent.click(screen.getByRole('button', { name: 'Check matches' }))
  const box = await screen.findByRole('checkbox', { name: `Looks right ${Q1}` })
  expect(start()).toHaveValue(NO_SETUP_SCOPE.startDate)
  fireEvent.click(box)
  fireEvent.click(screen.getByRole('button', { name: 'Save checks' }))
  await waitFor(() => expect(actions.saveMatchesAction).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: null, scope: moved })))
  await waitFor(() => expect(start()).toHaveValue('2026-11-09'))
  await waitFor(() => expect(getEvidence()).toBeEnabled())
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).toHaveBeenCalledTimes(1)
})

test('a saved pitch with an unchanged scope makes no save, as today', async () => {
  step()
  await opens()
  await screen.findByLabelText('Peec start date')
  fireEvent.click(getEvidence())
  await waitFor(() => expect(actions.suggestMatchesAction).toHaveBeenCalledTimes(1))
  expect(actions.saveMatchesAction).not.toHaveBeenCalled()
})

test('Check matches does not replace the picker\'s engines with answers', async () => {
  const first = noSetup({ ...SCOPE, channelIds: ['c'] })
  const withList = (list: string[] | null) => ({ ...first, pitch: { ...first.pitch, channels: THREE, enginesWithData: list } })
  actions.openPitchAction.mockResolvedValueOnce(withList(['c'])).mockResolvedValue(withList(null))
  step()
  await screen.findByRole('checkbox', { name: /Gamma/ })
  fireEvent.click(screen.getByRole('button', { name: 'Check matches' }))
  await waitFor(() => expect(actions.readPromptsAction).toHaveBeenCalled())
  expect(engineOrder()).toEqual(['Gamma Has answers', 'Alpha', 'Beta'])
  expect(screen.getAllByText('Has answers')).toHaveLength(1)
})

// ---- two tabs on one draft (plan Review Focus 2) ----

test('two tabs: the second tab gets the conflict message and its typed text stays on screen', async () => {
  // Tab A moved the draft on (revision 3 is now stale), so tab B's write answers conflict.
  actions.updateDraftAction.mockResolvedValue({ ok: false, error: 'conflict' })
  step(loadedDraft())
  await opens()
  fireEvent.click(screen.getByRole('button', { name: 'Check matches (3)' }))
  const typed = await screen.findByRole('textbox', { name: `Search term ${Q3}` }) as HTMLInputElement
  fireEvent.change(typed, { target: { value: 'endurance supplements' } })
  fireEvent.click(continueButton())
  expect(await screen.findByText(DRAFT_CONFLICT)).toBeVisible()
  expect(actions.updateDraftAction).toHaveBeenCalledWith({ draftId: ID, revision: 3, step: 'assumptions' })
  expect((screen.getByRole('textbox', { name: `Search term ${Q3}` }) as HTMLInputElement).value).toBe('endurance supplements')
  expect(screen.getByText('14.39%')).toBeVisible()
  expect(push).not.toHaveBeenCalled()
  expect(continueButton()).toBeEnabled()
})

// ---- Round A ----

test('C4 and audit finding 3: one missing question reads in the singular, and a measured zero alone says zero volume', async () => {
  const one = evidence()
  // p2 now has demand, so only p3 (no match) is without it.
  one.rows[1] = { ...one.rows[1], profoundVolume: 1000 }
  step(loadedDraft(one))
  await opens()
  expect(screen.getByText('1 question is missing demand. It adds nothing to the demand total.')).toBeVisible()
  expect(screen.queryByText(/1 questions/)).toBeNull()
  cleanup()
  const zero = evidence()
  // p3 now has a term with a measured 0, so nothing is missing and two questions are at zero volume.
  zero.rows[2] = { ...zero.rows[2], profoundTerm: 'endurance nutrition', profoundVolume: 0, ahrefsKeyword: 'endurance nutrition', matchStatus: 'checked' }
  step(loadedDraft(zero))
  await opens()
  expect(screen.getByText('2 questions have zero volume. They add nothing to the demand total.')).toBeVisible()
})

test('audit finding 3: a mix of 2 with demand, 1 missing and 1 at zero volume', async () => {
  const mix = evidence()
  mix.rows.push(row('p4', { profoundTerm: 'creatine', profoundVolume: 500, ahrefsKeyword: 'creatine', matchStatus: 'checked' }))
  step(loadedDraft(mix))
  await opens()
  expect(screen.getByText('1 question is missing demand and 1 has zero volume. Neither adds to the demand total.')).toBeVisible()
  expect(screen.getByText('50%')).toBeVisible()
  expect(screen.queryByText(/unknown/)).toBeNull()
})

const card = (name: string) => within(screen.getByRole('region', { name }))

test('R27: with no evidence Check matches sits in the Get evidence card, once', async () => {
  step()
  await opens()
  expect(card('Get evidence').getByRole('button', { name: 'Check matches' })).toBeEnabled()
  expect(screen.getAllByRole('button', { name: /^Check matches/ })).toHaveLength(1)
})

test('R27: with evidence Check matches (N) sits beside Continue in What came back, and not in the Get evidence card', async () => {
  step(loadedDraft())
  await opens()
  const came = card('What came back')
  expect(came.getByRole('button', { name: 'Check matches (3)' })).toBeEnabled()
  expect(came.getByRole('button', { name: 'Continue' })).toBeVisible()
  expect(card('Get evidence').queryByRole('button', { name: /^Check matches/ })).toBeNull()
  expect(screen.getAllByRole('button', { name: /^Check matches/ })).toHaveLength(1)
  fireEvent.click(came.getByRole('button', { name: 'Check matches (3)' }))
  expect(await screen.findByRole('heading', { name: 'Matches' })).toBeVisible()
})

test('R27: once Get evidence loads, Check matches moves to What came back and is still shown once', async () => {
  step()
  await opens()
  fireEvent.click(getEvidence())
  expect(await screen.findByRole('heading', { name: 'What came back' })).toBeVisible()
  expect(card('What came back').getByRole('button', { name: 'Check matches (3)' })).toBeVisible()
  expect(card('Get evidence').queryByRole('button', { name: /^Check matches/ })).toBeNull()
  expect(screen.getAllByRole('button', { name: /^Check matches/ })).toHaveLength(1)
})

// ---- the sample (spec 11) ----

test('a sample draft shows Sample data and the sample figures, and makes no Peec, suggest or load call', async () => {
  step(draft({ source: { kind: 'sample' } }))
  expect(screen.getByText('Sample data')).toBeVisible()
  expect(screen.getByRole('heading', { name: 'What came back' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Get evidence' })).toBeNull()
  expect(screen.queryByText(SCOPE_SUMMARY)).toBeNull()
  expect(screen.queryByRole('button', { name: /Check matches/ })).toBeNull()
  expect(screen.queryByText(SUGGESTED_LABEL)).toBeNull()
  fireEvent.click(continueButton())
  await waitFor(() => expect(actions.updateDraftAction).toHaveBeenCalledWith({ draftId: ID, revision: 3, step: 'assumptions' }))
  expect(actions.openPitchAction).not.toHaveBeenCalled()
  expect(actions.suggestMatchesAction).not.toHaveBeenCalled()
  expect(actions.loadOpportunityEvidenceAction).not.toHaveBeenCalled()
  expect(actions.readPromptsAction).not.toHaveBeenCalled()
})

test('item 2: a sample draft shows one card, What came back, with Sample data as its label, never an empty card of its own', () => {
  step(draft({ source: { kind: 'sample' } }))
  const regions = screen.getAllByRole('region')
  expect(regions).toHaveLength(1)
  expect(regions[0]).toHaveAccessibleName('What came back')
  const label = screen.getByText('Sample data')
  expect(label.closest('section')).toBeNull()
  // As on Results (step-results.tsx): the label sits right above the figures it names.
  expect(label.compareDocumentPosition(regions[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

// ---- Round A minors ----

test('R27: in What came back, Check matches comes before Continue (mockup opportunity-hub-v1.html:116, spec 5.3)', async () => {
  step(loadedDraft())
  await opens()
  const names = within(screen.getByRole('region', { name: 'What came back' })).getAllByRole('button').map((b) => b.textContent)
  expect(names.indexOf('Check matches (3)')).toBeGreaterThanOrEqual(0)
  expect(names.indexOf('Check matches (3)')).toBeLessThan(names.indexOf('Continue'))
})

const DRAFT_DELETED = 'This draft was deleted. Start a new one from the hub.'

test('C1: Continue on a draft deleted under the page says so and stays', async () => {
  actions.updateDraftAction.mockResolvedValue({ ok: false, error: DRAFT_DELETED })
  step(loadedDraft())
  await opens()
  fireEvent.click(continueButton())
  expect(await screen.findByText(DRAFT_DELETED)).toBeVisible()
  expect(screen.queryByText(DRAFT_CONFLICT)).toBeNull()
  expect(push).not.toHaveBeenCalled()
})

test('C1: a load that finds the draft deleted says so, not the conflict line', async () => {
  actions.loadOpportunityEvidenceAction.mockResolvedValue({ ok: false, error: DRAFT_DELETED })
  step()
  await opens()
  fireEvent.click(getEvidence())
  expect(await screen.findByText(DRAFT_DELETED)).toBeVisible()
  expect(screen.queryByText(DRAFT_CONFLICT)).toBeNull()
  expect(push).not.toHaveBeenCalled()
})

// ---- Results' Check matches link opens the table (issue map finding 12, 2026-12-14) ----

const flagged = (d: Draft) => render(<StepEvidence draft={d} rates={MODEL_RATES} openMatchesOnOpen />)

test('opened from Results with the matches flag, the step reads the questions and shows the table with no click', async () => {
  flagged(loadedDraft())
  expect(await screen.findByRole('heading', { name: 'Matches' })).toBeVisible()
  expect(screen.getByRole('checkbox', { name: `Looks right ${Q1}` })).toBeVisible()
  expect(actions.readPromptsAction).toHaveBeenCalledTimes(1)
  expect(actions.readPromptsAction).toHaveBeenCalledWith({ projectId: PITCH, market: 'US', scope: SCOPE })
  // The first open's read, then Check matches' own fresh read of the matches, in that order.
  expect(actions.openPitchAction).toHaveBeenCalledTimes(2)
  // The step is unlocked again once the table is open.
  await waitFor(() => expect(continueButton()).toBeEnabled())
})

test('the matches flag opens the table once: later renders read nothing again', async () => {
  const d = loadedDraft()
  const { rerender } = flagged(d)
  await screen.findByRole('heading', { name: 'Matches' })
  rerender(<StepEvidence draft={d} rates={MODEL_RATES} openMatchesOnOpen />)
  rerender(<StepEvidence draft={{ ...d }} rates={MODEL_RATES} openMatchesOnOpen />)
  await act(async () => { await Promise.resolve() })
  expect(actions.readPromptsAction).toHaveBeenCalledTimes(1)
  expect(actions.openPitchAction).toHaveBeenCalledTimes(2)
})

test('without the matches flag the table stays closed until Check matches is clicked', async () => {
  step(loadedDraft())
  await opens()
  await act(async () => { await Promise.resolve() })
  expect(screen.queryByRole('heading', { name: 'Matches' })).toBeNull()
  expect(actions.readPromptsAction).not.toHaveBeenCalled()
  expect(actions.openPitchAction).toHaveBeenCalledTimes(1)
})

test('the matches flag does nothing on a sample draft', async () => {
  flagged(draft({ source: { kind: 'sample' } }))
  await act(async () => { await Promise.resolve() })
  expect(actions.openPitchAction).not.toHaveBeenCalled()
  expect(actions.readPromptsAction).not.toHaveBeenCalled()
  expect(screen.queryByRole('heading', { name: 'Matches' })).toBeNull()
})

test('the matches flag does nothing when the first read of the pitch fails: its error shows and no questions are read', async () => {
  actions.openPitchAction.mockResolvedValue({ ok: false, error: 'Peec is not answering right now.' })
  flagged(loadedDraft())
  expect(await screen.findByText('Peec is not answering right now.')).toBeVisible()
  await act(async () => { await Promise.resolve() })
  expect(actions.openPitchAction).toHaveBeenCalledTimes(1)
  expect(actions.readPromptsAction).not.toHaveBeenCalled()
})
