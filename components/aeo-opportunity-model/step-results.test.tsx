import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { webcrypto } from 'node:crypto'
import type { Draft, DraftInputs } from '@/lib/aeo-opportunity-model/drafts-store'
import { evidenceSchema, liveReportSource, type Evidence } from '@/lib/aeo-opportunity-model/evidence'
import { buildReport, makePresentation, presentationFingerprint, savedSource } from '@/lib/aeo-opportunity-model/presentation'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { allocateDemand } from '@/lib/aeo-opportunity-model/model'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID } from '@/lib/aeo-opportunity-model/sheet/config'
import { modelId } from '@/lib/aeo-opportunity-model/sheet/model-id'
import type { GateViolation } from '@/lib/aeo-opportunity-model/gate'
import { clearDraftWrites, recordDraftRevision } from './draft-save-queue'
import type { ToolModel } from './flow'
import { StepResults } from './step-results'

const { push, refresh, actions, chart, gate } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  actions: { updateDraftAction: vi.fn(), saveOpportunityVersionAction: vi.fn() },
  chart: { props: [] as Record<string, unknown>[], mounts: 0, unmounts: 0 },
  gate: { override: null as null | (() => GateViolation[]) },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh, replace: vi.fn() }) }))
vi.mock('@/app/actions/aeo-opportunity-model', () => actions)
// Records every render's props and every mount and unmount, so a test can prove the chart stays mounted (spec 8, bug 3).
vi.mock('@/components/charts/line-chart', async () => {
  const { useEffect } = await import('react')
  return {
    LineChart: (props: Record<string, unknown>) => {
      chart.props.push(props)
      useEffect(() => {
        chart.mounts += 1
        return () => { chart.unmounts += 1 }
      }, [])
      return <div data-testid="chart" />
    },
  }
})
// The real gate unless a test sets an answer (spec 10: block only on severity error).
vi.mock('@/lib/aeo-opportunity-model/gate', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/aeo-opportunity-model/gate')>()
  return { ...real, runGate: (input: Parameters<typeof real.runGate>[0]) => (gate.override ? gate.override() : real.runGate(input)) }
})

beforeEach(() => {
  chart.props.length = 0
  chart.mounts = 0
  chart.unmounts = 0
  gate.override = null
  actions.updateDraftAction.mockImplementation(async (request: { revision: number }) => ({ ok: true, revision: request.revision + 1 }))
})
afterEach(async () => {
  cleanup()
  await act(async () => { await Promise.resolve() })
  vi.useRealTimers()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  clearDraftWrites()
})

const PATH = '/tools/new-business/aeo-opportunity-model'
const ID = '99999999-8888-4777-8666-555555555555'
const RUN = '11111111-2222-4333-8444-555555555555'
const SAVED = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
const MODEL: ToolModel = { config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, fallback: false }

// Spec 5.5, 7, 8 and 10, and the approved mockup, word for word. Written out so a change to the constants cannot pass by changing both.
const SHOWING_LAST_VALID = 'Showing the last valid lifts'
const SUGGESTED = 'Based on suggested matches, not yet checked.'
const NOT_ENTERED = 'Not entered'
/** The sample's Demand coverage as a percent (Summary!B9 format, audit finding 5): all 20 prompts have demand. */
const COVERAGE = '100%'
// Item B2: Topic View!A4:F4 with each monthly column marked monthly (baseTopicPriority, model.ts).
const TOPIC_COLUMNS = ['Topic', 'Prompt count', 'Current visibility', 'Base addressable demand (monthly)', 'Base incremental exposure (monthly, directional)', 'Base incremental modeled value (monthly, directional)']
const TOPICS_NOTE = 'Directional, to rank topics, not a replacement for the 12-month totals. Each figure is an average month of the Base case, so the rows do not add up to those totals.'
const CAVEAT = 'Modeled value at stake, not guaranteed traffic, customers, or revenue.'
const SOURCES = [
  "Gartner's AI Spending Forecast 2027 | Worldwide AI and Generative AI Spending Guide",
  "SimilarWeb's 2026 Generative AI Landscape",
  "Profound's AI Mention Effect | SimilarWeb's Downstream Impact of AI Visibility",
  "SimilarWeb's 2025 Global Ecommerce Report",
]

// Audit finding 4: LTV and CPC are required, so a draft on Results carries both.
const INPUTS: DraftInputs = { lifts: { Low: '10', Base: '20', High: '30' }, lifetimeRevenue: '250', costPerClick: '1.5', scenario: 'Base' }
const draft = (over: Partial<Draft> = {}): Draft => ({
  id: ID, runId: null, source: { kind: 'sample' },
  prospect: { project: 'Sample meeting', brand: 'Example', domain: 'example.test', market: 'US' }, step: 'results',
  inputs: INPUTS, evidence: null, token: null, revision: 3,
  updatedAt: '2026-12-08T16:02:00.000Z', updatedBy: 'tina@avenuez.com', ...over,
})

function evidence(status: 'suggested' | 'checked' = 'suggested'): Evidence {
  return evidenceSchema.parse({
    version: 2, pitch: { id: 'or_now', name: 'Now Sports' }, brandName: 'Now Sports', setupRevision: 5,
    loadedAt: new Date().toISOString(),
    peec: { startDate: '2026-11-08', endDate: '2026-12-07', engines: ['ChatGPT'] },
    profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
    ahrefs: { retrievedAt: null, units: null, requests: [] },
    observed: { promptCount: 2, zeroCount: 0, meanVisibility: 0.2, visibleChats: 5, totalChats: 20 },
    competitors: { status: 'none-tracked' },
    rows: [
      { promptId: 'p1', topic: 'Protein', visibility: 0.2, profoundTerm: 'protein powder', profoundVolume: 1000, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: status },
      { promptId: 'p2', topic: null, visibility: 0.2, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: null },
    ],
  })
}
const pitchDraft = (over: Partial<Draft> = {}) => draft({ source: { kind: 'pitch', pitchId: 'or_now' }, evidence: evidence(), token: 'a'.repeat(64), ...over })

const show = (over: Partial<Draft> = {}) => render(<StepResults draft={draft(over)} model={MODEL} />)
const projection = () => within(screen.getByRole('region', { name: 'Where visibility could go' }))
const saveButton = () => screen.getByRole('button', { name: 'Save version' })
/** The panel starts closed (new business call, 2026-12-16). */
const openPanel = () => fireEvent.click(screen.getByText('Assumptions and sources'))
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })

// ---- Audit finding 4: a draft that reaches Results without both dollar figures shows no numbers and no Save ----

describe('audit finding 4: LTV and CPC are required on Results', () => {
  test.each([
    ['LTV', { lifetimeRevenue: '' }, 'Enter the industry average LTV.'],
    ['CPC', { costPerClick: '' }, 'Enter the industry average CPC.'],
  ])('a blank %s shows no numbers and no Save, and links to Assumptions', (_name, blank, line) => {
    // A blank is the user's to fix, not a contract break, so the result gate log stays quiet (finding 4 review).
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    show({ inputs: { ...INPUTS, ...blank } })
    expect(logged.mock.calls.map((call) => String(call[0])).filter((text) => text.includes('result gate failed'))).toEqual([])
    logged.mockRestore()
    expect(screen.getByText(line)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Assumptions' })).toHaveAttribute('href', `${PATH}/draft/${ID}?step=assumptions`)
    expect(screen.queryByRole('region', { name: 'Key figures' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Where visibility could go' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save version' })).toBeNull()
    expect(screen.queryByText('$0.00')).toBeNull()
  })
})

describe('layout (spec 5.5, bug 1)', () => {
  test('the sections come in the order spec 5.5 gives, with no side column', () => {
    const { container } = show({ source: { kind: 'pitch', pitchId: 'or_now' }, evidence: evidence(), token: 'a'.repeat(64) })
    const marks = [
      screen.getByText(SUGGESTED),
      screen.getByRole('region', { name: 'Key figures' }),
      screen.getByRole('region', { name: 'Where visibility could go' }),
      screen.getByRole('region', { name: 'Scenario comparison' }),
      screen.getByRole('region', { name: 'Topics with the most opportunity' }),
      screen.getByRole('region', { name: 'Assumptions and sources' }),
      saveButton(),
    ]
    for (let i = 1; i < marks.length; i += 1) {
      expect(marks[i - 1].compareDocumentPosition(marks[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    // Bug 1: no two-column row anywhere on Results.
    expect(container.querySelector('[class*="grid-cols-2"], [class*="grid-cols-["]')).toBeNull()
  })

  test('the projection card holds the scenario switch, the lift line with Edit, the three figures, the chart and the caveat under it', () => {
    show()
    const card = projection()
    expect(card.getByRole('radio', { name: 'Base' })).toBeChecked()
    expect(card.getByText('From 14.39% today. Lift: Low 10 · Base 20 · High 30 points')).toBeVisible()
    expect(card.getByRole('button', { name: 'Edit' })).toBeVisible()
    expect(card.getByText('Final target visibility')).toBeVisible()
    expect(card.getByText('34.39%')).toBeVisible()
    expect(card.getByText('Incremental AI exposure')).toBeVisible()
    // Audit finding 5: the old labels are gone.
    expect(card.queryByText('Visibility at month 12')).toBeNull()
    expect(card.queryByText('Extra AI exposure')).toBeNull()
    // Audit finding 4: both dollar figures are entered, so the headline is the commercial value (Summary!B26), under the
    // name and the line the 2026-12-16 new business call asked for.
    expect(card.getByText('Incremental modeled value')).toBeVisible()
    expect(card.getByText("Added value on top of today's visibility, using the entered LTV.")).toBeVisible()
    const caveat = card.getByText('Modeled value at stake, not guaranteed traffic, customers, or revenue.')
    expect(card.getByTestId('chart').compareDocumentPosition(caveat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Brief p.5 (Model logic and interpretation to preserve): the two lines sit right after the caveat.
    const note = card.getByText('Current visibility is a one-time Peec snapshot, not a trend. Profound demand is directional and topic-level, not exact volume for each prompt.')
    expect(caveat.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('the three KPI cards carry the mockup labels, with missing demand counted apart from measured zeros', () => {
    show()
    const kpis = within(screen.getByRole('region', { name: 'Key figures' }))
    for (const label of ['Current AI visibility', 'Monthly AI demand', 'Demand coverage']) expect(kpis.getByText(label)).toBeVisible()
    for (const old of ['Visibility today', 'Questions with demand']) expect(kpis.queryByText(old)).toBeNull()
    // Audit finding 5: Demand coverage is a percent (Summary!B9), the same value the summary stores.
    expect(kpis.getByText(buildReport(SAMPLE_SOURCE, null, MODEL.config.rates).summary[2].value)).toBeVisible()
    expect(kpis.getByText(COVERAGE)).toBeVisible()
    expect(kpis.getByText('20 AI questions, Peec')).toBeVisible()
    const demand = allocateDemand(SAMPLE_SOURCE.groups, MODEL.config.rates)
    expect([demand.positivePrompts, demand.zeroPrompts, demand.totalPrompts]).toEqual([20, 0, 20])
    // Audit finding 3: the count, never "unknown".
    expect(kpis.getByText('20 of 20 questions')).toBeVisible()
    expect(screen.queryByText(/unknown/)).toBeNull()
    cleanup()
    // p1 has demand and p2 has no match: 1 missing.
    render(<StepResults draft={pitchDraft()} model={MODEL} />)
    expect(within(screen.getByRole('region', { name: 'Key figures' })).getByText('1 of 2 questions, 1 missing')).toBeVisible()
    expect(screen.queryByText(/unknown/)).toBeNull()
  })

  test('item B4: when a question has no Peec reading, both cards count against the same total and say which questions they mean', () => {
    // p2 has no visibility reading, so Summary!B8 averages p1 alone, while coverage counts both questions (allocateDemand, model.ts).
    const partial = evidenceSchema.parse({
      ...evidence(), observed: { promptCount: 1, zeroCount: 0, meanVisibility: 0.2, visibleChats: 5, totalChats: 20 },
      rows: evidence().rows.map((row) => (row.promptId === 'p2' ? { ...row, visibility: null } : row)),
    })
    render(<StepResults draft={pitchDraft({ evidence: partial })} model={MODEL} />)
    const kpis = within(screen.getByRole('region', { name: 'Key figures' }))
    expect(kpis.getByText('1 of 2 AI questions with a reading, Peec')).toBeVisible()
    expect(kpis.getByText('1 of 2 questions, 1 missing')).toBeVisible()
    expect(kpis.queryByText('1 AI questions, Peec')).toBeNull()
    // No math change: the card still shows the average of the observed prompt.
    expect(kpis.getByText('20%')).toBeVisible()
  })

  test('the chart draws with its line animation off', () => {
    show()
    expect(chart.props.length).toBeGreaterThan(0)
    expect(chart.props.every((p) => p.animate === false)).toBe(true)
  })

  test('the comparison marks the selected case', () => {
    show({ inputs: { ...INPUTS, scenario: 'High' } })
    const table = within(screen.getByRole('region', { name: 'Scenario comparison' }))
    expect(table.getByRole('columnheader', { name: 'High ◂' })).toBeVisible()
    expect(table.getByRole('columnheader', { name: 'Base' })).toBeVisible()
    // Audit finding 5: one label per figure, the same constants as the projection card.
    expect(table.getAllByRole('rowheader').map((h) => h.textContent)).toEqual([
      'Final target visibility', 'Incremental AI exposure', 'Modeled visits', 'Modeled customers', 'Incremental modeled value', 'Equivalent search value',
    ])
  })

  test('item B2 and B3: the topics table says it is an average month and directional, and carries the caveat', () => {
    show()
    const topics = within(screen.getByRole('region', { name: 'Topics with the most opportunity' }))
    expect(topics.getByText(TOPICS_NOTE)).toBeVisible()
    expect(topics.getByText(CAVEAT)).toBeVisible()
  })

  test('clarity round 2: dollars show whole dollars and customers and visits whole numbers, the entered LTV and CPC keep cents', () => {
    show()
    expect(projection().getByText('$1,739,347')).toBeVisible()
    const table = within(screen.getByRole('region', { name: 'Scenario comparison' }))
    const row = (name: string) => within(table.getByRole('rowheader', { name }).closest('tr')!).getAllByRole('cell').map((c) => c.textContent)
    expect(row('Incremental modeled value')).toEqual(['$869,674', '$1,739,347', '$2,609,021'])
    expect(row('Equivalent search value')).toEqual(['$45,772', '$91,545', '$137,317'])
    // Paul review fix 5: customers keep one decimal, as the sheet shows them (stored 3,478.69, 6,957.39, 10,436.08).
    expect(row('Modeled customers')).toEqual(['3,478.7', '6,957.4', '10,436.1'])
    expect(row('Modeled visits')).toEqual(['30,515', '61,030', '91,545'])
    expect(row('Final target visibility')).toEqual(['24.39%', '34.39%', '44.39%'])
    const topics = within(screen.getByRole('region', { name: 'Topics with the most opportunity' }))
    // Protein powder, the sample's top topic: 36,507.6 x 6.4% x 11.4% x $250 = $66,589.82, shown in whole dollars.
    expect(topics.getByText('$66,590')).toBeVisible()
    openPanel()
    const panel = within(screen.getByRole('region', { name: 'Assumptions and sources' }))
    expect(panel.getByText('$250.00')).toBeVisible()
    expect(panel.getByText('$1.50')).toBeVisible()
  })

  test('with no monthly demand the headline is Modeled visits, with no line under it', () => {
    const empty = evidence()
    show({ source: { kind: 'pitch', pitchId: 'or_now' }, token: 'a'.repeat(64), evidence: { ...empty, rows: empty.rows.map((r) => ({ ...r, profoundTerm: null, profoundVolume: null, matchStatus: null })) } })
    expect(projection().getByText('Modeled visits')).toBeVisible()
    expect(projection().queryByText('Incremental modeled value')).toBeNull()
    expect(projection().queryByText(/Added value on top/)).toBeNull()
  })

  test('item B3: the scenario comparison carries the caveat too', () => {
    show()
    expect(within(screen.getByRole('region', { name: 'Scenario comparison' })).getByText(CAVEAT)).toBeVisible()
  })

  test('the topics table has the six Topic View columns, and the sample has a row per demand group', () => {
    show()
    const topics = within(screen.getByRole('region', { name: 'Topics with the most opportunity' }))
    expect(topics.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(TOPIC_COLUMNS)
    expect(topics.getAllByRole('row')).toHaveLength(1 + SAMPLE_SOURCE.groups.length)
    expect(topics.getAllByRole('rowheader')[0]).toHaveTextContent('Protein powder')
    expect(topics.queryByRole('rowheader', { name: 'Uncategorized' })).toBeNull()
    // The sample has no visibility per group, so that column says so in every row; nothing else is missing (audit
    // finding 4: LTV is required on Results, so the value column has a number).
    expect(topics.getAllByText('Not available')).toHaveLength(SAMPLE_SOURCE.groups.length)
  })

  test('the panel starts closed, so the results read without it', () => {
    show()
    const region = screen.getByRole('region', { name: 'Assumptions and sources' })
    expect(within(region).getByRole('heading', { level: 2 })).toBeVisible()
    expect(region.querySelector('details')).not.toHaveAttribute('open')
    expect(within(region).getByText('Observed')).not.toBeVisible()
    // Both lines a reader must not miss sit under the chart, outside the panel (brief p.4, p.5).
    expect(projection().getByText(CAVEAT)).toBeVisible()
    expect(projection().getByText(/one-time Peec snapshot, not a trend/)).toBeVisible()
  })

  test('the panel has the three groups, the entered dollar figures, and the four sheet sources', () => {
    show()
    openPanel()
    const panel = within(screen.getByRole('region', { name: 'Assumptions and sources' }))
    for (const name of ['Observed', 'You entered', 'Fixed by the model']) expect(panel.getByRole('heading', { name })).toBeVisible()
    // Audit finding 4: LTV and CPC are required, so Results always has both.
    expect(panel.getByText('$250.00')).toBeVisible()
    expect(panel.getByText('$1.50')).toBeVisible()
    expect(panel.queryByText(NOT_ENTERED)).toBeNull()
    for (const source of SOURCES) expect(panel.getByText(source)).toBeVisible()
    expect(panel.getByText("How it's calculated")).toBeVisible()
    expect(panel.getByText(/Incremental modeled value uses the entered LTV\./)).toBeInTheDocument()
  })

  test('a sample draft says Sample data and shows no suggested label', () => {
    show()
    expect(screen.getByText('Sample data')).toBeVisible()
    expect(screen.queryByText(SUGGESTED)).toBeNull()
  })

  test('suggested matches show the label with a Check matches link that opens the table on Evidence, checked ones do not', () => {
    render(<StepResults draft={pitchDraft()} model={MODEL} />)
    expect(screen.getByText(SUGGESTED)).toBeVisible()
    // Issue map finding 12: the link asks Evidence to open its matches table, so there is no second button to find.
    expect(screen.getByRole('link', { name: 'Check matches' })).toHaveAttribute('href', `${PATH}/draft/${ID}?step=evidence&matches=1`)
    cleanup()
    render(<StepResults draft={pitchDraft({ evidence: evidence('checked') })} model={MODEL} />)
    expect(screen.queryByText(SUGGESTED)).toBeNull()
  })

  test('a pitch draft with no evidence shows no numbers and no Save, only the way back to Evidence', () => {
    show({ source: { kind: 'pitch', pitchId: 'or_now' } })
    expect(screen.queryByRole('button', { name: 'Save version' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Where visibility could go' })).toBeNull()
    expect(screen.queryByText(/%/)).toBeNull()
    expect(screen.getByRole('link', { name: 'Get evidence' })).toHaveAttribute('href', `${PATH}/draft/${ID}?step=evidence`)
  })
})

// Issue map finding 5 (2026-12-14): evidence over a day old let Tina walk to Results and only Save version said so. Results
// now says it at the top, the way Evidence does (step-evidence.tsx), and blocks nothing.
describe('issue map finding 5: evidence over a day old says so on Results', () => {
  const DAY_OLD = 'This evidence is more than a day old. Get it again.'
  const loadedHoursAgo = (hours: number) => pitchDraft({ evidence: { ...evidence(), loadedAt: new Date(Date.now() - hours * 3_600_000).toISOString() } })

  test('evidence loaded 25 hours ago shows the line with a Get evidence link, and the numbers and Save stay', async () => {
    render(<StepResults draft={loadedHoursAgo(25)} model={MODEL} />)
    const line = screen.getByText(DAY_OLD).closest('p') as HTMLElement
    expect(line).toBeVisible()
    expect(within(line).getByRole('link', { name: 'Get evidence' })).toHaveAttribute('href', `${PATH}/draft/${ID}?step=evidence`)
    // Nothing is blocked: the numbers are still worth showing.
    expect(screen.getByRole('region', { name: 'Key figures' })).toBeVisible()
    await waitFor(() => expect(saveButton()).toBeEnabled())
  })

  test('evidence whose load time cannot be read counts as old, as on Evidence and in the save action', () => {
    render(<StepResults draft={pitchDraft({ evidence: { ...evidence(), loadedAt: 'not a date' } })} model={MODEL} />)
    expect(screen.getByText(DAY_OLD)).toBeVisible()
  })

  test('evidence loaded 23 hours ago shows no line', () => {
    render(<StepResults draft={loadedHoursAgo(23)} model={MODEL} />)
    expect(screen.queryByText(DAY_OLD)).toBeNull()
    expect(screen.queryByRole('link', { name: 'Get evidence' })).toBeNull()
  })

  test('a sample draft shows no line', () => {
    show()
    expect(screen.queryByText(DAY_OLD)).toBeNull()
  })
})

test('Results flags an old Profound month and an old Peec window next to the figures; the sample says nothing', () => {
  const now = new Date()
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1)).toISOString().slice(0, 7)
  const old = evidenceSchema.parse({ ...evidence(), peec: { ...evidence().peec, startDate: '2020-01-01', endDate: '2020-01-31' }, profound: { ...evidence().profound, month } })
  render(<StepResults draft={pitchDraft({ evidence: old })} model={MODEL} />)
  expect(screen.getByText('Peec visibility is from January 31, 2020, more than 30 days ago.')).toBeVisible()
  expect(screen.getByText(/^Profound demand is for .+, and .+ is the newest full month\.$/)).toBeVisible()
  cleanup()
  show()
  expect(screen.queryByText(/more than 30 days ago|newest full month/)).toBeNull()
})

describe('the gate (spec 10)', () => {
  test('an error replaces the numbers with the missing line and keeps Save off', () => {
    gate.override = () => [{ code: 'caveat', severity: 'error', where: 'presentation.caveat' }, { code: 'panel_entry', severity: 'error', where: 'panel' }]
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    show()
    expect(screen.getByText('This result is missing caveat, panel_entry. Tell engineering.')).toBeVisible()
    expect(screen.queryByText('34.39%')).toBeNull()
    expect(screen.queryByTestId('chart')).toBeNull()
    expect(saveButton()).toBeDisabled()
    expect(errors.mock.calls.map((c) => c.join(' '))).toEqual(['[aeo-opportunity-model] result gate failed codes=caveat,panel_entry'])
    errors.mockRestore()
  })

  test('a warning alone blocks nothing', () => {
    gate.override = () => [{ code: 'coverage', severity: 'warning', where: 'evidence.coverage' }]
    show()
    expect(projection().getByText('34.39%')).toBeVisible()
    expect(saveButton()).toBeEnabled()
  })
})

describe('editing on Results (bug 3, Review Focus 3)', () => {
  test('clearing Base keeps the chart mounted with the last valid numbers, typing 25 updates them, and Save is off meanwhile', async () => {
    vi.useFakeTimers()
    show()
    fireEvent.click(projection().getByRole('button', { name: 'Edit' }))
    const base = projection().getByRole('textbox', { name: 'Base' })
    fireEvent.change(base, { target: { value: '' } })
    expect(base).toHaveAttribute('aria-invalid', 'true')
    // Item A: a cleared lift asks for it, as step 3 does.
    expect(projection().getByText('Enter the Base lift.')).toBeVisible()
    expect(projection().getByText(SHOWING_LAST_VALID)).toBeVisible()
    expect(projection().getByText('34.39%')).toBeVisible()
    expect(screen.getByTestId('chart')).toBeInTheDocument()
    expect(saveButton()).toBeDisabled()
    // Review Focus 3: a click on the disabled Save sends nothing.
    fireEvent.click(saveButton())
    await settle()
    expect(actions.saveOpportunityVersionAction).not.toHaveBeenCalled()

    fireEvent.change(base, { target: { value: '25' } })
    expect(projection().getByText('39.39%')).toBeVisible()
    expect(projection().queryByText(SHOWING_LAST_VALID)).toBeNull()
    expect(saveButton()).toBeEnabled()
    expect(chart.mounts).toBe(1)
    expect(chart.unmounts).toBe(0)
  })

  test('lifts edited here save through the queue as inputs, never a step', async () => {
    vi.useFakeTimers()
    show()
    fireEvent.click(projection().getByRole('button', { name: 'Edit' }))
    fireEvent.change(projection().getByRole('textbox', { name: 'High' }), { target: { value: '40' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(800) })
    expect(actions.updateDraftAction).toHaveBeenCalledTimes(1)
    const sent = actions.updateDraftAction.mock.calls[0][0]
    expect(sent).toEqual({ draftId: ID, revision: 3, inputs: { ...INPUTS, lifts: { ...INPUTS.lifts, High: '40' } } })
    expect(sent).not.toHaveProperty('step')
  })

  test('Low above Base shows the order line and keeps the last valid numbers', () => {
    show()
    fireEvent.click(projection().getByRole('button', { name: 'Edit' }))
    fireEvent.change(projection().getByRole('textbox', { name: 'Low' }), { target: { value: '25' } })
    expect(screen.getByText('Keep the lifts in Low ≤ Base ≤ High order.')).toBeVisible()
    expect(projection().getByText(SHOWING_LAST_VALID)).toBeVisible()
    expect(saveButton()).toBeDisabled()
  })

  test('switching the scenario updates the numbers and saves the scenario as inputs only', async () => {
    vi.useFakeTimers()
    show()
    fireEvent.click(projection().getByRole('radio', { name: 'High' }))
    expect(projection().getByText('44.39%')).toBeVisible()
    await act(async () => { await vi.advanceTimersByTimeAsync(800) })
    expect(actions.updateDraftAction).toHaveBeenCalledWith({ draftId: ID, revision: 3, inputs: { ...INPUTS, scenario: 'High' } })
  })
})

describe('Save version (spec 5.5, 9)', () => {
  test('flushes the queue, saves with the draft id and the fingerprint the server rebuilds, then opens the saved page', async () => {
    vi.stubGlobal('crypto', webcrypto)
    actions.saveOpportunityVersionAction.mockResolvedValue({ ok: true, id: SAVED })
    show()
    fireEvent.click(projection().getByRole('radio', { name: 'Low' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/saved/${SAVED}`))
    // The scenario change was written before the save went out.
    expect(actions.updateDraftAction.mock.invocationCallOrder[0]).toBeLessThan(actions.saveOpportunityVersionAction.mock.invocationCallOrder[0])
    const body = actions.saveOpportunityVersionAction.mock.calls[0][0]
    const inputs = { scenario: 'Low', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5 }
    expect(body).toMatchObject({ draftId: ID, modelId: BUILTIN_MODEL_ID, inputs, prospect: draft().prospect })
    // Paul review fix 2: the newest draft revision this tab knows, here the one the scenario write answered (3 + 1).
    expect(body.draftRevision).toBe(4)
    expect(body.previousVersionId).toBeUndefined()
    expect(body.evidence).toBeUndefined()
    const server = makePresentation(body.prospect, body.inputs, buildReport(SAMPLE_SOURCE, body.inputs, MODEL.config.rates), undefined, { id: BUILTIN_MODEL_ID, rates: MODEL.config.rates })
    expect(body.reviewed).toBe(await presentationFingerprint(server))
  })

  test('a live draft sends its evidence and token, and a new version of a saved opportunity names it by its run id', async () => {
    vi.stubGlobal('crypto', webcrypto)
    actions.saveOpportunityVersionAction.mockResolvedValue({ ok: true, id: SAVED })
    const live = pitchDraft({ runId: RUN })
    render(<StepResults draft={live} model={MODEL} />)
    fireEvent.click(saveButton())
    await waitFor(() => expect(push).toHaveBeenCalled())
    const body = actions.saveOpportunityVersionAction.mock.calls[0][0]
    expect(body).toMatchObject({ draftId: ID, draftRevision: live.revision, previousVersionId: RUN, token: 'a'.repeat(64), evidence: live.evidence })
    const rates = MODEL.config.rates
    const server = makePresentation(body.prospect, body.inputs, buildReport(liveReportSource(live.evidence!), body.inputs, rates), savedSource(live.evidence!, rates), { id: BUILTIN_MODEL_ID, rates })
    expect(body.reviewed).toBe(await presentationFingerprint(server))
  })

  test('a 24 month draft saves its length with the fingerprint the server rebuilds', async () => {
    vi.stubGlobal('crypto', webcrypto)
    actions.saveOpportunityVersionAction.mockResolvedValue({ ok: true, id: SAVED })
    const data = evidence('checked')
    show({ source: { kind: 'pitch', pitchId: 'or_now' }, evidence: data, token: 'a'.repeat(64), inputs: { ...INPUTS, horizonMonths: 24 } })
    fireEvent.click(saveButton())
    await waitFor(() => expect(actions.saveOpportunityVersionAction).toHaveBeenCalled())
    const body = actions.saveOpportunityVersionAction.mock.calls[0][0]
    const sent = { lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5, scenario: 'Base', horizonMonths: 24 } as const
    expect(body.inputs).toEqual(sent)
    const server = makePresentation(body.prospect, sent, buildReport(liveReportSource(data), sent, BUILTIN_CONFIG.rates), savedSource(data, BUILTIN_CONFIG.rates), { id: BUILTIN_MODEL_ID, rates: BUILTIN_CONFIG.rates })
    expect(server.report.months).toBe(24)
    expect(body.reviewed).toBe(await presentationFingerprint(server))
  })

  test('on rates accepted from the sheet it sends that model id and the fingerprint the server rebuilds on them', async () => {
    vi.stubGlobal('crypto', webcrypto)
    actions.saveOpportunityVersionAction.mockResolvedValue({ ok: true, id: SAVED })
    const rates = { ...MODEL.config.rates, visitRate: 0.07 }
    const sheet: ToolModel = { config: { ...MODEL.config, rates, lifts: { Low: 5, Base: 12.5, High: 25 } }, id: modelId(rates), notice: null, fallback: false }
    render(<StepResults draft={draft({ inputs: { ...INPUTS, lifts: { Low: '5', Base: '12.5', High: '25' } } })} model={sheet} />)
    // Item A: the lifts are the user's (brief p.2), so this draft carries them as typed.
    expect(projection().getByText('From 14.39% today. Lift: Low 5 · Base 12.5 · High 25 points')).toBeVisible()
    fireEvent.click(saveButton())
    await waitFor(() => expect(push).toHaveBeenCalled())
    const body = actions.saveOpportunityVersionAction.mock.calls[0][0]
    expect(body.modelId).toBe(sheet.id)
    expect(body.modelId).not.toBe(BUILTIN_MODEL_ID)
    expect(body.inputs.lifts).toEqual({ Low: 5, Base: 12.5, High: 25 })
    const server = makePresentation(body.prospect, body.inputs, buildReport(SAMPLE_SOURCE, body.inputs, rates), undefined, { id: modelId(rates), rates })
    expect(body.reviewed).toBe(await presentationFingerprint(server))
    expect(screen.getByText(/Modeled visits use the 7% AI recommendation visit rate/)).toBeInTheDocument()
  })

  test('item A: a draft on Results with blank lifts shows no numbers, asks for each lift, and keeps Save version off', () => {
    show({ inputs: { ...INPUTS, lifts: { Low: '', Base: '', High: '' } } })
    for (const name of ['Low', 'Base', 'High']) expect(projection().getByRole('textbox', { name })).toHaveValue('')
    for (const scenario of ['Low', 'Base', 'High']) expect(projection().getByText(`Enter the ${scenario} lift.`)).toBeVisible()
    expect(projection().queryByText('Enter 0 to 100.')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Key figures' })).toBeNull()
    expect(saveButton()).toBeDisabled()
  })

  test('a refusal shows the error and keeps everything on screen, and a second try reuses the request', async () => {
    vi.stubGlobal('crypto', webcrypto)
    actions.saveOpportunityVersionAction.mockResolvedValueOnce({ ok: false, error: 'This evidence is more than a day old. Get it again.' })
    show()
    fireEvent.click(saveButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('This evidence is more than a day old. Get it again.')
    expect(projection().getByText('34.39%')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Get evidence' })).toHaveAttribute('href', `${PATH}/draft/${ID}?step=evidence`)
    expect(push).not.toHaveBeenCalled()
    await waitFor(() => expect(saveButton()).toBeEnabled())
    actions.saveOpportunityVersionAction.mockResolvedValueOnce({ ok: true, id: SAVED })
    fireEvent.click(saveButton())
    await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/saved/${SAVED}`))
    const [first, second] = actions.saveOpportunityVersionAction.mock.calls.map((c) => c[0])
    expect(second.requestId).toBe(first.requestId)
  })

  test('a second click while saving sends one save', async () => {
    vi.stubGlobal('crypto', webcrypto)
    let answer: (value: unknown) => void = () => {}
    actions.saveOpportunityVersionAction.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    show()
    fireEvent.click(saveButton())
    fireEvent.click(saveButton())
    await waitFor(() => expect(actions.saveOpportunityVersionAction).toHaveBeenCalledTimes(1))
    await act(async () => { answer({ ok: true, id: SAVED }) })
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
    expect(actions.saveOpportunityVersionAction).toHaveBeenCalledTimes(1)
  })

  test('C1: a save that finds the draft deleted says so once, stops saving and opens nothing', async () => {
    vi.stubGlobal('crypto', webcrypto)
    actions.saveOpportunityVersionAction.mockResolvedValue({ ok: false, error: 'This draft was deleted. Start a new one from the hub.' })
    show()
    fireEvent.click(saveButton())
    expect(await screen.findByText('This draft was deleted. Start a new one from the hub.')).toBeVisible()
    expect(screen.getAllByText('This draft was deleted. Start a new one from the hub.')).toHaveLength(1)
    expect(screen.queryByText('Someone else changed this draft. Reload it.')).toBeNull()
    expect(saveButton()).toBeDisabled()
    expect(push).not.toHaveBeenCalled()
  })

  test('C1: an autosave that finds the draft deleted says so, not the conflict line', async () => {
    actions.updateDraftAction.mockResolvedValue({ ok: false, error: 'This draft was deleted. Start a new one from the hub.' })
    show()
    fireEvent.click(projection().getByRole('radio', { name: 'High' }))
    // The 800 ms debounce runs on real timers here.
    expect(await screen.findByText('This draft was deleted. Start a new one from the hub.', undefined, { timeout: 3000 })).toBeVisible()
    expect(screen.queryByText('Someone else changed this draft. Reload it.')).toBeNull()
    expect(saveButton()).toBeDisabled()
  })

  test('a draft conflict on the flush stops the save and says so', async () => {
    vi.stubGlobal('crypto', webcrypto)
    actions.updateDraftAction.mockResolvedValue({ ok: false, error: 'conflict' })
    show()
    fireEvent.click(projection().getByRole('radio', { name: 'High' }))
    fireEvent.click(saveButton())
    expect(await screen.findByText('Someone else changed this draft. Reload it.')).toBeVisible()
    expect(actions.saveOpportunityVersionAction).not.toHaveBeenCalled()
  })
})

// ---- R26: Results rendered from an older row than this tab wrote (final review I1) ----

test('R26: Results on an older row than this tab knows is held, refreshed once, and starts again from the newer row', async () => {
  // An Assumptions save answered 5 after this page was rendered from revision 3.
  recordDraftRevision(ID, 5)
  const view = show()
  await act(async () => { await Promise.resolve() })
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(saveButton()).toBeDisabled()
  fireEvent.click(projection().getByRole('radio', { name: 'High' }))
  expect(projection().getByRole('radio', { name: 'Base' })).toBeChecked()
  expect(actions.updateDraftAction).not.toHaveBeenCalled()
  view.rerender(<StepResults draft={draft({ revision: 5, inputs: { ...INPUTS, scenario: 'High' } })} model={MODEL} />)
  expect(projection().getByRole('radio', { name: 'High' })).toBeChecked()
  expect(saveButton()).toBeEnabled()
  expect(refresh).toHaveBeenCalledTimes(1)
})

test('R29: Results held for a newer row says it is loading the latest changes, in place of an empty error', async () => {
  recordDraftRevision(ID, 5)
  const view = show()
  await act(async () => { await Promise.resolve() })
  expect(screen.getByText('Loading your latest changes.')).toBeVisible()
  view.rerender(<StepResults draft={draft({ revision: 5 })} model={MODEL} />)
  expect(screen.queryByText('Loading your latest changes.')).toBeNull()
})

// ---- Forecast length (docs/superpowers/specs/2026-12-15-aeo-opportunity-horizon-market-design.md) ----

describe('forecast length', () => {
  const firstHead = () => within(screen.getByRole('region', { name: 'Scenario comparison' })).getAllByRole('columnheader')[0]
  const points = () => chart.props.at(-1)!.data as { month: string }[]
  const panel = () => within(screen.getByRole('region', { name: 'Assumptions and sources' }))

  test('24 months: the chart, the column, the topics note and the panel all say 24', () => {
    show({ inputs: { ...INPUTS, horizonMonths: 24 } })
    openPanel()
    expect(points()).toHaveLength(25)
    expect(points().at(-1)?.month).toBe('M24')
    expect(firstHead()).toHaveTextContent('24 months')
    expect(screen.getByText('Directional, to rank topics, not a replacement for the 24-month totals. Each figure is an average month of the Base case, so the rows do not add up to those totals.')).toBeVisible()
    expect(panel().getByText('Forecast length')).toBeVisible()
    expect(panel().getByText('24 months')).toBeVisible()
    expect(document.body.textContent).not.toMatch(/12[- ]month|month 12/)
  })

  test('12 months reads as it did, with no new line', () => {
    show()
    expect(points()).toHaveLength(13)
    expect(firstHead()).toHaveTextContent('12 months')
    expect(screen.getByText(TOPICS_NOTE)).toBeVisible()
    expect(screen.queryByText('Forecast length')).toBeNull()
  })

  test('picking another scenario keeps the length', async () => {
    vi.useFakeTimers()
    show({ inputs: { ...INPUTS, horizonMonths: 24 } })
    fireEvent.click(screen.getByRole('radio', { name: 'High' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(800) })
    expect(actions.updateDraftAction.mock.calls[0][0].inputs).toEqual({ ...INPUTS, scenario: 'High', horizonMonths: 24 })
    expect(points()).toHaveLength(25)
  })
})

// ---- Dollars outside the U.S. (Paul, PR 803 review) ----

test.each([['GB', 'UK'], ['CA', 'CAN']] as const)('a %s pitch says its dollars are U.S. dollars beside the projection, the comparison and the topics', (market, region) => {
  const ev = evidence('checked')
  show({ ...pitchDraft({ evidence: { ...ev, profound: { ...ev.profound, region } } }), prospect: { ...draft().prospect, market } })
  const line = `${CAVEAT} Dollar figures are in U.S. dollars.`
  for (const name of ['Where visibility could go', 'Scenario comparison', 'Topics with the most opportunity']) expect(within(screen.getByRole('region', { name })).getByText(line)).toBeVisible()
  expect(saveButton()).toBeEnabled()
})

test('a U.S. pitch and the sample say nothing about the currency', () => {
  for (const over of [pitchDraft({ evidence: evidence('checked') }), draft()]) {
    const { container } = show(over)
      expect(container).not.toHaveTextContent('U.S. dollars')
    cleanup()
  }
})
