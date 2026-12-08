import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { evidenceSchema, liveReportSource, type Evidence } from '@/lib/aeo-opportunity-model/evidence'
import { buildReport, makePresentation, presentationFingerprint, savedSource } from '@/lib/aeo-opportunity-model/presentation'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID } from '@/lib/aeo-opportunity-model/sheet/config'
import { modelId } from '@/lib/aeo-opportunity-model/sheet/model-id'
import { OpportunityModelPreview } from './preview'

vi.mock('@/components/charts/line-chart', () => ({ LineChart: () => <div /> }))
const actions = vi.hoisted(() => ({
  push: vi.fn(), save: vi.fn(), mark: vi.fn(), list: vi.fn(), open: vi.fn(), prompts: vi.fn(), saveMatches: vi.fn(), load: vi.fn(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: actions.push }) }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({
  saveOpportunityVersionAction: actions.save,
  markOpportunityPresentedAction: actions.mark,
  listPitchesAction: actions.list,
  openPitchAction: actions.open,
  readPromptsAction: actions.prompts,
  saveMatchesAction: actions.saveMatches,
  loadOpportunityEvidenceAction: actions.load,
}))

const BUILTIN_MODEL = { config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, fallback: false }
const PROMPT_ONE = 'Which protein powder is best for runners?'
const PROMPT_TWO = 'Are electrolyte drinks worth it?'
const scope = { startDate: '2026-11-01', endDate: '2026-11-30', channelIds: ['ch-1'], profoundMonth: '2026-11' }
const pitch = { id: 'p1', name: 'Acme pitch', brand: { name: 'Acme', domains: ['acme.example'] }, channels: [{ id: 'ch-1', description: 'ChatGPT' }] }
const setup = {
  projectId: 'p1', scope, revision: 3, updatedBy: 'staff@avenuez.com', updatedAt: '2026-12-07T15:00:00.000Z',
  matches: [{ promptId: 'pr1', profoundTerm: 'protein powder', ahrefsKeyword: null }],
}

function liveEvidence(meanVisibility = 0.25): Evidence {
  return evidenceSchema.parse({
    version: 1, pitch: { id: 'p1', name: 'Acme pitch' }, brandName: 'Acme', setupRevision: 3, loadedAt: new Date().toISOString(),
    peec: { startDate: '2026-11-01', endDate: '2026-11-30', engines: ['ChatGPT'] },
    profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
    ahrefs: { retrievedAt: null, units: null, requests: [] },
    observed: { promptCount: 2, zeroCount: 1, meanVisibility, visibleChats: 5, totalChats: 20 },
    rows: [
      { promptId: 'pr1', topic: 'Protein', visibility: 0.5, profoundTerm: 'protein powder', profoundVolume: 1000, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false },
      { promptId: 'pr2', topic: null, visibility: 0, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false },
    ],
  })
}
const loaded = (evidence = liveEvidence()) => ({
  ok: true, evidence, token: 'a'.repeat(64), promptText: { pr1: PROMPT_ONE, pr2: PROMPT_TWO }, droppedMatches: 0,
})

beforeEach(() => {
  actions.list.mockResolvedValue({ ok: true, pitches: [{ id: 'p1', name: 'Acme pitch' }] })
  actions.open.mockResolvedValue({ ok: true, pitch, setup })
  actions.prompts.mockResolvedValue({ ok: true, rows: [
    { promptId: 'pr1', text: PROMPT_ONE, topic: 'Protein', visibility: 0.5 },
    { promptId: 'pr2', text: PROMPT_TWO, topic: null, visibility: null },
  ] })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

async function pickPitch(model = BUILTIN_MODEL) {
  render(<OpportunityModelPreview model={model} />)
  await screen.findByRole('option', { name: 'Acme pitch' })
  fireEvent.change(screen.getByRole('combobox', { name: 'Evidence source' }), { target: { value: 'p1' } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Load evidence' })).toBeEnabled())
}

async function loadOnce() {
  actions.load.mockResolvedValueOnce(loaded())
  fireEvent.click(screen.getByRole('button', { name: 'Load evidence' }))
  await screen.findByText('Staff screenshare preview · Live evidence')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save version' })).toBeEnabled())
}

it('lists the sample first, keeps the sample usable when the pitch list fails, and shows the Peec message', async () => {
  actions.list.mockResolvedValue({ ok: false, error: 'Peec took too long. Try again.' })
  render(<OpportunityModelPreview model={BUILTIN_MODEL} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Peec took too long. Try again.')
  const select = screen.getByRole('combobox', { name: 'Evidence source' })
  expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['Sample: Sports nutrition example'])
  expect(screen.getByText('Staff screenshare preview · Verified sample evidence')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Save version' })).toBeEnabled()
})

it('prefills the prospect from the pitch, leaving a domain that fails the check blank', async () => {
  actions.open.mockResolvedValue({ ok: true, pitch: { ...pitch, brand: { name: 'Acme', domains: ['bad domain'] } }, setup })
  await pickPitch()
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Brand name' })).toHaveValue('Acme'))
  expect(screen.getByRole('textbox', { name: 'Domain' })).toHaveValue('')
  expect(screen.getByText('Load evidence to see results.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Save version' })).toBeDisabled()
})

it('takes the scope from the setup, or the default scope when there is none', async () => {
  actions.open.mockResolvedValue({ ok: true, pitch, setup: null })
  render(<OpportunityModelPreview model={BUILTIN_MODEL} />)
  await screen.findByRole('option', { name: 'Acme pitch' })
  fireEvent.change(screen.getByRole('combobox', { name: 'Evidence source' }), { target: { value: 'p1' } })
  await screen.findByRole('checkbox', { name: 'ChatGPT' })
  expect(screen.getByRole('checkbox', { name: 'ChatGPT' })).toBeChecked()
  expect(screen.getByLabelText('Peec start date')).not.toHaveValue('')
  expect(screen.getByRole('button', { name: 'Load evidence' })).toBeDisabled()
})

it('disables Load while there are unsaved match edits, and saves the matches', async () => {
  await pickPitch()
  fireEvent.click(screen.getByRole('button', { name: 'Edit matches' }))
  const table = await screen.findByRole('table', { name: 'Prompt matches' })
  expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Prompt', 'Topic', 'Visibility', 'Profound term', 'Ahrefs keyword'])
  expect(within(table).getByRole('textbox', { name: `Profound term ${PROMPT_ONE}` })).toHaveValue('protein powder')
  expect(actions.prompts).toHaveBeenCalledWith({ projectId: 'p1', scope })

  const term = within(table).getByRole('textbox', { name: `Profound term ${PROMPT_TWO}` })
  fireEvent.change(term, { target: { value: 'electrolyte drinks' } })
  expect(screen.getByRole('button', { name: 'Load evidence' })).toBeDisabled()

  actions.saveMatches.mockImplementation(async (request: { matches: unknown[] }) => ({ ok: true, revision: 4, dropped: 0, matches: request.matches }))
  fireEvent.click(screen.getByRole('button', { name: 'Save matches' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Load evidence' })).toBeEnabled())
  expect(actions.saveMatches).toHaveBeenCalledWith({
    projectId: 'p1', expectedRevision: 3, scope,
    matches: [
      { promptId: 'pr1', profoundTerm: 'protein powder', ahrefsKeyword: null },
      { promptId: 'pr2', profoundTerm: 'electrolyte drinks', ahrefsKeyword: null },
    ],
  })
  expect(JSON.stringify(actions.saveMatches.mock.calls)).not.toContain(PROMPT_ONE)
})

it('shows the matches the server kept, not a guess from the rows on screen', async () => {
  await pickPitch()
  fireEvent.click(screen.getByRole('button', { name: 'Edit matches' }))
  const table = await screen.findByRole('table', { name: 'Prompt matches' })
  fireEvent.change(within(table).getByRole('textbox', { name: `Profound term ${PROMPT_TWO}` }), { target: { value: 'electrolyte drinks' } })
  // Between the two Peec reads pr2 dropped out, so the server kept pr1 only.
  actions.saveMatches.mockResolvedValue({ ok: true, revision: 4, dropped: 1, matches: [{ promptId: 'pr1', profoundTerm: 'protein powder', ahrefsKeyword: null }] })
  fireEvent.click(screen.getByRole('button', { name: 'Save matches' }))
  expect(await screen.findByText('1 saved match belongs to prompts no longer in this pitch.')).toBeVisible()
  expect(within(table).getByRole('textbox', { name: `Profound term ${PROMPT_TWO}` })).toHaveValue('')
  expect(within(table).getByRole('textbox', { name: `Profound term ${PROMPT_ONE}` })).toHaveValue('protein powder')
  expect(screen.getByRole('button', { name: 'Load evidence' })).toBeEnabled()
})

it('refuses an Ahrefs-only row before calling the action', async () => {
  await pickPitch()
  fireEvent.click(screen.getByRole('button', { name: 'Edit matches' }))
  const table = await screen.findByRole('table', { name: 'Prompt matches' })
  fireEvent.change(within(table).getByRole('textbox', { name: `Ahrefs keyword ${PROMPT_TWO}` }), { target: { value: 'electrolytes' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save matches' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Add a Profound term, or remove the Ahrefs keyword.')
  expect(actions.saveMatches).not.toHaveBeenCalled()
})

it('calls the load action once for two quick clicks', async () => {
  await pickPitch()
  let finish: (value: unknown) => void = () => {}
  actions.load.mockReturnValue(new Promise((resolve) => { finish = resolve }))
  const load = screen.getByRole('button', { name: 'Load evidence' })
  act(() => {
    load.click()
    load.click()
  })
  expect(actions.load).toHaveBeenCalledTimes(1)
  expect(actions.load).toHaveBeenCalledWith({ projectId: 'p1', revision: 3 })
  expect(load).toBeDisabled()
  await act(async () => finish(loaded()))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Load evidence' })).toBeEnabled())
})

it('marks the evidence out of date after a scope edit and disables Save version', async () => {
  await pickPitch()
  await loadOnce()
  expect(screen.getByText('25%')).toBeVisible()
  fireEvent.change(screen.getByLabelText('Peec start date'), { target: { value: '2026-11-02' } })
  expect(screen.getByText('The loaded evidence is out of date. Save the matches and load it again.')).toBeVisible()
  expect(screen.getByText('Load evidence to see results.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Save version' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Load evidence' })).toBeDisabled()
})

it('keeps the earlier evidence on screen when a later load fails', async () => {
  await pickPitch()
  await loadOnce()
  actions.load.mockResolvedValueOnce({ ok: false, error: 'Profound took too long. Try again.' })
  fireEvent.click(screen.getByRole('button', { name: 'Load evidence' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Profound took too long. Try again.')
  expect(screen.getByText('25%')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Save version' })).toBeEnabled()
})

const sheetRates = { ...MODEL_RATES, visitRate: 0.07 }
const SHEET_MODEL = { config: { ...BUILTIN_CONFIG, rates: sheetRates }, id: modelId(sheetRates), notice: null, fallback: false }

it.each([['built-in', BUILTIN_MODEL], ['accepted', SHEET_MODEL]])('saves a live version with the evidence and token, and the fingerprint the server rebuilds, on the %s rates', async (_name, model) => {
  vi.stubGlobal('crypto', webcrypto)
  const id = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
  actions.save.mockResolvedValue({ ok: true, id })
  await pickPitch(model)
  await loadOnce()
  fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Acme meeting' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save version' }))
  await waitFor(() => expect(actions.push).toHaveBeenCalledWith(`/tools/new-business/aeo-opportunity-model/saved/${id}`))
  const body = actions.save.mock.calls[0][0]
  const evidence = liveEvidence()
  expect(body.evidence).toEqual({ ...evidence, loadedAt: body.evidence.loadedAt })
  expect(body.token).toBe('a'.repeat(64))
  expect(body).not.toHaveProperty('promptText')
  expect(JSON.stringify(body)).not.toContain(PROMPT_ONE)
  const prospect = { project: 'Acme meeting', brand: 'Acme', domain: 'acme.example', market: 'US' } as const
  const rates = model.config.rates
  expect(body.modelId).toBe(modelId(rates))
  const server = makePresentation(prospect, body.inputs, buildReport(liveReportSource(body.evidence), body.inputs, rates), savedSource(body.evidence, rates), { id: modelId(rates), rates })
  expect(body.reviewed).toBe(await presentationFingerprint(server))
})

it('reopens a live version on its pitch with Save disabled until a load', async () => {
  const inputs = { scenario: 'High', lifts: { Low: 5, Base: 15, High: 25 }, lifetimeRevenue: null, costPerClick: null } as const
  const prospect = { project: 'Earlier walkthrough', brand: 'Example', domain: 'example.test', market: 'US' } as const
  render(<OpportunityModelPreview model={BUILTIN_MODEL} previous={{ id: 'v1', prospect, inputs, source: { pitchId: 'p1' }, modelId: BUILTIN_MODEL_ID }} />)
  expect(screen.getByText('Load evidence to see results.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Save version' })).toBeDisabled()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Load evidence' })).toBeEnabled())
  expect(screen.getByRole('combobox', { name: 'Evidence source' })).toBeDisabled()
  expect(actions.list).not.toHaveBeenCalled()
  expect(screen.getByRole('textbox', { name: 'Brand name' })).toHaveValue('Example')
  expect(screen.getByRole('button', { name: 'Save version' })).toBeDisabled()
  await loadOnce()
})

it('keeps the prospect and assumptions and Save disabled when the locked pitch fails to open', async () => {
  actions.open.mockResolvedValue({ ok: false, error: "That Peec scope isn't valid for this pitch. Check the dates, engines and terms." })
  const inputs = { scenario: 'High', lifts: { Low: 5, Base: 15, High: 25 }, lifetimeRevenue: null, costPerClick: null } as const
  const prospect = { project: 'Earlier walkthrough', brand: 'Example', domain: 'example.test', market: 'US' } as const
  render(<OpportunityModelPreview model={BUILTIN_MODEL} previous={{ id: 'v1', prospect, inputs, source: { pitchId: 'p1' }, modelId: BUILTIN_MODEL_ID }} />)
  expect(await screen.findByRole('alert')).toHaveTextContent("That Peec scope isn't valid for this pitch. Check the dates, engines and terms.")
  expect(actions.open).toHaveBeenCalledWith('p1')
  expect(screen.getByRole('combobox', { name: 'Evidence source' })).toBeDisabled()
  expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveValue('Earlier walkthrough')
  expect(screen.getByRole('textbox', { name: 'Base' })).toHaveValue('15')
  expect(screen.getByRole('button', { name: 'Save version' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Load evidence' })).toBeNull()
})

it('locks a version 1 reopen to the sample', () => {
  const inputs = { scenario: 'Base', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null } as const
  const prospect = { project: 'Earlier walkthrough', brand: 'Example', domain: 'example.test', market: 'US' } as const
  render(<OpportunityModelPreview model={BUILTIN_MODEL} previous={{ id: 'v1', prospect, inputs, source: 'sample', modelId: BUILTIN_MODEL_ID }} />)
  expect(screen.getByRole('combobox', { name: 'Evidence source' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Save version' })).toBeEnabled()
  expect(actions.list).not.toHaveBeenCalled()
})

const promptRows = { ok: true, rows: [
  { promptId: 'pr1', text: PROMPT_ONE, topic: 'Protein', visibility: 0.5 },
  { promptId: 'pr2', text: PROMPT_TWO, topic: null, visibility: null },
] }

it('disables the scope while the prompts are read, and drops a read whose scope changed', async () => {
  await pickPitch()
  let finish: (value: unknown) => void = () => {}
  actions.prompts.mockReturnValue(new Promise((resolve) => { finish = resolve }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit matches' }))
  await screen.findByText('Reading the prompts from Peec.')
  for (const label of ['Peec start date', 'Peec end date', 'Profound month']) expect(screen.getByLabelText(label)).toBeDisabled()
  expect(screen.getByRole('checkbox', { name: 'ChatGPT' })).toBeDisabled()
  // A change that still reaches the scope (the field is disabled, but nothing else stops a change event) makes the read stale.
  fireEvent.change(screen.getByLabelText('Peec start date'), { target: { value: '2026-11-02' } })
  await act(async () => finish(promptRows))
  expect(screen.queryByText('Reading the prompts from Peec.')).toBeNull()
  expect(screen.queryByRole('table', { name: 'Prompt matches' })).toBeNull()
  expect(screen.queryByText(PROMPT_ONE)).toBeNull()
  expect(screen.getByLabelText('Peec start date')).toBeEnabled()
})

it('disables the scope, engines and terms while the matches save', async () => {
  await pickPitch()
  fireEvent.click(screen.getByRole('button', { name: 'Edit matches' }))
  const table = await screen.findByRole('table', { name: 'Prompt matches' })
  fireEvent.change(within(table).getByRole('textbox', { name: `Profound term ${PROMPT_TWO}` }), { target: { value: 'electrolyte drinks' } })
  let finish: (value: unknown) => void = () => {}
  actions.saveMatches.mockReturnValue(new Promise((resolve) => { finish = resolve }))
  fireEvent.click(screen.getByRole('button', { name: 'Save matches' }))
  for (const label of ['Peec start date', 'Peec end date', 'Profound month']) expect(screen.getByLabelText(label)).toBeDisabled()
  expect(screen.getByRole('checkbox', { name: 'ChatGPT' })).toBeDisabled()
  const terms = within(table).getAllByRole('textbox')
  expect(terms).toHaveLength(4)
  for (const input of terms) expect(input).toBeDisabled()
  await act(async () => finish({ ok: true, revision: 4, dropped: 0, matches: [
    { promptId: 'pr1', profoundTerm: 'protein powder', ahrefsKeyword: null },
    { promptId: 'pr2', profoundTerm: 'electrolyte drinks', ahrefsKeyword: null },
  ] }))
  expect(screen.getByLabelText('Peec start date')).toBeEnabled()
  for (const input of within(table).getAllByRole('textbox')) expect(input).toBeEnabled()
})

it('names Edit matches until the matches are on screen, then Save matches', async () => {
  actions.open.mockResolvedValue({ ok: true, pitch, setup: null })
  render(<OpportunityModelPreview model={BUILTIN_MODEL} />)
  await screen.findByRole('option', { name: 'Acme pitch' })
  fireEvent.change(screen.getByRole('combobox', { name: 'Evidence source' }), { target: { value: 'p1' } })
  expect(await screen.findByText('Edit and save the matches for this scope before loading evidence.')).toBeVisible()
  expect(screen.queryByText('Save the matches for this scope before loading evidence.')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Edit matches' }))
  await screen.findByRole('table', { name: 'Prompt matches' })
  expect(screen.getByText('Save the matches for this scope before loading evidence.')).toBeVisible()
  expect(screen.queryByText('Edit and save the matches for this scope before loading evidence.')).toBeNull()
})

it('asks only for a load when a reload brought newer saved matches and nothing is unsaved', async () => {
  await pickPitch()
  await loadOnce()
  actions.load.mockResolvedValueOnce({ ok: false, error: 'These matches changed. Reload them.' })
  fireEvent.click(screen.getByRole('button', { name: 'Load evidence' }))
  await screen.findByRole('button', { name: 'Reload matches' })
  actions.open.mockResolvedValue({ ok: true, pitch, setup: { ...setup, revision: 4 } })
  fireEvent.click(screen.getByRole('button', { name: 'Reload matches' }))
  expect(await screen.findByText('The loaded evidence is out of date. Load it again.')).toBeVisible()
  expect(screen.queryByText('The loaded evidence is out of date. Save the matches and load it again.')).toBeNull()
  expect(screen.queryByText(/before loading evidence\.$/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Load evidence' })).toBeEnabled()
  // The step reports to the preview in an effect, so Save turns off one tick after the stale line renders.
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save version' })).toBeDisabled())
})

it('checks no engine and asks for at most 20 when the pitch has 21', async () => {
  const channels = Array.from({ length: 21 }, (_, i) => ({ id: `ch-${i}`, description: `Engine ${i}` }))
  actions.open.mockResolvedValue({ ok: true, pitch: { ...pitch, channels }, setup: null })
  render(<OpportunityModelPreview model={BUILTIN_MODEL} />)
  await screen.findByRole('option', { name: 'Acme pitch' })
  fireEvent.change(screen.getByRole('combobox', { name: 'Evidence source' }), { target: { value: 'p1' } })
  await screen.findByRole('checkbox', { name: 'Engine 20' })
  expect(screen.getAllByRole('checkbox')).toHaveLength(21)
  for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked()
  expect(screen.getByText('Pick up to 20 engines.')).toBeVisible()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Engine 3' }))
  expect(screen.queryByText('Pick up to 20 engines.')).toBeNull()
})

it('clears only the prospect fields the pitch filled in when the source goes back to the sample', async () => {
  await pickPitch()
  const brand = screen.getByRole('textbox', { name: 'Brand name' })
  const domain = screen.getByRole('textbox', { name: 'Domain' })
  await waitFor(() => expect(brand).toHaveValue('Acme'))
  expect(domain).toHaveValue('acme.example')
  fireEvent.change(brand, { target: { value: 'Acme Corp' } })
  const source = screen.getByRole('combobox', { name: 'Evidence source' })
  fireEvent.change(source, { target: { value: '' } })
  await waitFor(() => expect(domain).toHaveValue(''))
  expect(brand).toHaveValue('Acme Corp')

  fireEvent.change(source, { target: { value: 'p1' } })
  await waitFor(() => expect(brand).toHaveValue('Acme'))
  fireEvent.change(source, { target: { value: '' } })
  await waitFor(() => expect(brand).toHaveValue(''))
  expect(domain).toHaveValue('')
})

it('announces the pitch opening and labels the loaded prompts table', async () => {
  let finish: (value: unknown) => void = () => {}
  actions.open.mockReturnValue(new Promise((resolve) => { finish = resolve }))
  render(<OpportunityModelPreview model={BUILTIN_MODEL} />)
  await screen.findByRole('option', { name: 'Acme pitch' })
  fireEvent.change(screen.getByRole('combobox', { name: 'Evidence source' }), { target: { value: 'p1' } })
  expect(screen.getByText('Opening the pitch.')).toHaveAttribute('role', 'status')
  await act(async () => finish({ ok: true, pitch, setup }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Load evidence' })).toBeEnabled())
  await loadOnce()
  expect(screen.getByRole('table', { name: 'Loaded prompts', hidden: true })).toBeInTheDocument()
})
