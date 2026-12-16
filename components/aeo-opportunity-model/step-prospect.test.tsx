import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Draft } from '@/lib/aeo-opportunity-model/drafts-store'
import { normalizeDomain, StepProspect } from './step-prospect'
import { clearDraftWrites } from './draft-save-queue'

const { push, replace, actions } = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(),
  actions: { listPitchesAction: vi.fn(), openPitchAction: vi.fn(), createDraftAction: vi.fn(), updateDraftAction: vi.fn() },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace }) }))
vi.mock('@/app/actions/aeo-opportunity-model', () => actions)

const PATH = '/tools/new-business/aeo-opportunity-model'
const ID = '99999999-8888-4777-8666-555555555555'
const NEW_ID = '11111111-2222-4333-8444-555555555555'
const PITCHES = [{ id: 'or_now', name: 'Now Sports', market: 'US' }, { id: 'or_show', name: 'Now Showing Co', market: 'US' }, { id: 'or_acme', name: 'Acme', market: 'US' }]
const opened = (over: { name?: string; brand?: string; domains?: string[]; market?: string } = {}) => ({
  ok: true,
  pitch: { id: 'or_now', name: over.name ?? 'Now Sports', market: over.market ?? 'US', brand: { name: over.brand ?? 'Now Sports Brand', domains: over.domains ?? ['https://nowsports.com/shop', 'nowsports.com', 'other.com'] }, channels: [] },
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
// Each test starts with no record of the draft's writes (draft-save-queue.ts writeDraft, ruling R24).
afterEach(() => { cleanup(); vi.resetAllMocks(); clearDraftWrites() })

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

// ---- click-through item 3: the pitch list never moves the fields below it ----
// jsdom has no layout, so these pin the mechanism: one box of a fixed height (h-64, the 256px the list grew to before)
// from the first render on, whatever it holds. My wording for the three lines, wording approved 2026-12-09.
const LOADING = 'Loading pitches.'
const NO_MATCH = 'No pitch matches that search.'
const NONE = 'No finished pitches yet.'
const box = () => screen.getByTestId('pitch-list')

test('item 3: the pitch box is there at its full height before the list answers, and the same box holds the list after', async () => {
  let answer: (value: unknown) => void = () => {}
  actions.listPitchesAction.mockReturnValue(new Promise((resolve) => { answer = resolve }))
  render(<StepProspect draft={null} />)
  const first = box()
  expect(first).toHaveClass('h-64')
  expect(first.className).not.toMatch(/max-h/)
  expect(within(first).getByText(LOADING)).toBeVisible()
  await act(async () => answer({ ok: true, pitches: PITCHES }))
  expect(box()).toBe(first)
  expect(within(first).getByRole('button', { name: 'Acme' })).toBeVisible()
  expect(within(first).queryByText(LOADING)).toBeNull()
})

test('item 3: a search with no match keeps the box and says so', async () => {
  render(<StepProspect draft={null} />)
  await screen.findByRole('button', { name: 'Acme' })
  const first = box()
  fireEvent.change(screen.getByRole('searchbox', { name: 'Which prospect?' }), { target: { value: 'zzz' } })
  expect(box()).toBe(first)
  expect(within(first).getByText(NO_MATCH)).toBeVisible()
  expect(within(first).queryAllByRole('button')).toHaveLength(0)
})

test('item 3: no finished pitches at all keeps the box and says so', async () => {
  actions.listPitchesAction.mockResolvedValue({ ok: true, pitches: [] })
  render(<StepProspect draft={null} />)
  expect(await within(box()).findByText(NONE)).toBeVisible()
  expect(within(box()).queryByText(NO_MATCH)).toBeNull()
})

test('item 3: a pitch list failure shows its error inside the box', async () => {
  actions.listPitchesAction.mockResolvedValue({ ok: false, error: 'Peec is unavailable.' })
  render(<StepProspect draft={null} />)
  expect(await within(box()).findByText('Peec is unavailable.')).toBeVisible()
  expect(within(box()).queryByText(LOADING)).toBeNull()
})

test('item 3: a draft has no pitch box', () => {
  render(<StepProspect draft={draft()} />)
  expect(screen.queryByTestId('pitch-list')).toBeNull()
})

test('picking a pitch fills the project with its name, and the brand and first usable domain (preview.tsx rule)', async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  expect(actions.openPitchAction).toHaveBeenCalledWith('or_now')
  expect(field('Project name').value).toBe('Now Sports')
  // The first domain is a URL with a path. normalizeDomain cuts it to nowsports.com, which prospectSchema accepts.
  expect(field('Domain').value).toBe('nowsports.com')
  expect(screen.getByText('United States')).toBeVisible()
  expect(screen.getByText(/^12-month model\./)).toBeVisible()
  // All three stay editable.
  for (const label of ['Project name', 'Brand', 'Domain']) expect(field(label)).not.toHaveAttribute('readonly')
})

// Countries: the pitch sets the country, and it can't be typed.
test.each(['', 'Now Sports Brand'])('a UK pitch sets the country it shows and the draft it creates (brand %j)', async (brand) => {
  actions.openPitchAction.mockResolvedValue(opened({ market: 'GB', brand }))
  render(<StepProspect draft={null} />)
  expect(screen.getByText('United States')).toBeVisible()
  fireEvent.click(await screen.findByRole('button', { name: 'Now Sports' }))
  expect(await screen.findByText('United Kingdom')).toBeVisible()
  expect(screen.queryByText('United States')).toBeNull()
  type('Brand', 'Now Sports UK')
  type('Domain', 'nowsports.co.uk')
  fireEvent.click(continueButton())
  await waitFor(() => expect(actions.createDraftAction).toHaveBeenCalledWith({
    source: { kind: 'pitch', pitchId: 'or_now' },
    prospect: { project: 'Now Sports', brand: 'Now Sports UK', domain: 'nowsports.co.uk', market: 'GB' },
  }))
})

test('the sample is always the U.S., also after a UK pitch was picked', async () => {
  actions.openPitchAction.mockResolvedValue(opened({ market: 'GB' }))
  render(<StepProspect draft={null} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Now Sports' }))
  await screen.findByText('United Kingdom')
  fireEvent.click(screen.getByRole('button', { name: 'Try it with sample data' }))
  await waitFor(() => expect(actions.createDraftAction.mock.calls[0][0]).toMatchObject({ source: { kind: 'sample' }, prospect: { market: 'US' } }))
})

test("a draft shows its own country, and Continue sends it back unchanged", async () => {
  render(<StepProspect draft={draft({ prospect: { project: 'P', brand: 'B', domain: 'b.ca', market: 'CA' } })} />)
  expect(screen.getByText('Canada')).toBeVisible()
  fireEvent.click(continueButton())
  await waitFor(() => expect(actions.updateDraftAction.mock.calls[0][0].prospect.market).toBe('CA'))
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

test("picking the already picked pitch again changes nothing, so edits since are kept (today's rule)", async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  type('Brand', 'Edited brand')
  fireEvent.click(screen.getByRole('button', { name: 'Now Sports' }))
  await Promise.resolve()
  expect(actions.openPitchAction).toHaveBeenCalledTimes(1)
  expect(field('Brand').value).toBe('Edited brand')
})

test('a pitch with no brand name after one with a brand keeps the earlier fill, so the sample link still drops it', async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  actions.openPitchAction.mockResolvedValue({ ...opened({ name: 'Acme', brand: '' }), pitch: { ...opened().pitch, id: 'or_acme', name: 'Acme', brand: { name: '', domains: [] } } })
  fireEvent.change(screen.getByRole('searchbox', { name: 'Which prospect?' }), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'Acme' }))
  await waitFor(() => expect(field('Project name').value).toBe('Acme'))
  expect(field('Brand').value).toBe('Now Sports Brand')
  expect(field('Domain').value).toBe('nowsports.com')
  fireEvent.click(screen.getByRole('button', { name: 'Try it with sample data' }))
  await waitFor(() => expect(replace).toHaveBeenCalled())
  expect(actions.createDraftAction).toHaveBeenCalledWith({
    source: { kind: 'sample' }, prospect: { project: '', brand: '', domain: '', market: 'US' },
  })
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
  type('Project name', '  ')
  fireEvent.click(continueButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a project name, brand name, and domain such as example.com.')
  expect(actions.createDraftAction).not.toHaveBeenCalled()
})

// ---- issue E (staging, 2026-12-14): a URL pasted into Domain ----

test.each([
  ['https://www.abbvie.com/', 'www.abbvie.com'],
  ['HTTPS://WWW.AbbVie.com:443/us/en?ref=x#top', 'www.abbvie.com'],
  ['  http://abbvie.com.  ', 'abbvie.com'],
  ['abbvie.com/us', 'abbvie.com'],
  ['abbvie.com?x=1', 'abbvie.com'],
  ['abbvie.com#a', 'abbvie.com'],
  ['abbvie.com:8080', 'abbvie.com'],
  ['//abbvie.com/path', 'abbvie.com'],
  ['www.abbvie.com', 'www.abbvie.com'],
  ['', ''],
  ['https://', ''],
  ['not a domain', 'not a domain'],
  ['user@abbvie.com', 'user@abbvie.com'],
])('normalizeDomain(%j) is %j', (raw, clean) => {
  expect(normalizeDomain(raw)).toBe(clean)
})

test('a pasted URL with a scheme, port and path is cleaned to the domain, shown in the field, and accepted', async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  type('Domain', 'https://www.AbbVie.com:443/us/en?ref=x#top')
  fireEvent.click(continueButton())
  await waitFor(() => expect(replace).toHaveBeenCalledWith(`${PATH}/draft/${NEW_ID}?step=evidence`))
  expect(field('Domain').value).toBe('www.abbvie.com')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(actions.createDraftAction).toHaveBeenCalledWith({
    source: { kind: 'pitch', pitchId: 'or_now' },
    prospect: { project: 'Now Sports', brand: 'Now Sports Brand', domain: 'www.abbvie.com', market: 'US' },
  })
})

test('a pasted URL on a draft is cleaned and written as the domain', async () => {
  render(<StepProspect draft={draft()} />)
  type('Domain', 'https://www.abbvie.com/')
  fireEvent.click(continueButton())
  await waitFor(() => expect(push).toHaveBeenCalledWith(`${PATH}/draft/${ID}?step=evidence`))
  expect(field('Domain').value).toBe('www.abbvie.com')
  expect(actions.updateDraftAction).toHaveBeenCalledWith({
    draftId: ID, revision: 3, step: 'evidence',
    prospect: { project: 'Now Sports', brand: 'Now Sports', domain: 'www.abbvie.com', market: 'US' },
  })
})

test.each(['not a domain', 'https://abbvie/', 'user@abbvie.com', 'https://user:pass@abbvie.com/', ''])(
  'a domain %j that still fails after cleaning shows the domain line, not the catch-all, and creates nothing',
  async (value) => {
    render(<StepProspect draft={null} />)
    await pickNowSports()
    type('Domain', value)
    fireEvent.click(continueButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a domain such as example.com.')
    expect(screen.getByRole('alert')).not.toHaveTextContent('project name')
    expect(actions.createDraftAction).not.toHaveBeenCalled()
  },
)

test('a cleaned domain that still fails is shown cleaned in the field', async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  type('Domain', 'HTTPS://AbbVie/us')
  fireEvent.click(continueButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a domain such as example.com.')
  expect(field('Domain').value).toBe('abbvie')
})

test.each([['Project name'], ['Brand']])('a blank %s keeps the catch-all line, even with a bad domain too', async (label) => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  type(label, '')
  type('Domain', 'not a domain')
  fireEvent.click(continueButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a project name, brand name, and domain such as example.com.')
  expect(actions.createDraftAction).not.toHaveBeenCalled()
})

test('picking a pitch whose only domain is a full URL fills the cleaned domain', async () => {
  actions.openPitchAction.mockResolvedValue(opened({ domains: ['https://www.abbvie.com/us/en?x=1'] }))
  render(<StepProspect draft={null} />)
  await pickNowSports()
  expect(field('Domain').value).toBe('www.abbvie.com')
})

test('picking a pitch skips a domain that still fails after cleaning, for the next usable one', async () => {
  actions.openPitchAction.mockResolvedValue(opened({ domains: ['https://abbvie/', 'not a domain', 'http://abbvie.com:80/'] }))
  render(<StepProspect draft={null} />)
  await pickNowSports()
  expect(field('Domain').value).toBe('abbvie.com')
})

test('Continue creates the draft on the pitch with the checked prospect, moves it to Evidence, then opens Evidence in place of …/new', async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  type('Domain', '  NowSports.com ')
  fireEvent.click(continueButton())
  await waitFor(() => expect(replace).toHaveBeenCalledWith(`${PATH}/draft/${NEW_ID}?step=evidence`))
  expect(push).not.toHaveBeenCalled()
  expect(actions.createDraftAction).toHaveBeenCalledWith({
    source: { kind: 'pitch', pitchId: 'or_now' },
    prospect: { project: 'Now Sports', brand: 'Now Sports Brand', domain: 'nowsports.com', market: 'US' },
  })
  // Ruling R21: the stored step follows, with the revision the create returned.
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(1)
  expect(actions.updateDraftAction).toHaveBeenCalledWith({ draftId: NEW_ID, revision: 1, step: 'evidence' })
  expect(actions.createDraftAction.mock.invocationCallOrder[0]).toBeLessThan(actions.updateDraftAction.mock.invocationCallOrder[0])
})

test.each([
  ['answers conflict', () => actions.updateDraftAction.mockResolvedValue({ ok: false, error: 'conflict' })],
  ['fails', () => actions.updateDraftAction.mockResolvedValue({ ok: false, error: 'Could not save the draft. Try again.' })],
  ['throws', () => actions.updateDraftAction.mockRejectedValue(new Error('network'))],
])('when moving the new draft to Evidence %s, it still opens the draft and shows no error', async (_, arrange) => {
  arrange()
  render(<StepProspect draft={null} />)
  await pickNowSports()
  fireEvent.click(continueButton())
  await waitFor(() => expect(replace).toHaveBeenCalledWith(`${PATH}/draft/${NEW_ID}?step=evidence`))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a second click after the create answered makes no second draft: the step stays busy while the draft opens', async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  fireEvent.click(continueButton())
  await waitFor(() => expect(replace).toHaveBeenCalledTimes(1))
  expect(continueButton()).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Try it with sample data' })).toBeDisabled()
  fireEvent.click(continueButton())
  fireEvent.click(screen.getByRole('button', { name: 'Try it with sample data' }))
  await Promise.resolve()
  expect(actions.createDraftAction).toHaveBeenCalledTimes(1)
  expect(replace).toHaveBeenCalledTimes(1)
})

test('two clicks before the create answers make one draft', async () => {
  let answer: (value: unknown) => void = () => {}
  actions.createDraftAction.mockReturnValue(new Promise((resolve) => { answer = resolve }))
  render(<StepProspect draft={null} />)
  await pickNowSports()
  fireEvent.click(continueButton())
  fireEvent.click(continueButton())
  answer({ ok: true, draftId: NEW_ID, revision: 1 })
  await waitFor(() => expect(replace).toHaveBeenCalledTimes(1))
  expect(actions.createDraftAction).toHaveBeenCalledTimes(1)
})

test('after a failed create Continue works again', async () => {
  actions.createDraftAction.mockResolvedValueOnce({ ok: false, error: 'Could not save the draft. Try again.' })
  render(<StepProspect draft={null} />)
  await pickNowSports()
  fireEvent.click(continueButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the draft. Try again.')
  expect(continueButton()).toBeEnabled()
  fireEvent.click(continueButton())
  await waitFor(() => expect(replace).toHaveBeenCalledWith(`${PATH}/draft/${NEW_ID}?step=evidence`))
  expect(actions.createDraftAction).toHaveBeenCalledTimes(2)
})

test('a create failure shows the action error and stays on the step', async () => {
  actions.createDraftAction.mockResolvedValue({ ok: false, error: 'Could not save the draft. Try again.' })
  render(<StepProspect draft={null} />)
  await pickNowSports()
  fireEvent.click(continueButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the draft. Try again.')
  expect(push).not.toHaveBeenCalled()
  expect(replace).not.toHaveBeenCalled()
  expect(actions.updateDraftAction).not.toHaveBeenCalled()
})

test('Try it with sample data makes a sample draft, opens it, and asks Peec for nothing', async () => {
  render(<StepProspect draft={null} />)
  type('Project name', 'Demo walkthrough')
  fireEvent.click(screen.getByRole('button', { name: 'Try it with sample data' }))
  await waitFor(() => expect(replace).toHaveBeenCalledWith(`${PATH}/draft/${NEW_ID}?step=prospect`))
  expect(push).not.toHaveBeenCalled()
  expect(actions.createDraftAction).toHaveBeenCalledWith({
    source: { kind: 'sample' }, prospect: { project: 'Demo walkthrough', brand: '', domain: '', market: 'US' },
  })
  // The sample draft stays on step 1: no step write.
  expect(actions.updateDraftAction).not.toHaveBeenCalled()
  expect(actions.openPitchAction).not.toHaveBeenCalled()
})

test('the sample draft drops the brand and domain a pitch filled in, and keeps what was typed over them', async () => {
  render(<StepProspect draft={null} />)
  await pickNowSports()
  type('Brand', 'My own brand')
  fireEvent.click(screen.getByRole('button', { name: 'Try it with sample data' }))
  await waitFor(() => expect(replace).toHaveBeenCalled())
  expect(actions.createDraftAction).toHaveBeenCalledWith({
    source: { kind: 'sample' }, prospect: { project: '', brand: 'My own brand', domain: '', market: 'US' },
  })
})

test('C7: …/new shows no Saved as a draft line, since no draft exists yet, before or after a pick', async () => {
  render(<StepProspect draft={null} />)
  expect(screen.queryByText('Saved as a draft')).toBeNull()
  await pickNowSports()
  expect(screen.queryByText('Saved as a draft')).toBeNull()
})

// ---- a draft on step 1 ----

test('C7: once a draft exists, step 1 says Saved as a draft', () => {
  render(<StepProspect draft={draft()} />)
  expect(screen.getByText('Saved as a draft')).toBeVisible()
})

test('C1: a draft deleted under the page says so on Continue and stays', async () => {
  actions.updateDraftAction.mockResolvedValue({ ok: false, error: 'This draft was deleted. Start a new one from the hub.' })
  render(<StepProspect draft={draft()} />)
  fireEvent.click(continueButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('This draft was deleted. Start a new one from the hub.')
  expect(push).not.toHaveBeenCalled()
})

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

test('a second click on a draft after the write answered sends no second write with a stale revision', async () => {
  render(<StepProspect draft={draft()} />)
  fireEvent.click(continueButton())
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
  expect(continueButton()).toBeDisabled()
  fireEvent.click(continueButton())
  await Promise.resolve()
  expect(actions.updateDraftAction).toHaveBeenCalledTimes(1)
  expect(push).toHaveBeenCalledTimes(1)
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

test('a draft on a longer forecast says its own length, and one with none stored says 12', () => {
  const { unmount } = render(<StepProspect draft={draft({ inputs: { ...draft().inputs, horizonMonths: 24 } })} />)
  expect(screen.getByText(/^24-month model\./)).toBeVisible()
  unmount()
  render(<StepProspect draft={draft()} />)
  expect(screen.getByText(/^12-month model\./)).toBeVisible()
})
