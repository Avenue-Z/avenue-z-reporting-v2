import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Draft, DraftInputs } from '@/lib/aeo-opportunity-model/drafts-store'
import { evidenceSchema, type Evidence } from '@/lib/aeo-opportunity-model/evidence'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID, type ModelConfig } from '@/lib/aeo-opportunity-model/sheet/config'
import { clearDraftWrites, recordDraftRevision } from './draft-save-queue'
import type { ToolModel } from './flow'
import { StepAssumptions } from './step-assumptions'
import { StepEvidence } from './step-evidence'
import { StepResults } from './step-results'

const { push, refresh, actions } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  actions: {
    updateDraftAction: vi.fn(), openPitchAction: vi.fn(), suggestMatchesAction: vi.fn(), loadOpportunityEvidenceAction: vi.fn(),
    readPromptsAction: vi.fn(), saveMatchesAction: vi.fn(),
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh, replace: vi.fn() }) }))
vi.mock('@/app/actions/aeo-opportunity-model', () => actions)
// Only the R26 tests render Results, which draws a chart.
vi.mock('@/components/charts/line-chart', () => ({ LineChart: () => <div /> }))

beforeEach(() => { vi.useFakeTimers() })
// Unmounting sends what is waiting (the leave flush), so let that settle before the next test counts calls.
afterEach(async () => {
  cleanup()
  await vi.advanceTimersByTimeAsync(0)
  vi.useRealTimers()
  vi.clearAllMocks()
  clearDraftWrites()
})

const PATH = '/tools/new-business/aeo-opportunity-model'
const ID = '99999999-8888-4777-8666-555555555555'
const PITCH = 'or_now'

// Spec 9 and spec 5.3, word for word. Written out so a change to the constants cannot pass by changing both.
const DRAFT_CONFLICT = 'Someone else changed this draft. Reload it.'
const TERMS_CHANGED = 'The matches or settings for this pitch changed after these numbers were loaded. Get evidence again to update them.'
// Spec 5.5, word for word.
const NO_COMPETITORS = 'No competitors tracked in this pitch'
// Task 4 fix round (Thomas, 2026-12-08, option B), word for word.
const COMPETITORS_UNAVAILABLE = "Competitor visibility isn't available for this pitch."
const NO_COMPETITORS_SEEN = 'No competitors showed up on these prompts in these dates.'
// Round A (Thomas, 2026-12-08), word for word.
const DRAFT_DELETED = 'This draft was deleted. Start a new one from the hub.'
// Round A, R29. UNVERIFIED wording (Thomas has not seen it yet), written out so a change to the constants cannot pass by changing both.
const HELD_LOADING = 'Loading your latest changes.'
const HELD_RELOAD = 'Reload the page to see your latest changes.'
// Inputs!E16:E19, read 2026-12-08, word for word (spec 5.4, contract.ts RATE_SOURCES).
const SOURCES = [
  "Gartner's AI Spending Forecast 2027 | Worldwide AI and Generative AI Spending Guide",
  "SimilarWeb's 2026 Generative AI Landscape",
  "Profound's AI Mention Effect | SimilarWeb's Downstream Impact of AI Visibility",
  "SimilarWeb's 2025 Global Ecommerce Report",
]
// Inputs!A16:A19 (contract.ts RATE_CELLS), with the built-in rates (model.ts MODEL_RATES) as percents.
const RATES = [
  ['Annual AI demand growth', '47.5%'], ['Ahrefs-to-AI demand factor', '20%'],
  ['AI recommendation visit rate', '6.4%'], ['AI referral traffic conversion rate', '11.4%'],
]

/** top: a number is observed with 2 brands, null is none tracked. competitors sets any state as is. */
function evidence(over: { mean?: number; top?: number | null; competitors?: Evidence['competitors'] } = {}): Evidence {
  const top = over.top === undefined ? null : over.top
  const competitors = over.competitors ?? (top === null ? { status: 'none-tracked' } : { status: 'observed', count: 2, topMeanVisibility: top })
  return evidenceSchema.parse({
    version: 2, pitch: { id: PITCH, name: 'Now Sports' }, brandName: 'Now Sports', setupRevision: 5,
    loadedAt: '2026-12-08T15:00:00.000Z',
    peec: { startDate: '2026-11-08', endDate: '2026-12-07', engines: ['ChatGPT'] },
    profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
    ahrefs: { retrievedAt: null, units: null, requests: [] },
    observed: { promptCount: 1, zeroCount: 0, meanVisibility: over.mean ?? 0.1439, visibleChats: 5, totalChats: 20 },
    competitors,
    rows: [{
      promptId: 'p1', topic: null, visibility: over.mean ?? 0.1439, profoundTerm: 'protein powder', profoundVolume: 1000,
      ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'checked',
    }],
  })
}
// Audit finding 4: LTV and CPC are required, so a draft ready for See results carries both.
const INPUTS: DraftInputs = { lifts: { Low: '10', Base: '20', High: '30' }, lifetimeRevenue: '250', costPerClick: '1.5', scenario: 'Base' }
const draft = (over: Partial<Draft> = {}): Draft => ({
  id: ID, runId: null, source: { kind: 'pitch', pitchId: PITCH },
  prospect: { project: 'Now Sports', brand: 'Now Sports', domain: 'nowsports.com', market: 'US' }, step: 'assumptions',
  inputs: INPUTS, evidence: evidence(), token: 'a'.repeat(64), revision: 3,
  updatedAt: '2026-12-08T16:02:00.000Z', updatedBy: 'tina@avenuez.com', ...over,
})
const show = (over: Partial<Draft> = {}, config: ModelConfig = BUILTIN_CONFIG) => render(<StepAssumptions draft={draft(over)} config={config} />)
const type = (label: string, value: string, scope: ReturnType<typeof within> | typeof screen = screen) =>
  fireEvent.change(scope.getByLabelText(label), { target: { value } })
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
/** Clicks into a field and leaves it, the "touched and left" that shows a blank field's required line (clarity round 1). */
const leave = (label: string, scope: ReturnType<typeof within> | typeof screen = screen) => {
  fireEvent.focus(scope.getByLabelText(label))
  fireEvent.blur(scope.getByLabelText(label))
}
const click = (name: string, scope: ReturnType<typeof within> | typeof screen = screen) =>
  act(async () => { fireEvent.click(scope.getByRole('button', { name })); await vi.advanceTimersByTimeAsync(0) })

/** One draft row on the server: compare and swap on its revision (drafts-store.ts updateDraft). */
function serverDraft(revision: number, over: { step?: (step: string) => unknown } = {}) {
  const row = { revision }
  actions.updateDraftAction.mockImplementation(async (request: { revision: number; step?: string }) => {
    if (request.step && over.step) {
      const answer = over.step(request.step)
      if (answer) return answer
    }
    if (request.revision !== row.revision) return { ok: false, error: 'conflict' }
    row.revision += 1
    return { ok: true, revision: row.revision }
  })
  return row
}

test('the lift line names today and the room to grow, Y = 100 minus today (spec 5.4)', () => {
  show()
  expect(screen.getByText("Points added to today's 14.39%. Room to grow: up to 85.6 points.")).toBeVisible()
})

test('the sample draft uses the sample figures: the mockup line exactly', () => {
  show({ source: { kind: 'sample' }, evidence: null, token: null })
  expect(screen.getByText("Points added to today's 14.39%. Room to grow: up to 85.6 points.")).toBeVisible()
})

test('the top tracked competitor line, Y = top minus today; no competitor name is shown (spec 5.5)', () => {
  show({ evidence: evidence({ top: 0.5 }) })
  expect(screen.getByText('Top tracked competitor: 50%. Room to catch up: 35.6 points.')).toBeVisible()
  expect(screen.queryByText(NO_COMPETITORS)).toBeNull()
})

test('a competitor behind the brand leaves no room to catch up, floored at 0', () => {
  show({ evidence: evidence({ top: 0.1 }) })
  expect(screen.getByText('Top tracked competitor: 10%. Room to catch up: 0 points.')).toBeVisible()
})

test('C5: a sample draft shows no competitor line at all, and a pitch draft still does', () => {
  show({ source: { kind: 'sample' }, evidence: null, token: null })
  expect(screen.queryByText(NO_COMPETITORS)).toBeNull()
  expect(screen.queryByText(/Top tracked competitor/)).toBeNull()
  cleanup()
  show({ evidence: evidence({ top: null }) })
  expect(screen.getByText(NO_COMPETITORS)).toBeVisible()
})

test('Review Focus 1: no competitors tracked says so, and nothing reads 0', () => {
  show({ evidence: evidence({ top: null }) })
  expect(screen.getByText(NO_COMPETITORS)).toBeVisible()
  expect(screen.queryByText(/Top tracked competitor/)).toBeNull()
  expect(screen.queryByText(/Room to catch up/)).toBeNull()
})

test('a lift above the room to catch up is marked; one above the room to grow is marked for that', async () => {
  show({ evidence: evidence({ top: 0.5 }) })
  const high = screen.getByLabelText('High')
  expect(high).not.toHaveAttribute('data-mark')
  type('High', '35.6')
  expect(high).not.toHaveAttribute('data-mark')
  expect(screen.queryByText(OVER_COMPETITOR)).toBeNull()
  type('High', '35.7')
  expect(high).toHaveAttribute('data-mark', 'competitor')
  expect(screen.queryByText(OVER_ROOM)).toBeNull()
  // The competitor border said nothing either (click-through 2026-12-10, second pass).
  expect(screen.getByText(OVER_COMPETITOR)).toBeVisible()
  type('High', '85.7')
  expect(high).toHaveAttribute('data-mark', 'room')
  expect(screen.queryByText(OVER_COMPETITOR)).toBeNull()
  expect(screen.getByLabelText('Low')).not.toHaveAttribute('data-mark')
  // The yellow border alone said nothing (click-through 2026-12-10): a lift past the room says so in words.
  expect(screen.getByText(OVER_ROOM)).toBeVisible()
  type('High', '85.6')
  expect(screen.queryByText(OVER_ROOM)).toBeNull()
})

const OVER_ROOM = 'High is more than the room to grow, so it stops at 100% visibility.'
// My wording, written out here so a change cannot pass by changing both.
const OVER_COMPETITOR = 'High is more than the room to catch up, so it would pass the top tracked competitor.'

test('with no competitors, only a lift above the room to grow is marked', () => {
  show({ evidence: evidence({ top: null }), inputs: { ...INPUTS, lifts: { Low: '10', Base: '20', High: '90' } } })
  expect(screen.getByLabelText('High')).toHaveAttribute('data-mark', 'room')
  expect(screen.getByLabelText('Base')).not.toHaveAttribute('data-mark')
})

const ALL_LINES = [NO_COMPETITORS, COMPETITORS_UNAVAILABLE, NO_COMPETITORS_SEEN]

test('each competitor state shows its own line, and only one (Task 4 fix, option B)', () => {
  const cases: [Evidence['competitors'], string | RegExp][] = [
    [{ status: 'none-tracked' }, NO_COMPETITORS],
    [{ status: 'unavailable' }, COMPETITORS_UNAVAILABLE],
    [{ status: 'observed', count: 0, topMeanVisibility: null }, NO_COMPETITORS_SEEN],
    [{ status: 'observed', count: 3, topMeanVisibility: 0.5 }, 'Top tracked competitor: 50%. Room to catch up: 35.6 points.'],
  ]
  for (const [competitors, line] of cases) {
    show({ evidence: evidence({ competitors }) })
    expect(screen.getByText(line)).toBeVisible()
    for (const other of ALL_LINES) if (other !== line) expect(screen.queryByText(other)).toBeNull()
    if (competitors.status !== 'observed' || competitors.count === 0) expect(screen.queryByText(/Room to catch up/)).toBeNull()
    cleanup()
  }
})

test('the competitor lift mark shows only for observed competitors; the room to grow mark stays in every state', () => {
  const lifts = { Low: '10', Base: '40', High: '90' }
  for (const competitors of [
    { status: 'none-tracked' }, { status: 'unavailable' }, { status: 'observed', count: 0, topMeanVisibility: null },
  ] as Evidence['competitors'][]) {
    show({ evidence: evidence({ competitors }), inputs: { ...INPUTS, lifts } })
    expect(screen.getByLabelText('High')).toHaveAttribute('data-mark', 'room')
    expect(screen.getByLabelText('Base')).not.toHaveAttribute('data-mark')
    cleanup()
  }
  show({ evidence: evidence({ competitors: { status: 'observed', count: 3, topMeanVisibility: 0.5 } }), inputs: { ...INPUTS, lifts } })
  expect(screen.getByLabelText('High')).toHaveAttribute('data-mark', 'room')
  expect(screen.getByLabelText('Base')).toHaveAttribute('data-mark', 'competitor')
  expect(screen.getByLabelText('Low')).not.toHaveAttribute('data-mark')
})

test('a sample draft shows none of the four competitor lines (Round A, C5, kept)', () => {
  show({ source: { kind: 'sample' }, evidence: null, token: null })
  for (const line of ALL_LINES) expect(screen.queryByText(line)).toBeNull()
  expect(screen.queryByText(/Top tracked competitor/)).toBeNull()
})

test('Set by the model: the four rates read only, each with its source word for word', () => {
  show()
  const fixed = screen.getByRole('region', { name: 'Set by the model' })
  RATES.forEach(([label, value], i) => {
    const row = within(fixed).getByText(label).closest('tr') as HTMLElement
    expect(row).toHaveTextContent(value)
    expect(within(row).getByText(SOURCES[i])).toBeVisible()
  })
  expect(within(fixed).queryAllByRole('textbox')).toHaveLength(0)
  // Only the five values a user sets are inputs (Brief p.3 class 3).
  expect(screen.getAllByRole('textbox')).toHaveLength(5)
})

test('the guidance is the model config text for the lift, LTV and CPC', () => {
  const config: ModelConfig = { ...BUILTIN_CONFIG, guidance: { lift: 'Lift guide from the sheet.', ltv: 'LTV guide from the sheet.', cpc: 'CPC guide from the sheet.' } }
  show({}, config)
  for (const text of Object.values(config.guidance)) expect(screen.getByText(text)).toBeVisible()
})

test('clarity round 3: a guidance note with separators shows its sources as a list, on the lift, LTV and CPC alike', () => {
  const config: ModelConfig = { ...BUILTIN_CONFIG, guidance: {
    lift: 'Keep it conservative. Lift Source One | Lift Source Two',
    ltv: 'Fill in from these reports. LTV Report One | LTV Report Two',
    cpc: 'Use this CPC Report',
  } }
  show({}, config)
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Lift Source One', 'Lift Source Two', 'LTV Report One', 'LTV Report Two'])
  expect(screen.getByText('Keep it conservative.')).toBeVisible()
  expect(screen.getByText('Fill in from these reports.')).toBeVisible()
  expect(screen.getByText('Use this CPC Report')).toBeVisible()
  // The rates' source notes, in the other card, are not guidance and keep their own rendering.
  expect(within(screen.getByRole('region', { name: 'You set these' })).queryByText(/ \| /)).toBeNull()
})

test('a draft resumes with its values as typed, half typed included', () => {
  show({ inputs: { lifts: { Low: '1', Base: '2.', High: '30' }, lifetimeRevenue: '12.5', costPerClick: '$1,200', scenario: 'High' } })
  expect(screen.getByLabelText('Low')).toHaveValue('1')
  expect(screen.getByLabelText('Base')).toHaveValue('2.')
  expect(screen.getByLabelText('Industry average LTV ($)')).toHaveValue('12.5')
  expect(screen.getByLabelText('Industry average CPC ($)')).toHaveValue('$1,200')
  // Audit finding 5: the brief's labels (p.2, p.3), the old ones gone.
  expect(screen.queryByText('Lifetime revenue per customer')).toBeNull()
  expect(screen.queryByText('Paid search cost per click')).toBeNull()
})

// ---- Item A (review of e4675af1): the lifts are user-entered (brief p.2) and required (brief p.4 step 3) ----

const BLANK_LIFTS: DraftInputs = { ...INPUTS, lifts: { Low: '', Base: '', High: '' } }

// ---- New business call, 2026-12-16: blank lifts open filled in from the pitch's own data, and stay editable ----

const PITCH_LINE = 'Suggested from this pitch: Low 11.9, Base 23.7, High 35.6. High matches the top tracked competitor.'
const MODEL_LINE = 'Suggested from the model: Low 10, Base 20, High 30.'
const CAPPED_LINE = 'Suggested from the model, kept to the room to grow: Low 10, Base 15, High 15.'
const shownLifts = () => ['Low', 'Base', 'High'].map((label) => (screen.getByLabelText(label) as HTMLInputElement).value)

test('each lift is read out with the line that says where its number came from', () => {
  show({ evidence: evidence({ top: 0.5 }), inputs: BLANK_LIFTS })
  for (const label of ['Low', 'Base', 'High']) expect(screen.getByLabelText(label)).toHaveAccessibleDescription(PITCH_LINE)
  // A marked lift is still read out with the line it passed, first.
  type('High', '40')
  expect(screen.getByLabelText('High')).toHaveAccessibleDescription(`Top tracked competitor: 50%. Room to catch up: 35.6 points. ${PITCH_LINE}`)
})

test('a pitch with a competitor ahead opens on the gap, two thirds and one third of it, and says where they came from', () => {
  for (const blank of ['', ' ']) {
    show({ evidence: evidence({ top: 0.5 }), inputs: { ...INPUTS, lifts: { Low: blank, Base: blank, High: blank } } })
    expect(shownLifts()).toEqual(['11.9', '23.7', '35.6'])
    expect(screen.getByText(PITCH_LINE)).toBeVisible()
    // Suggestions, not answers: the fields stay open to typing and still say required.
    for (const label of ['Low', 'Base', 'High']) expect(screen.getByLabelText(label)).not.toHaveAttribute('readonly')
    expect(screen.getAllByText('required')).toHaveLength(5)
    cleanup()
  }
})

test.each<[string, Partial<Draft>]>([
  ['no competitor tracked', { evidence: evidence({ competitors: { status: 'none-tracked' } }) }],
  ['competitors unavailable', { evidence: evidence({ competitors: { status: 'unavailable' } }) }],
  ['no competitor seen', { evidence: evidence({ competitors: { status: 'observed', count: 0, topMeanVisibility: null } }) }],
  ['the brand already ahead', { evidence: evidence({ mean: 0.5, top: 0.2 }) }],
  ['the sample', { source: { kind: 'sample' }, evidence: null, token: null }],
])('%s: the lifts open on the model sheet\'s own', (_, over) => {
  show({ ...over, inputs: BLANK_LIFTS })
  expect(shownLifts()).toEqual(['10', '20', '30'])
  expect(screen.getByText(MODEL_LINE)).toBeVisible()
})

test('with little room left the lifts stop at it, and the line says so', () => {
  show({ evidence: evidence({ mean: 0.85 }), inputs: BLANK_LIFTS })
  expect(shownLifts()).toEqual(['10', '15', '15'])
  expect(screen.getByText(CAPPED_LINE)).toBeVisible()
  for (const label of ['Low', 'Base', 'High']) expect(screen.getByLabelText(label)).not.toHaveAttribute('data-mark')
})

test('the model lifts come from the sheet config, and its guidance line stays', () => {
  const config: ModelConfig = { ...BUILTIN_CONFIG, lifts: { Low: 5, Base: 12.5, High: 25 } }
  show({ inputs: BLANK_LIFTS }, config)
  expect(shownLifts()).toEqual(['5', '12.5', '25'])
  expect(screen.getByText('Suggested from the model: Low 5, Base 12.5, High 25.')).toBeVisible()
  expect(screen.getByText(config.guidance.lift)).toBeVisible()
})

test('a pitch with no evidence yet has nothing to fill from, so the lifts stay blank', () => {
  show({ evidence: null, token: null, inputs: BLANK_LIFTS })
  expect(shownLifts()).toEqual(['', '', ''])
  expect(screen.getByText(MODEL_LINE)).toBeVisible()
})

test('anything already in the draft is left as it is, one typed lift or a full set, beside the current suggestion', () => {
  for (const kept of [{ Low: '5', Base: '', High: '' }, { Low: '1', Base: '2', High: '3' }]) {
    show({ evidence: evidence({ top: 0.5 }), inputs: { ...INPUTS, lifts: kept } })
    expect(shownLifts()).toEqual([kept.Low, kept.Base, kept.High])
    expect(screen.getByText(PITCH_LINE)).toBeVisible()
    cleanup()
  }
})

test('opening and leaving writes nothing, and the first edit of any field saves the filled lifts with it', async () => {
  serverDraft(3)
  const view = show({ evidence: evidence({ top: 0.5 }), inputs: { ...BLANK_LIFTS, lifetimeRevenue: '' } })
  await wait(2_000)
  view.unmount()
  await wait(0)
  expect(actions.updateDraftAction).not.toHaveBeenCalled()
  show({ evidence: evidence({ top: 0.5 }), inputs: { ...BLANK_LIFTS, lifetimeRevenue: '' } })
  type('Industry average LTV ($)', '220')
  await wait(800)
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(1)
  expect(actions.updateDraftAction).toHaveBeenCalledWith({
    draftId: ID, revision: 3, inputs: { ...BLANK_LIFTS, lifts: { Low: '11.9', Base: '23.7', High: '35.6' }, lifetimeRevenue: '220' },
  })
})

test('See results sends the filled lifts, so accepting them takes no typing', async () => {
  serverDraft(3)
  show({ evidence: evidence({ top: 0.5 }), inputs: BLANK_LIFTS })
  await click('See results')
  expect(actions.updateDraftAction).toHaveBeenCalledWith({
    draftId: ID, revision: 3, step: 'results', inputs: { ...BLANK_LIFTS, lifts: { Low: '11.9', Base: '23.7', High: '35.6' } },
  })
  expect(push).toHaveBeenCalledTimes(1)
})

test('a brand already ahead of its competitors opens with no warning, and the room to grow still warns', () => {
  show({ evidence: evidence({ mean: 0.5, top: 0.2 }), inputs: BLANK_LIFTS })
  for (const label of ['Low', 'Base', 'High']) expect(screen.getByLabelText(label)).not.toHaveAttribute('data-mark')
  expect(screen.queryByText(/more than the room/)).toBeNull()
  type('High', '60')
  expect(screen.getByLabelText('High')).toHaveAttribute('data-mark', 'room')
})

test('a newer row that has lifts wins over the suggestion the older blank row showed', async () => {
  recordDraftRevision(ID, 5)
  const view = show({ evidence: evidence({ top: 0.5 }), inputs: BLANK_LIFTS })
  await wait(0)
  expect(screen.getByText(HELD_LOADING)).toBeVisible()
  expect(shownLifts()).toEqual(['11.9', '23.7', '35.6'])
  view.rerender(<StepAssumptions draft={draft({ revision: 5, evidence: evidence({ top: 0.5 }), inputs: { ...INPUTS, lifts: { Low: '1', Base: '2', High: '3' } } })} config={BUILTIN_CONFIG} />)
  expect(shownLifts()).toEqual(['1', '2', '3'])
  expect(actions.updateDraftAction).not.toHaveBeenCalled()
})

test('item A: a blank lift blocks See results and says so under its own field, never as a range error', () => {
  serverDraft(3)
  show({ inputs: { ...INPUTS, lifts: { Low: '10', Base: '', High: '30' } } })
  expect(screen.getByRole('button', { name: 'See results' })).toBeDisabled()
  leave('Base')
  expect(screen.getByText('Enter the Base lift.')).toBeVisible()
  expect(screen.queryByText('Enter the Low lift.')).toBeNull()
  expect(screen.queryByText('Enter 0 to 100.')).toBeNull()
  expect(screen.getByLabelText('Base')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByRole('button', { name: 'See results' })).toBeDisabled()
  type('Base', '20')
  expect(screen.queryByText('Enter the Base lift.')).toBeNull()
  expect(screen.getByRole('button', { name: 'See results' })).toBeEnabled()
})

test('typing saves once after 800 ms, inputs only, never the step', async () => {
  serverDraft(3)
  show()
  type('Base', '2')
  type('Base', '25')
  await wait(799)
  expect(actions.updateDraftAction).not.toHaveBeenCalled()
  await wait(1)
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(1)
  expect(actions.updateDraftAction).toHaveBeenCalledWith({ draftId: ID, revision: 3, inputs: { ...INPUTS, lifts: { Low: '10', Base: '25', High: '30' } } })
})

test('two quick edits send in order, the second carrying the revision the first answered', async () => {
  serverDraft(3)
  show()
  type('Industry average LTV ($)', '1200')
  await wait(800)
  type('Industry average CPC ($)', '2.5')
  await wait(800)
  const calls = actions.updateDraftAction.mock.calls.map(([r]) => r)
  expect(calls).toEqual([
    { draftId: ID, revision: 3, inputs: { ...INPUTS, lifetimeRevenue: '1200' } },
    { draftId: ID, revision: 4, inputs: { ...INPUTS, lifetimeRevenue: '1200', costPerClick: '2.5' } },
  ])
})

test('a half typed or invalid value still saves as typed, and never blocks', async () => {
  serverDraft(3)
  show()
  type('Base', '')
  await wait(800)
  expect(actions.updateDraftAction).toHaveBeenCalledWith({ draftId: ID, revision: 3, inputs: { ...INPUTS, lifts: { Low: '10', Base: '', High: '30' } } })
})

test("Review Focus 2: two tabs typing at once, the second gets the conflict line and keeps its text", async () => {
  serverDraft(5)
  // A second tab is a second page: its own copy of every module, so its own record of the draft's writes (ruling R24).
  vi.resetModules()
  const { StepAssumptions: OtherTab } = await import('./step-assumptions')
  render(
    <>
      <section aria-label="Tab A"><StepAssumptions draft={draft({ revision: 5 })} config={BUILTIN_CONFIG} /></section>
      <section aria-label="Tab B"><OtherTab draft={draft({ revision: 5 })} config={BUILTIN_CONFIG} /></section>
    </>,
  )
  const a = within(screen.getByRole('region', { name: 'Tab A' }))
  const b = within(screen.getByRole('region', { name: 'Tab B' }))
  type('Base', '22', a)
  await wait(100)
  type('High', '45', b)
  await wait(800)
  expect(actions.updateDraftAction.mock.calls.map(([r]) => r.revision)).toEqual([5, 5])
  expect(b.getByText(DRAFT_CONFLICT)).toBeVisible()
  expect(a.queryByText(DRAFT_CONFLICT)).toBeNull()
  expect(b.getByLabelText('High')).toHaveValue('45')
  // Nothing more is sent from the stopped tab, and See results is off there.
  type('High', '46', b)
  await wait(1600)
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(2)
  expect(b.getByRole('button', { name: 'See results' })).toBeDisabled()
  expect(b.getByLabelText('High')).toHaveValue('45')
})

test('R24: leaving Assumptions with an edit waiting, Evidence still on the old revision sends the newer one, no conflict', async () => {
  const row = { revision: 3 }
  let land: () => void = () => {}
  actions.updateDraftAction.mockImplementation(async (request: { revision: number; step?: string }) => {
    // The autosave lands late: after the Evidence page has rendered from the server.
    if (!request.step) await new Promise<void>((resolve) => { land = resolve })
    if (request.revision !== row.revision) return { ok: false, error: 'conflict' }
    row.revision += 1
    return { ok: true, revision: row.revision }
  })
  actions.openPitchAction.mockResolvedValue({
    ok: true, pitch: { id: PITCH, name: 'Now Sports', brand: { name: 'Now Sports', domains: ['nowsports.com'] }, channels: [{ id: 'ch-1', description: 'ChatGPT' }] },
    setup: {
      projectId: PITCH, matches: [], revision: 5, updatedBy: 'tina@avenuez.com', updatedAt: '2026-12-08T15:00:00.000Z',
      scope: { startDate: '2026-11-08', endDate: '2026-12-07', channelIds: ['ch-1'], profoundMonth: '2026-11' },
    },
  })
  const assumptions = show()
  type('Base', '25')
  // The header's Back: the step unmounts inside the 800 ms window and sends what is waiting at once.
  assumptions.unmount()
  render(<StepEvidence draft={draft({ step: 'evidence', revision: 3 })} rates={BUILTIN_CONFIG.rates} />)
  await wait(0)
  await click('Continue')
  // Continue waits for the save still in flight, then sends the revision that save answered.
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(1)
  await act(async () => { land(); await vi.advanceTimersByTimeAsync(0) })
  expect(actions.updateDraftAction.mock.calls.map(([r]) => [r.step ?? 'inputs', r.revision])).toEqual([['inputs', 3], ['assumptions', 4]])
  expect(screen.queryByText(DRAFT_CONFLICT)).toBeNull()
  expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=assumptions`)
})

test('a conflict on See results stops saving as an autosave conflict does: fields read only, nothing more sent', async () => {
  actions.updateDraftAction.mockResolvedValue({ ok: false, error: 'conflict' })
  show()
  await click('See results')
  expect(screen.getAllByText(DRAFT_CONFLICT)).toHaveLength(1)
  expect(screen.getByLabelText('Base')).toHaveAttribute('readonly')
  type('Base', '26')
  await wait(1600)
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(1)
  expect(screen.getByLabelText('Base')).toHaveValue('20')
  expect(screen.getByRole('button', { name: 'See results' })).toBeDisabled()
})

test('a refused autosave is sent again when the step is left, so the typed value is not lost', async () => {
  actions.updateDraftAction
    .mockResolvedValueOnce({ ok: false, error: 'Could not save the draft. Try again.' })
    .mockResolvedValueOnce({ ok: true, revision: 4 })
  const view = show()
  type('Base', '24')
  await wait(800)
  view.unmount()
  await wait(0)
  expect(actions.updateDraftAction.mock.calls.map(([r]) => [r.revision, r.inputs.lifts.Base])).toEqual([[3, '24'], [3, '24']])
})

test("another save failure shows the action's error and keeps the text", async () => {
  actions.updateDraftAction.mockResolvedValue({ ok: false, error: 'Could not save the draft. Try again.' })
  show()
  type('Base', '24')
  await wait(800)
  expect(screen.getByText('Could not save the draft. Try again.')).toBeVisible()
  expect(screen.getByLabelText('Base')).toHaveValue('24')
})

test('See results saves what is typed first, then moves the draft to results with the latest revision, then opens Results', async () => {
  serverDraft(3)
  show()
  type('Base', '25')
  await click('See results')
  const calls = actions.updateDraftAction.mock.calls.map(([r]) => r)
  const inputs = { ...INPUTS, lifts: { Low: '10', Base: '25', High: '30' } }
  expect(calls).toEqual([
    { draftId: ID, revision: 3, inputs },
    { draftId: ID, revision: 4, step: 'results', inputs },
  ])
  expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=results`)
  // The debounce it replaced never fires.
  await wait(1600)
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(2)
})

test('See results stays busy after a success, so a second click writes nothing', async () => {
  serverDraft(3)
  show()
  await click('See results')
  expect(screen.getByRole('button', { name: 'See results' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'See results' }))
  await wait(0)
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(1)
  expect(push).toHaveBeenCalledTimes(1)
})

test('See results refused because the terms changed: says so, links back to Get evidence, and stays', async () => {
  serverDraft(3, { step: () => ({ ok: false, error: TERMS_CHANGED }) })
  show()
  type('Base', '25')
  await click('See results')
  expect(screen.getByText(TERMS_CHANGED)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Get evidence' })).toHaveAttribute('href', `${PATH}/draft/${ID}?step=evidence`)
  expect(push).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Base')).toHaveValue('25')
  expect(screen.getByRole('button', { name: 'See results' })).toBeEnabled()
})

test('See results on a conflict shows the conflict line and keeps everything typed', async () => {
  actions.updateDraftAction.mockResolvedValue({ ok: false, error: 'conflict' })
  show()
  type('High', '33')
  await click('See results')
  expect(screen.getByText(DRAFT_CONFLICT)).toBeVisible()
  expect(screen.getByLabelText('High')).toHaveValue('33')
  expect(push).not.toHaveBeenCalled()
})

test("See results is off while any input is invalid, with today's rules and words", () => {
  serverDraft(3)
  show()
  const see = () => screen.getByRole('button', { name: 'See results' })
  expect(see()).toBeEnabled()
  type('Base', 'abc')
  expect(screen.getByText('Enter 0 to 100.')).toBeVisible()
  expect(see()).toBeDisabled()
  type('Base', '101')
  expect(see()).toBeDisabled()
  type('Base', '5')
  expect(screen.getByText('Keep the lifts in Low ≤ Base ≤ High order.')).toBeVisible()
  expect(see()).toBeDisabled()
  type('Base', '20')
  type('Industry average LTV ($)', '1.234')
  expect(screen.getByText('Enter a non-negative USD amount with up to two decimal places.')).toBeVisible()
  expect(see()).toBeDisabled()
  type('Industry average LTV ($)', '250')
  expect(see()).toBeEnabled()
})

// ---- Audit finding 4: LTV and CPC are required (brief p.2, p.3 class 3, p.4 step 3) ----

const LTV_REQUIRED = 'Enter the industry average LTV.'
const CPC_REQUIRED = 'Enter the industry average CPC.'

test('audit finding 4 and item A: the three lifts, LTV and CPC are marked required, never optional', () => {
  show()
  expect(screen.getAllByText('required')).toHaveLength(5)
  expect(screen.queryByText('optional')).toBeNull()
  // The labels carry "($)" (brief p.2, Inputs!A20:A21), so the money fields show no USD unit after the box.
  expect(screen.queryByText('USD')).toBeNull()
  expect(screen.getByLabelText('Industry average LTV ($)')).toBeVisible()
  expect(screen.getByLabelText('Industry average CPC ($)')).toBeVisible()
})

test('audit finding 4: a blank LTV blocks See results and says so under the field', () => {
  serverDraft(3)
  show({ inputs: { ...INPUTS, lifetimeRevenue: '' } })
  leave('Industry average LTV ($)')
  expect(screen.getByText(LTV_REQUIRED)).toBeVisible()
  expect(screen.queryByText(CPC_REQUIRED)).toBeNull()
  expect(screen.getByLabelText('Industry average LTV ($)')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByRole('button', { name: 'See results' })).toBeDisabled()
  type('Industry average LTV ($)', '250')
  expect(screen.queryByText(LTV_REQUIRED)).toBeNull()
  expect(screen.getByRole('button', { name: 'See results' })).toBeEnabled()
})

test('audit finding 4: a blank CPC blocks See results and says so under the field', () => {
  serverDraft(3)
  show({ inputs: { ...INPUTS, costPerClick: '' } })
  leave('Industry average CPC ($)')
  expect(screen.getByText(CPC_REQUIRED)).toBeVisible()
  expect(screen.queryByText(LTV_REQUIRED)).toBeNull()
  expect(screen.getByRole('button', { name: 'See results' })).toBeDisabled()
  type('Industry average CPC ($)', '1.5')
  expect(screen.queryByText(CPC_REQUIRED)).toBeNull()
  expect(screen.getByRole('button', { name: 'See results' })).toBeEnabled()
})

test('audit finding 4: an invalid amount keeps the money line, not the required one', () => {
  show({ inputs: { ...INPUTS, lifetimeRevenue: '1.234' } })
  expect(screen.getByText('Enter a non-negative USD amount with up to two decimal places.')).toBeVisible()
  expect(screen.queryByText(LTV_REQUIRED)).toBeNull()
})

test('audit finding 4: the sample draft asks for both, with no value filled in', () => {
  show({ source: { kind: 'sample' }, evidence: null, token: null, inputs: { ...INPUTS, lifetimeRevenue: '', costPerClick: '' } })
  expect(screen.getByLabelText('Industry average LTV ($)')).toHaveValue('')
  expect(screen.getByLabelText('Industry average CPC ($)')).toHaveValue('')
  leave('Industry average LTV ($)')
  leave('Industry average CPC ($)')
  expect(screen.getByText(LTV_REQUIRED)).toBeVisible()
  expect(screen.getByText(CPC_REQUIRED)).toBeVisible()
  expect(screen.getByRole('button', { name: 'See results' })).toBeDisabled()
})

// ---- Clarity round 1: a fresh draft does not open in red. A blank field's required line waits until it is left ----

const BLANK_ALL: DraftInputs = { ...INPUTS, lifts: { Low: '', Base: '', High: '' }, lifetimeRevenue: '', costPerClick: '' }
const FIELDS = ['Low', 'Base', 'High', 'Industry average LTV ($)', 'Industry average CPC ($)']

test('clarity round 1: a fresh draft shows no required line and no red field, keeps the marks and keeps See results off', () => {
  show({ inputs: BLANK_ALL })
  for (const scenario of ['Low', 'Base', 'High']) expect(screen.queryByText(`Enter the ${scenario} lift.`)).toBeNull()
  expect(screen.queryByText(LTV_REQUIRED)).toBeNull()
  expect(screen.queryByText(CPC_REQUIRED)).toBeNull()
  for (const label of FIELDS) expect(screen.getByLabelText(label)).not.toHaveAttribute('aria-invalid')
  expect(screen.getAllByText('required')).toHaveLength(5)
  expect(screen.getByRole('button', { name: 'See results' })).toBeDisabled()
})

test('clarity round 1: leaving a blank field shows its own required line and no other', () => {
  show({ inputs: BLANK_ALL })
  // The lifts open filled in, so this one is cleared first.
  type('Base', '')
  leave('Base')
  expect(screen.getByText('Enter the Base lift.')).toBeVisible()
  expect(screen.getByLabelText('Base')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.queryByText('Enter the Low lift.')).toBeNull()
  expect(screen.queryByText(LTV_REQUIRED)).toBeNull()
  leave('Industry average LTV ($)')
  expect(screen.getByText(LTV_REQUIRED)).toBeVisible()
  expect(screen.queryByText(CPC_REQUIRED)).toBeNull()
})

test('clarity round 1: typing a value and clearing it waits for the field to be left', () => {
  show({ inputs: BLANK_ALL })
  fireEvent.focus(screen.getByLabelText('Low'))
  type('Low', '10')
  type('Low', '')
  expect(screen.queryByText('Enter the Low lift.')).toBeNull()
  fireEvent.blur(screen.getByLabelText('Low'))
  expect(screen.getByText('Enter the Low lift.')).toBeVisible()
})

test('clarity round 1: sent back from Results with a blank figure, every blank field asks for its value at once', () => {
  render(<StepAssumptions draft={draft({ inputs: { ...INPUTS, lifts: { ...INPUTS.lifts, Base: '' }, costPerClick: '' } })} config={BUILTIN_CONFIG} fromResults />)
  expect(screen.getByText('Enter the Base lift.')).toBeVisible()
  expect(screen.getByText(CPC_REQUIRED)).toBeVisible()
  expect(screen.queryByText('Enter the Low lift.')).toBeNull()
  expect(screen.queryByText(LTV_REQUIRED)).toBeNull()
})

test('clarity round 1: an invalid value shows its line as soon as it is typed, before the field is left', () => {
  show({ inputs: BLANK_ALL })
  type('Low', '101')
  expect(screen.getByText('Enter 0 to 100.')).toBeVisible()
  type('Industry average LTV ($)', '1.234')
  expect(screen.getByText('Enter a non-negative USD amount with up to two decimal places.')).toBeVisible()
})

// ---- R26: leaving Results inside its save window (final review I1) ----

const MODEL: ToolModel = { config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, fallback: false }
const lifts = (Low: string, Base: string, High: string) => ({ ...INPUTS, lifts: { Low, Base, High } })

test('R26: Results left with an edit waiting, Assumptions on the old row refreshes once, sends nothing on the old inputs, then starts from the newer row', async () => {
  const row = { revision: 3 }
  let land: () => void = () => {}
  actions.updateDraftAction.mockImplementation(async (request: { revision: number }) => {
    // Results' leave flush lands late: after Assumptions was rendered from the old row.
    if (row.revision === 3) await new Promise<void>((resolve) => { land = resolve })
    if (request.revision !== row.revision) return { ok: false, error: 'conflict' }
    row.revision += 1
    return { ok: true, revision: row.revision }
  })
  const results = render(<StepResults draft={draft({ step: 'results' })} model={MODEL} />)
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Base' }), { target: { value: '25' } })
  // The browser's Back: Results unmounts and sends what is waiting.
  results.unmount()
  const view = show()
  expect(screen.getByLabelText('Base')).toHaveValue('20')
  // Typed before the newer row is known.
  type('Low', '12')
  await wait(800)
  await act(async () => { land(); await vi.advanceTimersByTimeAsync(0) })
  expect(refresh).toHaveBeenCalledTimes(1)
  // Only Results' own save went out: the old inputs never overwrite it.
  expect(actions.updateDraftAction.mock.calls.map(([r]) => [r.revision, r.inputs])).toEqual([[3, lifts('10', '25', '30')]])
  // Until the newer row arrives nothing typed is taken, and no conflict line shows.
  expect(screen.getByLabelText('Base')).toHaveAttribute('readonly')
  type('High', '35')
  await wait(1600)
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(1)
  expect(screen.queryByText(DRAFT_CONFLICT)).toBeNull()
  expect(screen.getByRole('button', { name: 'See results' })).toBeDisabled()

  // The refreshed page brings the newer row: the step starts again from it and saves on it.
  view.rerender(<StepAssumptions draft={draft({ revision: 4, inputs: lifts('10', '25', '30') })} config={BUILTIN_CONFIG} />)
  expect(screen.getByLabelText('Base')).toHaveValue('25')
  expect(screen.getByLabelText('Base')).not.toHaveAttribute('readonly')
  type('High', '35')
  await wait(800)
  expect(actions.updateDraftAction).toHaveBeenLastCalledWith({ draftId: ID, revision: 4, inputs: lifts('10', '25', '35') })
  expect(refresh).toHaveBeenCalledTimes(1)
})

test('R26: no refresh when this tab knows no newer revision than the page rendered', async () => {
  serverDraft(4)
  // An earlier write in this tab answered 4, and the page rendered from that row.
  recordDraftRevision(ID, 4)
  show({ revision: 4 })
  await wait(0)
  type('Base', '22')
  await wait(800)
  expect(refresh).not.toHaveBeenCalled()
  expect(actions.updateDraftAction).toHaveBeenCalledWith({ draftId: ID, revision: 4, inputs: lifts('10', '22', '30') })
})

test("R26: the step's own saves raising the draft's revision never restart it or refresh the page", async () => {
  serverDraft(3)
  const view = show()
  type('Base', '22')
  await wait(800)
  // The action's revalidation renders the page again with the row it wrote.
  view.rerender(<StepAssumptions draft={draft({ revision: 4, inputs: lifts('10', '22', '30') })} config={BUILTIN_CONFIG} />)
  type('Base', '23')
  await wait(800)
  expect(refresh).not.toHaveBeenCalled()
  expect(actions.updateDraftAction.mock.calls.map(([r]) => r.revision)).toEqual([3, 4])
  expect(screen.getByLabelText('Base')).toHaveValue('23')
})

// ---- Round A, C1: a deleted draft says so, and saving stops as for a conflict ----

test('C1: an autosave that finds the draft deleted says so, not the conflict line, and stops saving', async () => {
  actions.updateDraftAction.mockResolvedValue({ ok: false, error: DRAFT_DELETED })
  show()
  type('Base', '24')
  await wait(800)
  expect(screen.getAllByText(DRAFT_DELETED)).toHaveLength(1)
  expect(screen.queryByText(DRAFT_CONFLICT)).toBeNull()
  expect(screen.getByLabelText('Base')).toHaveAttribute('readonly')
  type('Base', '25')
  await wait(1600)
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'See results' })).toBeDisabled()
})

test('C1: See results on a deleted draft says so once and stops saving', async () => {
  actions.updateDraftAction.mockResolvedValue({ ok: false, error: DRAFT_DELETED })
  show()
  await click('See results')
  expect(screen.getAllByText(DRAFT_DELETED)).toHaveLength(1)
  expect(screen.queryByText(DRAFT_CONFLICT)).toBeNull()
  expect(screen.getByLabelText('Base')).toHaveAttribute('readonly')
  expect(push).not.toHaveBeenCalled()
})

// ---- Round A, R29: the held state says what it is doing, retries the refresh once, and never loops ----

const HELD_WAIT = 5_000

test('R29: held shows the loading line, retries the refresh once after the wait, then asks for a reload and never refreshes again', async () => {
  // This tab wrote revision 5 after the page was rendered from 3, and the refresh never brings it.
  recordDraftRevision(ID, 5)
  show()
  await wait(0)
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(screen.getByText(HELD_LOADING)).toBeVisible()
  expect(screen.queryByText(DRAFT_CONFLICT)).toBeNull()
  await wait(HELD_WAIT - 1)
  expect(refresh).toHaveBeenCalledTimes(1)
  await wait(1)
  expect(refresh).toHaveBeenCalledTimes(2)
  expect(screen.getByText(HELD_LOADING)).toBeVisible()
  await wait(HELD_WAIT)
  expect(screen.getByText(HELD_RELOAD)).toBeVisible()
  expect(screen.queryByText(HELD_LOADING)).toBeNull()
  await wait(HELD_WAIT * 10)
  expect(refresh).toHaveBeenCalledTimes(2)
  expect(screen.getAllByText(HELD_RELOAD)).toHaveLength(1)
})

test('R29: a refresh that delivers within the wait shows no reload line and makes no second refresh', async () => {
  serverDraft(5)
  recordDraftRevision(ID, 5)
  const view = show()
  await wait(0)
  expect(screen.getByText(HELD_LOADING)).toBeVisible()
  await wait(1_000)
  view.rerender(<StepAssumptions draft={draft({ revision: 5 })} config={BUILTIN_CONFIG} />)
  expect(screen.queryByText(HELD_LOADING)).toBeNull()
  await wait(HELD_WAIT * 4)
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(screen.queryByText(HELD_RELOAD)).toBeNull()
})

test('R29: a second mount held on the same revision does not get a second retry', async () => {
  recordDraftRevision(ID, 5)
  const first = show()
  await wait(0)
  await wait(HELD_WAIT * 2)
  expect(refresh).toHaveBeenCalledTimes(2)
  first.unmount()
  show()
  await wait(0)
  // refreshOnce and the retry are both spent for revision 5: the line goes to the reload copy after one wait.
  await wait(HELD_WAIT)
  expect(refresh).toHaveBeenCalledTimes(2)
  expect(screen.getByText(HELD_RELOAD)).toBeVisible()
})

test('R29: unmounting while held clears the timers, so no refresh comes after', async () => {
  recordDraftRevision(ID, 5)
  const view = show()
  await wait(0)
  expect(refresh).toHaveBeenCalledTimes(1)
  await wait(HELD_WAIT - 1)
  view.unmount()
  await wait(HELD_WAIT * 10)
  expect(refresh).toHaveBeenCalledTimes(1)
})

test('R29: the newer row arriving just before the retry clears the timers, so no refresh or line comes after', async () => {
  serverDraft(5)
  recordDraftRevision(ID, 5)
  const view = show()
  await wait(0)
  await wait(HELD_WAIT - 1)
  view.rerender(<StepAssumptions draft={draft({ revision: 5 })} config={BUILTIN_CONFIG} />)
  expect(screen.queryByText(HELD_LOADING)).toBeNull()
  for (let i = 0; i < 10; i += 1) {
    await wait(HELD_WAIT)
    expect(screen.queryByText(HELD_LOADING)).toBeNull()
    expect(screen.queryByText(HELD_RELOAD)).toBeNull()
  }
  expect(refresh).toHaveBeenCalledTimes(1)
})

// ---- Forecast length (docs/superpowers/specs/2026-12-15-aeo-opportunity-horizon-market-design.md) ----

const lengths = () => within(screen.getByRole('group', { name: 'Forecast length' }))
const length = (months: number) => lengths().getByRole('radio', { name: `${months} months` })
const pick = (months: number) => act(async () => { fireEvent.click(length(months)); await vi.advanceTimersByTimeAsync(0) })
const MONTH_12 = BUILTIN_CONFIG.guidance.lift

test('forecast length: four choices, and a draft with none stored is today\'s 12 months, word for word', () => {
  show()
  expect(lengths().getAllByRole('radio').map((radio) => (radio as HTMLInputElement).value)).toEqual(['6', '12', '18', '24'])
  expect(length(12)).toBeChecked()
  expect(screen.getByRole('group', { name: 'Visibility lift by month 12' })).toBeVisible()
  expect(MONTH_12).toContain('by month 12.')
  expect(screen.getByText(MONTH_12)).toBeVisible()
})

test('forecast length: the strip behind the pills has a colour the theme defines, so the picked one stands out', () => {
  show()
  const strip = length(12).closest('div')!
  const fill = [...strip.classList].find((c) => c.startsWith('bg-'))!.slice('bg-'.length)
  expect(readFileSync('app/globals.css', 'utf8')).toContain(`--color-${fill}:`)
  // The card and the picked pill are bg-surface, so the strip can't be.
  expect(fill).not.toBe('bg-surface')
})

test('forecast length: 24 changes the heading and the lift guidance and saves, and 12 goes back', async () => {
  actions.updateDraftAction.mockImplementation(async (request: { revision: number }) => ({ ok: true, revision: request.revision + 1 }))
  show()
  await pick(24)
  expect(length(24)).toBeChecked()
  expect(screen.getByRole('group', { name: 'Visibility lift by month 24' })).toBeVisible()
  expect(screen.getByText(MONTH_12.replace('month 12', 'month 24'))).toBeVisible()
  expect(screen.queryByText(/month 12/)).toBeNull()
  await wait(800)
  expect(actions.updateDraftAction).toHaveBeenLastCalledWith({ draftId: ID, revision: 3, inputs: { ...INPUTS, horizonMonths: 24 } })
  await pick(12)
  expect(screen.getByText(MONTH_12)).toBeVisible()
  await wait(800)
  expect(actions.updateDraftAction).toHaveBeenLastCalledWith({ draftId: ID, revision: 4, inputs: { ...INPUTS, horizonMonths: 12 } })
})

test('forecast length: a stored 24 opens as 24, and a lift typed after keeps it', async () => {
  actions.updateDraftAction.mockResolvedValue({ ok: true, revision: 4 })
  show({ inputs: { ...INPUTS, horizonMonths: 24 } })
  expect(length(24)).toBeChecked()
  type('High', '40')
  await wait(800)
  expect(actions.updateDraftAction.mock.calls[0][0].inputs).toEqual({ ...INPUTS, lifts: { ...INPUTS.lifts, High: '40' }, horizonMonths: 24 })
})

test('forecast length: it saves while a lift is blank, and See results stays off', async () => {
  actions.updateDraftAction.mockResolvedValue({ ok: true, revision: 4 })
  const blank = { ...INPUTS, lifts: { ...INPUTS.lifts, Low: '' } }
  show({ inputs: blank })
  await pick(6)
  await wait(800)
  expect(actions.updateDraftAction).toHaveBeenLastCalledWith({ draftId: ID, revision: 3, inputs: { ...blank, horizonMonths: 6 } })
  expect(screen.getByRole('button', { name: 'See results' })).toBeDisabled()
})

test('forecast length: the choices lock with the fields after a conflict', async () => {
  actions.updateDraftAction.mockResolvedValue({ ok: false, error: 'conflict' })
  show()
  expect(length(6)).toBeEnabled()
  await pick(24)
  await wait(800)
  expect(screen.getByLabelText('Base')).toHaveAttribute('readonly')
  for (const months of [6, 12, 18, 24]) expect(length(months)).toBeDisabled()
})

// ---- Dollars outside the U.S. (Paul, PR 803 review) ----

test.each([['GB', true], ['CA', true], ['US', false]] as const)('a %s pitch asks for LTV and CPC in U.S. dollars: %s, and the labels do not change', (market, asks) => {
  show({ prospect: { ...draft().prospect, market } })
  expect(screen.queryAllByText('Enter LTV and CPC in U.S. dollars.')).toHaveLength(asks ? 1 : 0)
  for (const label of ['Industry average LTV ($)', 'Industry average CPC ($)']) expect(screen.getByLabelText(label)).toBeVisible()
})
