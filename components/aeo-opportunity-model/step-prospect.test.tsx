import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Draft } from '@/lib/aeo-opportunity-model/drafts-store'
import { StepProspect } from './step-prospect'

const { push, actions } = vi.hoisted(() => ({
  push: vi.fn(),
  actions: { listPitchesAction: vi.fn(), openPitchAction: vi.fn(), createDraftAction: vi.fn(), updateDraftAction: vi.fn() },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/app/actions/aeo-opportunity-model', () => actions)

const PATH = '/tools/new-business/aeo-opportunity-model'
const ID = '99999999-8888-4777-8666-555555555555'
const NEW_ID = '11111111-2222-4333-8444-555555555555'
const PITCHES = [{ id: 'or_now', name: 'Now Sports' }, { id: 'or_show', name: 'Now Showing Co' }, { id: 'or_acme', name: 'Acme' }]
const opened = (over: { name?: string; brand?: string; domains?: string[] } = {}) => ({
  ok: true,
  pitch: { id: 'or_now', name: over.name ?? 'Now Sports', brand: { name: over.brand ?? 'Now Sports Brand', domains: over.domains ?? ['https://nowsports.com/shop', 'nowsports.com', 'other.com'] }, channels: [] },
  setup: null,
})
const draft = (over: Partial<Draft> = {}): Draft => ({
  id: ID, runId: null, source: { kind: 'pitch', pitchId: 'or_now' },
  prospect: { project: 'Now Sports', brand: 'Now Sports', domain: 'nowsports.com', market: 'US' }, step: 'prospect',
  inputs: { lifts: { Low: '', Base: '', High: '' }, lifetimeRevenue: '', costPerClick: '', scenario: 'Base' },
  evidence: null, token: null, revision: 3, updatedAt: '2026-12-08T16:02:00.000Z', updatedBy: 'tina@avenuez.com', ...over,
})
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } })
const continueButton = () => screen.getByRole('button', { name: 'Continue' })

beforeEach(() => {
  actions.listPitchesAction.mockResolvedValue({ ok: true, pitches: PITCHES })
  actions.openPitchAction.mockResolvedValue(opened())
  actions.createDraftAction.mockResolvedValue({ ok: true, draftId: NEW_ID, revision: 1 })
  actions.updateDraftAction.mockResolvedValue({ ok: true, revision: 4 })
})
afterEach(() => { cleanup(); vi.resetAllMocks() })

async function pickNowSports() {
  fireEvent.change(screen.getByRole('searchbox', { name: 'Which prospect?' }), { target: { value: 'now sp' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Now Sports' }))
  await waitFor(() => expect(field('Brand').value).toBe('Now Sports Brand'))
}

// ---- a new opportunity (…/new) ----

test('lists the finished pitches by name, and the search box narrows them', async () => {
  render(<StepProspect draft={null} />)
  expect(screen.getByRole('heading', { name: 'Which prospect?' })).toBeVisible()
  expect(screen.getByText("Only finished pitches show here. Can't find it? The pitch may still be running, or ask an admin.")).toBeVisible()
  expect(await screen.findByRole('button', { name: 'Acme' })).toBeVisible()
  fireEvent.change(screen.getByRole('searchbox', { name: 'Which prospect?' }), { target: { value: 'NOW s' } })
  expect(screen.getByRole('button', { name: 'Now Sports' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Now Showing Co' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Acme' })).toBeNull()
})

test('a pitch list failure shows the action error', async () => {
  actions.listPitchesAction.mockResolvedValue({ ok: false, error: 'Peec is unavailable.' })
  render(<StepProspect draft={null} />)
  expect(await screen.findByText('Peec is unavailable.')).toBeVisible()
})

test('picking a pitch fills the project with its name, and the brand and first usable domain (preview.tsx rule)', async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  expect(actions.openPitchAction).toHaveBeenCalledWith('or_now')
  expect(field('Project name').value).toBe('Now Sports')
  // The first domain is a URL with a path, which prospectSchema refuses, so the second is used.
  expect(field('Domain').value).toBe('nowsports.com')
  expect(screen.getByText('United States')).toBeVisible()
  expect(screen.getByText(/^12-month model\./)).toBeVisible()
  // All three stay editable.
  for (const label of ['Project name', 'Brand', 'Domain']) expect(field(label)).not.toHaveAttribute('readonly')
})

test('a pitch with no brand name leaves brand and domain as typed, as today', async () => {
  actions.openPitchAction.mockResolvedValue(opened({ brand: '' }))
  render(<StepProspect draft={null} />)
  type('Brand', 'Typed brand')
  fireEvent.click(await screen.findByRole('button', { name: 'Now Sports' }))
  await waitFor(() => expect(field('Project name').value).toBe('Now Sports'))
  expect(field('Brand').value).toBe('Typed brand')
  expect(field('Domain').value).toBe('')
})

test('Continue stays off until a pitch is picked', async () => {
  render(<StepProspect draft={null} />)
  expect(continueButton()).toBeDisabled()
  await pickNowSports()
  expect(continueButton()).toBeEnabled()
})

test('Continue refuses a prospect that fails prospectSchema, inline, and creates nothing', async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  type('Domain', 'not a domain')
  fireEvent.click(continueButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a project name, brand name, and domain such as example.com.')
  expect(actions.createDraftAction).not.toHaveBeenCalled()
})

test('Continue creates the draft on the pitch with the checked prospect, then opens Evidence', async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  type('Domain', '  NowSports.com ')
  fireEvent.click(continueButton())
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/draft/${NEW_ID}?step=evidence`))
  expect(actions.createDraftAction).toHaveBeenCalledWith({
    source: { kind: 'pitch', pitchId: 'or_now' },
    prospect: { project: 'Now Sports', brand: 'Now Sports Brand', domain: 'nowsports.com', market: 'US' },
  })
})

test('a create failure shows the action error and stays on the step', async () => {
  actions.createDraftAction.mockResolvedValue({ ok: false, error: 'Could not save the draft. Try again.' })
  render(<StepProspect draft={null} />)
  await pickNowSports()
  fireEvent.click(continueButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the draft. Try again.')
  expect(push).not.toHaveBeenCalled()
})

test('Try it with sample data makes a sample draft, opens it, and asks Peec for nothing', async () => {
  render(<StepProspect draft={null} />)
  type('Project name', 'Demo walkthrough')
  fireEvent.click(screen.getByRole('button', { name: 'Try it with sample data' }))
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/draft/${NEW_ID}?step=prospect`))
  expect(actions.createDraftAction).toHaveBeenCalledWith({
    source: { kind: 'sample' }, prospect: { project: 'Demo walkthrough', brand: '', domain: '', market: 'US' },
  })
  expect(actions.openPitchAction).not.toHaveBeenCalled()
})

test('the sample draft drops the brand and domain a pitch filled in, and keeps what was typed over them', async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  type('Brand', 'My own brand')
  fireEvent.click(screen.getByRole('button', { name: 'Try it with sample data' }))
  await waitFor(() => expect(push).toHaveBeenCalled())
  expect(actions.createDraftAction).toHaveBeenCalledWith({
    source: { kind: 'sample' }, prospect: { project: '', brand: 'My own brand', domain: '', market: 'US' },
  })
})

// ---- a draft on step 1 ----

test('a draft opens with its prospect, no pitch search and no sample link', () => {
  render(<StepProspect draft={draft()} />)
  expect(field('Project name').value).toBe('Now Sports')
  expect(field('Brand').value).toBe('Now Sports')
  expect(field('Domain').value).toBe('nowsports.com')
  expect(screen.queryByRole('searchbox')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Try it with sample data' })).toBeNull()
  expect(actions.listPitchesAction).not.toHaveBeenCalled()
})

test('Continue on a draft writes the checked prospect and the Evidence step with the draft revision, then opens Evidence', async () => {
  render(<StepProspect draft={draft()} />)
  type('Brand', ' Now Sports Inc ')
  fireEvent.click(continueButton())
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=evidence`))
  expect(actions.updateDraftAction).toHaveBeenCalledWith({
    draftId: ID, revision: 3, step: 'evidence',
    prospect: { project: 'Now Sports', brand: 'Now Sports Inc', domain: 'nowsports.com', market: 'US' },
  })
  expect(actions.createDraftAction).not.toHaveBeenCalled()
})

test('a stale draft write shows the spec 9 conflict line and stays', async () => {
  actions.updateDraftAction.mockResolvedValue({ ok: false, error: 'conflict' })
  render(<StepProspect draft={draft()} />)
  fireEvent.click(continueButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Someone else changed this draft. Reload it.')
  expect(push).not.toHaveBeenCalled()
})

test('a draft that fails prospectSchema is refused inline before any write', async () => {
  render(<StepProspect draft={draft({ prospect: { project: '', brand: '', domain: '', market: 'US' } })} />)
  fireEvent.click(continueButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a project name, brand name, and domain such as example.com.')
  expect(actions.updateDraftAction).not.toHaveBeenCalled()
})

test('a thrown write shows the lost connection line', async () => {
  actions.updateDraftAction.mockRejectedValue(new Error('network'))
  render(<StepProspect draft={draft()} />)
  fireEvent.click(continueButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Lost connection. Try again.')
})

// ---- a new version of a saved opportunity ----

test("a saved opportunity's draft shows the prospect read only, and Continue only moves to Evidence", async () => {
  render(<StepProspect draft={draft({ runId: NEW_ID, step: 'evidence' })} />)
  for (const label of ['Project name', 'Brand', 'Domain']) expect(field(label)).toHaveAttribute('readonly')
  fireEvent.click(continueButton())
  expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=evidence`)
  expect(actions.updateDraftAction).not.toHaveBeenCalled()
  expect(actions.createDraftAction).not.toHaveBeenCalled()
})
