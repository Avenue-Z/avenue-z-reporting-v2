import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Client, ClientState, SetupRequest, SetupState } from '@/lib/creative-funnel/setup'
import { GOALS, OPTIONS_VERSION, startView } from '@/lib/creative-funnel/view'
import { AddClient } from './add-client'
import { ClientSetup } from './client-setup'
import { PeopleForm } from './people-form'

const mocks = vi.hoisted(() => ({ ask: vi.fn(), people: vi.fn(), router: { push: vi.fn(), refresh: vi.fn() } }))
vi.mock('@/app/actions/creative-funnel-setup', () => ({ requestSetup: mocks.ask, savePeopleAction: mocks.people }))
vi.mock('next/navigation', () => ({ useRouter: () => mocks.router }))
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }))

const NOW = Date.parse('2026-12-27T15:00:00Z'), MIN = 60_000, HOUR = 60 * MIN
const plain = startView(GOALS[0]), view = { ...plain, revision: 1 }
const loadId = '00000000-0000-4000-8000-000000000001'
const at = new Date(NOW - HOUR).toISOString()
const make = (state: ClientState, over: Partial<Client> = {}): Client => ({
  accountId: '1', slug: 'a', name: 'Client A', state, revision: 4, blockedBy: null, view: null, draft: null, checks: [], compare: null, ...over,
})
const req = (over: Partial<SetupRequest> = {}): SetupRequest => ({ id: '1', kind: 'check', status: 'done', code: null, requestedBy: 'adder@avenuez.com', requestedAt: NOW, name: null, ...over })
const range = (key: string, label: string) => ({ id: key, key, label, since: '2026-12-14', until: '2026-12-20' })
const preview = (opens: boolean) => ({ loadId, opens, ranges: [range('last_7', 'Last 7 days'), range('last_week', 'Last week')] })
const compareCheck = { id: 'compare', result: 'note' as const, text: 'last_week', at }
const base = (client: Client | null, over: Partial<SetupState> = {}): SetupState => ({ client, broken: false, request: null, found: null, preview: null, now: NOW, ...over })
const show = (state: SetupState, owner = false) => render(<ClientSetup accountId="1" initial={state} owner={owner} history={[req({ kind: 'add', id: 'h' }), req({ kind: 'pause', id: 'i', status: 'failed' })]} />)
const step = () => document.querySelector('[aria-current="step"]')?.textContent ?? null
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const press = async (name: string | RegExp) => { await act(async () => { fireEvent.click(button(name)) }) }
const status = () => screen.getAllByRole('status')[0].textContent

const fetched = vi.fn()
beforeEach(() => { mocks.ask.mockResolvedValue({ ok: false, reason: 'unavailable' }); vi.stubGlobal('fetch', fetched) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks() })

test('each step comes from the record, with one thing to do', () => {
  const blocked = (over: Partial<Client>) => make('blocked', { blockedBy: 'C3', checks: [{ id: 'C3', result: 'block', text: 'This account runs in EUR.', at }], ...over })
  const cases: [SetupState, string | null, string][] = [
    [base(null, { request: req({ kind: 'add', status: 'waiting', name: 'Client A' }) }), '1. Account', 'Checking the account. About a minute.'],
    [base(blocked({})), '1. Account', "Client A isn't ready. This account runs in EUR."],
    [base(make('checking'), { request: req({ kind: 'add', status: 'running' }) }), '2. Set up', 'Checking the account. About a minute.'],
    [base(make('checking'), { request: req({ kind: 'add' }), found: { goal: 'purchases', noCounts: [] } }), '2. Set up', "Most of this account's spend aims for this"],
    [base(make('checking', { draft: view }), { request: req({ kind: 'view' }) }), '3. Pull', 'Pulling ads. About 20 minutes. You can close this page.'],
    [base(blocked({ draft: view })), '3. Pull', "Client A isn't ready. This account runs in EUR."],
    [base(make('ready', { draft: view, checks: [compareCheck] }), { preview: preview(false) }), '4. Compare', 'Open Ads Manager and type what it shows for Dec 14 to Dec 20, 2026.'],
    [base(make('ready', { draft: view })), '4. Compare', 'There are no numbers to compare yet. Make a new preview.'],
    [base(make('blocked', { blockedBy: 'C9', draft: view })), '4. Compare', "These don't match, so this client stays off the list. An owner will look."],
    [base(make('ready', { draft: view, compare: { matched: true, goal: 'purchases', at, by: 'x' } }), { preview: preview(true) }), '5. Go live', 'This is a preview. Only people who can set up clients see it.'],
    [base(make('live', { view })), null, 'Save and preview'],
    [base(make('paused', { view })), null, 'This client is paused. Its report shows its last numbers. Start it to change its setup.'],
    [base(make('removed', { view })), null, 'This client was removed. Ask an owner to bring it back.'],
  ]
  for (const [state, at, text] of cases) {
    show(state)
    expect(step(), text).toBe(at)
    expect(screen.getByText(text)).toBeInTheDocument()
    cleanup()
  }
})
test('finished steps say so in words', () => {
  show(base(make('ready', { draft: view })))
  expect(screen.getAllByText('Done')).toHaveLength(3)
})
test('a client whose record can not be read shows nothing to press', () => {
  show(base(null, { broken: true, request: req({ kind: 'add', name: 'Client A' }) }))
  expect(screen.getByText("Can't load this client right now.")).toBeInTheDocument()
  expect(screen.queryAllByRole('button')).toEqual([])
})

test('every failure code reads as a sentence, and replaced says nothing', () => {
  const said: Record<string, string> = {}
  for (const code of ['start_failed', 'moved_on', 'not_allowed', 'exists', 'removed', 'name_taken', 'full', 'no_results', 'options_changed', 'stale', 'no_match', 'meta_unavailable', 'setup', 'access', 'save_failed', 'stopped', 'replaced', 'other']) {
    show(base(make('live', { view }), { request: req({ status: 'failed', code }) }))
    said[code] = status()!
    cleanup()
  }
  expect(said.replaced).toBe('')
  expect(new Set(Object.values(said)).size).toBe(18)
  for (const [code, text] of Object.entries(said)) expect(text).not.toContain(code.includes('_') ? code : '_')
})
test('a failed add tries again with the same name, then checks once the client is there', async () => {
  show(base(null, { request: req({ kind: 'add', status: 'failed', code: 'start_failed', name: 'Client A' }) }))
  await press('Try again')
  expect(mocks.ask).toHaveBeenLastCalledWith('add', '1', null, { display_name: 'Client A', confirmed: true })
  cleanup()
  show(base(make('checking'), { request: req({ kind: 'add', status: 'failed', code: 'stopped' }) }))
  await press('Check again')
  expect(mocks.ask).toHaveBeenLastCalledWith('check', '1', 4, {})
})

test('saves a setup with its order, names, cards, targets and what is not tracked', async () => {
  show(base(make('checking'), { found: { goal: null, noCounts: ['checkouts'] } }))
  fireEvent.click(button('Move Content views down'))
  expect(document.activeElement).toBe(button('Move Content views down'))
  expect(screen.getByText('Content views is now 3 of 7.')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Name for Clicks'), { target: { value: ' Outbound ' } })
  expect(screen.getByText('Meta calls this Clicks')).toBeInTheDocument()
  fireEvent.click(button('Hide Landing page views'))
  expect(screen.getByText('Still judged. If an ad is weakest here, its note says so.')).toBeInTheDocument()
  expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(button('Hide Trusted ads'))
  fireEvent.click(button('Show CPM'))
  fireEvent.change(screen.getByLabelText(/Highest cost per purchase/), { target: { value: '$1,030.50' } })
  fireEvent.change(screen.getByLabelText(/Minimum purchases/), { target: { value: '30' } })
  expect(screen.getByText('Under the usual 50')).toBeInTheDocument()
  await press('Save and pull the numbers')
  const s = (key: string, shown = true, name = GOALS[0].steps.find((x) => x.key === key)!.name) => ({ key, name, shown })
  expect(mocks.ask).toHaveBeenCalledExactlyOnceWith('view', '1', 4, { options_version: OPTIONS_VERSION, view: {
    goal: 'purchases', steps: [s('impressions'), s('clicks', true, 'Outbound'), s('content_views'), s('landing_page_views', false), s('adds_to_cart'), s('checkouts', false), s('purchases')],
    cards: ['spend', 'roas', 'results', 'cost_per_result', 'new_share', 'cpm'], untracked: ['checkouts'], targets: { cost_per_result: 1030.5, roas: null }, minimum: 30,
  } })
})
test('a setup that breaks a rule says so and sends nothing', async () => {
  show(base(make('checking')))
  fireEvent.change(screen.getByLabelText(/Minimum purchases/), { target: { value: 'lots' } })
  fireEvent.change(screen.getByLabelText(/Lowest ROAS/), { target: { value: '0' } })
  fireEvent.change(screen.getByLabelText('Name for Clicks'), { target: { value: 'purchases' } })
  await press('Save and pull the numbers')
  expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual(['Two steps have the same name.', 'Targets are above 0, with at most 2 decimals.', 'The minimum is a whole number from 10 to 1,000.'])
  expect(mocks.ask).not.toHaveBeenCalled()
  fireEvent.click(button('Start over'))
  expect(screen.getByLabelText('Name for Clicks')).toHaveValue('Clicks')
})
test('the first and last step can not move or hide, and the sample says it is one', () => {
  show(base(make('checking')))
  const steps = screen.getByRole('group', { name: 'Funnel steps' })
  expect(within(steps).queryAllByRole('button', { name: /Impressions|Purchases/ })).toEqual([])
  expect(button('Move Content views up')).toBeDisabled()
  expect(button('Move Checkouts down')).toBeDisabled()
  const sample = screen.getByRole('region', { name: 'Sample' })
  expect(within(sample).getByText('Made-up numbers, to show the layout.')).toBeInTheDocument()
  expect(within(sample).getByText('$12,400')).toBeInTheDocument()
})

test('the compare sends what the person typed and never shows ours', async () => {
  show(base(make('ready', { draft: view, checks: [compareCheck] }), { preview: preview(false) }))
  expect(screen.getByRole('link', { name: 'Open Ads Manager' })).toHaveAttribute('href', 'https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=1&date=2026-12-14_2026-12-21')
  expect(document.querySelector('iframe')).toBeNull()
  await press('Compare')
  expect(screen.getByRole('alert')).toHaveTextContent('Type the spend as a number')
  fireEvent.change(screen.getByLabelText('Amount spent'), { target: { value: '$12,345.67' } })
  fireEvent.change(screen.getByLabelText('Purchases'), { target: { value: '1,234' } })
  await press('Compare')
  expect(mocks.ask).toHaveBeenCalledExactlyOnceWith('compare', '1', 4, { load_id: loadId, spend: 12345.67, results: 1234 })
})
test('going live asks first, and the preview is locked in its frame', async () => {
  show(base(make('ready', { draft: view, compare: { matched: true, goal: 'purchases', at, by: 'x' } }), { preview: preview(true) }))
  const frame = document.querySelector('iframe')!
  expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin')
  expect(frame.getAttribute('src')).toBe('/api/creative-funnel/previews/last_7')
  fireEvent.change(screen.getByLabelText('Date range'), { target: { value: 'last_week' } })
  expect(document.querySelector('iframe')!.getAttribute('src')).toBe('/api/creative-funnel/previews/last_week')
  await press('Go live')
  expect(mocks.ask).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Go live' })) })
  expect(mocks.ask).toHaveBeenCalledExactlyOnceWith('publish', '1', 4, { load_id: loadId })
})
test('a stale preview offers the same setup again', async () => {
  show(base(make('ready', { draft: view, compare: { matched: true, goal: 'purchases', at, by: 'x' } }), { preview: preview(true), request: req({ kind: 'publish', status: 'failed', code: 'stale' }) }))
  expect(status()).toBe('The numbers have moved on. Make a new preview.')
  await press('Make a new preview')
  expect(mocks.ask).toHaveBeenCalledExactlyOnceWith('view', '1', 4, { view: plain, options_version: OPTIONS_VERSION })
})

test('settings: a zero to confirm, a new setup to publish or discard, a name and a pause', async () => {
  show(base(make('live', { view, draft: { ...view, revision: 2 }, checks: [{ id: 'zero', result: 'block', text: 'Dec 14 to Dec 20', at }, { id: 'C11', result: 'note', text: 'A note.', at }] }), { preview: preview(true) }))
  expect(screen.getByText('Dec 14 to Dec 20. Meta shows no results for these dates. Look in Ads Manager. Is it really 0?')).toBeInTheDocument()
  expect(screen.getByText('A note.')).toBeInTheDocument()
  await press("Yes, it's really 0")
  expect(mocks.ask).toHaveBeenLastCalledWith('zero', '1', 4, {})
  expect(button('Save name')).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Client B ' } })
  await press('Save name')
  expect(mocks.ask).toHaveBeenLastCalledWith('name', '1', 4, { display_name: 'Client B' })
  for (const [name, kind, payload] of [['Publish', 'publish', { load_id: loadId }], ['Discard', 'discard', {}], ['Pause', 'pause', {}]] as const) {
    await press(name)
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name })) })
    expect(mocks.ask).toHaveBeenLastCalledWith(kind, '1', 4, payload)
  }
})
test('owners also see history, remove and reopen', async () => {
  const off = make('blocked', { blockedBy: 'C9', draft: view })
  show(base(off))
  expect(screen.queryByText('History') ?? screen.queryByRole('button', { name: /Let them|Remove/ })).toBeNull()
  cleanup()
  show(base(off), true)
  expect(screen.getByText(/Paused\. It didn't work\./)).toBeInTheDocument()
  await press('Let them compare again')
  expect(mocks.ask).toHaveBeenLastCalledWith('reopen', '1', 4, {})
  await press('Remove this client')
  await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' })) })
  expect(mocks.ask).toHaveBeenLastCalledWith('remove', '1', 4, {})
})

test('says why a request was not saved, and shows the latest', async () => {
  mocks.ask.mockResolvedValueOnce({ ok: false, reason: 'moved_on', state: base(make('paused', { view, name: 'New name' })) })
  show(base(make('live', { view })))
  await press('Pause')
  await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Pause' })) })
  expect(status()).toBe("This client has moved on. Here's the latest.")
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('New name')
  mocks.ask.mockResolvedValueOnce({ ok: true, joined: true, state: base(make('paused', { view }), { request: req({ kind: 'name', status: 'running' }) }) })
  await press('Start')
  expect(status()).toBe('Something else is already running for this client. Try yours again after it.')
  expect(button('Start')).toBeDisabled()
})

test('checks every 15 seconds while something is open, not while the tab is hidden, and stops when it ends', async () => {
  vi.useFakeTimers()
  const running = base(make('live', { view }), { request: req({ kind: 'pause', status: 'running' }) })
  fetched.mockImplementation(async () => new Response(JSON.stringify(running)))
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  show(running)
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  await pass(30_000)
  expect(fetched).not.toHaveBeenCalled()
  hidden.mockReturnValue(false)
  await pass(15_000)
  expect(fetched).toHaveBeenCalledExactlyOnceWith('/api/creative-funnel/setup?account=1', { cache: 'no-store', signal: expect.any(AbortSignal) })
  fetched.mockResolvedValueOnce(new Response('', { status: 503 }))
  await pass(15_000)
  expect(status()).toBe("Can't check that right now. Try again.")
  fetched.mockImplementation(async () => new Response(JSON.stringify(base(make('paused', { view }), { request: req({ kind: 'pause' }) }))))
  await pass(15_000)
  expect(screen.getByText(/This client is paused/)).toBeInTheDocument()
  expect(mocks.router.refresh).toHaveBeenCalledTimes(1)
  await pass(60_000)
  expect(fetched).toHaveBeenCalledTimes(3)
})

test('adding needs an account, a name and the tick, then opens its page', async () => {
  render(<AddClient />)
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  await press('Add and check it')
  expect(screen.getByRole('alert')).toHaveTextContent('Type the ad account number. Digits only.')
  type('Ad account number', ' act_1000000000000001 ')
  await press('Add and check it')
  expect(screen.getByRole('alert')).toHaveTextContent('Type a name of 1 to 60 characters.')
  type('Client name', ' Client A ')
  await press('Add and check it')
  expect(screen.getByRole('alert')).toHaveTextContent('Tick the box first.')
  fireEvent.click(screen.getByLabelText("This is an Avenue Z client and I'm allowed to add it."))
  mocks.ask.mockResolvedValueOnce({ ok: false, reason: 'exists' })
  await press('Add and check it')
  expect(screen.getByRole('alert')).toHaveTextContent('This account is already here. Open it')
  mocks.ask.mockResolvedValueOnce({ ok: true, joined: false })
  await press('Add and check it')
  expect(mocks.ask).toHaveBeenLastCalledWith('add', '1000000000000001', null, { display_name: 'Client A', confirmed: true })
  expect(mocks.router.push).toHaveBeenCalledExactlyOnceWith('/tools/paid-media/creative-funnel/clients/1000000000000001')
})
test('the people list saves and says what went wrong', async () => {
  render(<PeopleForm adders={['a@avenuez.com']} updatedAt="t1" owners={['o@avenuez.com']} changes={[{ at: '2026-12-27T00:00:00Z', by: 'o@avenuez.com', added: ['a@avenuez.com'], removed: [] }]} />)
  expect(screen.getByText('2026-12-27: o@avenuez.com added a@avenuez.com.')).toBeInTheDocument()
  mocks.people.mockResolvedValueOnce({ ok: false, error: 'Use full emails.' }).mockResolvedValueOnce({ ok: true, adders: ['b@avenuez.com'], updatedAt: 't2' })
  await press('Save people')
  expect(screen.getByRole('status')).toHaveTextContent('Use full emails.')
  await press('Save people')
  expect(mocks.people).toHaveBeenLastCalledWith('a@avenuez.com', 't1')
  expect(screen.getByRole('status')).toHaveTextContent('Saved.')
  expect(screen.getByRole('textbox')).toHaveValue('b@avenuez.com')
})
