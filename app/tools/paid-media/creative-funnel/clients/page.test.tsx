import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Client } from '@/lib/creative-funnel/setup'
import { GOALS, startView } from '@/lib/creative-funnel/view'
import CreativeFunnelPage from '../page'
import ClientsPage from './page'
import NewClientPage from './new/page'
import ClientPage from './[account]/page'

const m = vi.hoisted(() => ({
  staff: vi.fn(), access: vi.fn(), list: vi.fn(), clients: vi.fn(), read: vi.fn(), history: vi.fn(), people: vi.fn(), changes: vi.fn(), setup: vi.fn(), limit: vi.fn(),
}))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: m.staff }))
vi.mock('@/lib/creative-funnel/access', () => ({ setupAccess: m.access, owners: () => ['owner@avenuez.com'] }))
vi.mock('@/lib/creative-funnel/store', () => ({ listReports: m.list }))
vi.mock('@/lib/creative-funnel/setup-store', () => ({ listClients: m.clients, readSetup: m.read, history: m.history }))
vi.mock('@/lib/creative-funnel/people-store', () => ({ readPeople: m.people, recentPeopleChanges: m.changes }))
vi.mock('@/lib/creative-funnel/spend-cap', () => ({ limitReached: m.limit, morningsOn: () => false }))
vi.mock('@/components/creative-funnel/viewer', () => ({ Viewer: () => <div>Viewer</div> }))
vi.mock('@/components/creative-funnel/client-setup', () => ({ ClientSetup: (p: unknown) => { m.setup(p); return <div>Setup</div> } }))
vi.mock('@/components/creative-funnel/add-client', () => ({ AddClient: () => <div>Add form</div> }))
vi.mock('@/app/actions/creative-funnel-setup', () => ({}))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('404') } }))

const view = { ...startView(GOALS[0]), revision: 1 }
const client = (over: Partial<Client>): Client => ({ accountId: '1', slug: 'a', name: 'Client A', state: 'live', revision: 1, blockedBy: null, view, draft: null, checks: [], compare: null, ...over })
const report = { id: '1', clientSlug: 'a', clientName: 'Client A', rangeKey: 'week', label: 'Week', since: '2026-12-08', until: '2026-12-14', pulledAt: new Date('2026-12-15T14:00:00Z') }
const as = (role: 'adder' | 'owner') => m.access.mockResolvedValue({ ok: true, role, email: `${role}@avenuez.com` })
const refuse = (reason: string) => m.access.mockResolvedValue({ ok: false, reason, ask: ['owner@avenuez.com', 'adder@avenuez.com'] })

beforeEach(() => {
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', 'projects/p/locations/r/jobs/setup')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  m.staff.mockResolvedValue({ user: {} })
  as('adder')
  m.list.mockResolvedValue([report])
  m.clients.mockResolvedValue({ clients: [], starting: [] })
  m.people.mockResolvedValue({ adders: ['adder@avenuez.com'], updatedAt: null })
  m.changes.mockResolvedValue([])
  m.history.mockResolvedValue([])
  m.limit.mockResolvedValue(false)
})
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.resetAllMocks() })
const account = (id = '1') => ClientPage({ params: Promise.resolve({ account: id }) })
const reportPage = async () => render(await CreativeFunnelPage({ searchParams: Promise.resolve({}) }))

test('with the setting off the pages are not there and the report reads no access list', async () => {
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', '')
  for (const page of [ClientsPage, NewClientPage, account]) await expect(page()).rejects.toThrow('404')
  await reportPage()
  expect(m.access).not.toHaveBeenCalled()
  expect(screen.queryByRole('link', { name: 'Clients' })).toBeNull()
})
test('the report page links to Clients for people who can set up, even with no reports', async () => {
  await reportPage()
  expect(screen.getByRole('link', { name: 'Clients' })).toHaveAttribute('href', '/tools/paid-media/creative-funnel/clients')
  cleanup()
  m.list.mockResolvedValue([])
  await reportPage()
  expect(screen.getByRole('link', { name: 'Clients' })).toBeInTheDocument()
  cleanup()
  refuse('forbidden')
  await reportPage()
  expect(screen.queryByRole('link', { name: 'Clients' })).toBeNull()
})
test('says when a client is paused', async () => {
  m.list.mockResolvedValue([{ ...report, paused: true }])
  await reportPage()
  expect(screen.getByText('This client is paused. These are its last numbers.')).toBeInTheDocument()
})
test('viewers read who to ask, or to try again, and nothing is loaded for them', async () => {
  for (const page of [ClientsPage, NewClientPage, account]) {
    refuse('forbidden')
    render(await page())
    expect(screen.getByText('Only a few people can add clients. Ask one of them: owner@avenuez.com, adder@avenuez.com.')).toBeInTheDocument()
    cleanup()
    refuse('unavailable')
    render(await page())
    expect(screen.getByText("Can't check that right now. Try again.")).toBeInTheDocument()
    cleanup()
  }
  expect(m.clients).not.toHaveBeenCalled()
  expect(m.read).not.toHaveBeenCalled()
})
test('lists each client with what it needs, and removed ones only for owners', async () => {
  m.clients.mockResolvedValue({
    clients: [
      { accountId: '1', name: 'Client A', client: client({}), request: null },
      { accountId: '2', name: 'Client B', client: client({ slug: 'b', state: 'checking', view: null }), request: null },
      { accountId: '3', name: 'Client C', client: client({ slug: 'c', state: 'removed' }), request: null },
      { accountId: '4', name: 'Client D', client: null, request: null },
    ],
    starting: [{ accountId: '5', id: 'x', kind: 'add', status: 'failed', code: 'access', requestedAt: Date.now(), requestedBy: 'x', name: 'Client E' }],
  })
  const rows = async () => {
    render(await ClientsPage())
    return screen.getAllByRole('row').slice(1).map((r) => [...r.children].map((c) => c.textContent))
  }
  expect(await rows()).toEqual([
    ['Client A', 'Purchases', 'Live', 'Dec 8 to Dec 14, 2026. Pulled Dec 15, 2026.', ''],
    ['Client B', 'Not picked yet', 'Being set up', '', 'Finish its setup'],
    ['Client D', '', 'Unknown', '', "Can't load this client right now."],
    ['Client E', '', 'Being checked', '', "Our access to this client's account needs fixing. Ask your media buying lead to set it to View performance only."],
  ])
  expect(screen.queryByRole('region', { name: 'People' })).toBeNull()
  cleanup()
  as('owner')
  expect((await rows()).map((r) => r[0])).toContain('Client C')
  expect(within(screen.getByRole('region', { name: 'People' })).getByRole('textbox')).toHaveValue('adder@avenuez.com')
})
test('a failed read says so on each page', async () => {
  m.clients.mockRejectedValue(new Error('SECRET'))
  render(await ClientsPage())
  expect(screen.getByText("Can't load this right now.")).toBeInTheDocument()
  m.read.mockRejectedValue(new Error('SECRET'))
  render(await account())
  expect(screen.getByText("Can't load this client right now.")).toBeInTheDocument()
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('SECRET')
})
test("a client's page passes its state, with history only for owners", async () => {
  const state = { client: client({}), broken: false, request: null, found: null, preview: null, now: 1 }
  m.read.mockResolvedValue(state)
  render(await account())
  expect(m.setup).toHaveBeenLastCalledWith({ accountId: '1', initial: state, owner: false, history: [], limit: false })
  expect(m.history).not.toHaveBeenCalled()
  as('owner')
  render(await account())
  expect(m.history).toHaveBeenCalledWith('1')
  cleanup()
  m.read.mockResolvedValue({ ...state, client: null })
  render(await account())
  expect(screen.getByText("This client isn't here.")).toBeInTheDocument()
  await expect(account('act_1')).rejects.toThrow('404')
})

test('the list and a client both open with the spending limit when it was reached', async () => {
  const limit = "This month's spending limit for this tool was reached, so Google paused new pulls until the 1st. Tell Thomas if you need them sooner."
  render(await ClientsPage())
  expect(screen.queryByText(limit)).toBeNull()
  cleanup()
  m.limit.mockResolvedValue(true)
  render(await ClientsPage())
  expect(screen.getByText(limit)).toBeInTheDocument()
  m.read.mockResolvedValue({ client: client({}), broken: false, request: null, found: null, preview: null, now: 1 })
  render(await account())
  expect(m.setup).toHaveBeenLastCalledWith(expect.objectContaining({ limit: true }))
})

test('with the spending limit reached the list says nothing is under way', async () => {
  const waiting = { id: 'r', kind: 'add', status: 'waiting', code: null, requestedBy: 'adder@avenuez.com', requestedAt: Date.now(), name: 'Client B' }
  m.clients.mockResolvedValue({
    clients: [{ accountId: '1', name: 'Client A', client: client({ state: 'checking', draft: view }), request: null }], starting: [{ ...waiting, accountId: '2' }],
  })
  render(await ClientsPage())
  expect(screen.getByText('Pulling its first numbers')).toBeInTheDocument()
  expect(screen.getByText('Checking the account. About a minute.')).toBeInTheDocument()
  cleanup()
  m.limit.mockResolvedValue(true)
  render(await ClientsPage())
  expect(screen.getAllByText('Waiting. New pulls are paused.')).toHaveLength(2)
})
