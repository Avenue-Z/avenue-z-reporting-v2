// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { account, adder, clientLogin, job, loadId, owner, testSetup, view, viewer } from '@/lib/creative-funnel/setup-fixtures'
import { KINDS, type SetupKind } from '@/lib/creative-funnel/setup'
import { GOALS, OPTIONS_VERSION, startView } from '@/lib/creative-funnel/view'

const t = testSetup()
const auth = vi.fn(), headers = vi.fn(), token = vi.fn(), post = vi.fn(), limit = vi.fn()
vi.mock('@/lib/db/client', () => ({ db: t.db }))
vi.mock('@/auth', () => ({ auth }))
vi.mock('next/headers', () => ({ headers }))
vi.mock('next/cache', () => ({ refresh: vi.fn() }))
vi.mock('@/lib/technical-audit/google', () => ({ googleToken: token }))
vi.mock('@/lib/creative-funnel/spend-cap', () => ({ limitReached: limit }))
let act: typeof import('./creative-funnel-setup')
const errors = vi.fn()

beforeAll(async () => { await t.setup(); act = await import('./creative-funnel-setup') }, 30_000)
beforeEach(async () => {
  await t.reset()
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', job)
  vi.stubEnv('CREATIVE_FUNNEL_OWNERS', 'owner@avenuez.com')
  vi.stubGlobal('fetch', post)
  vi.spyOn(console, 'error').mockImplementation(errors)
  headers.mockResolvedValue(new Headers({ origin: 'https://example.com', host: 'example.com' }))
  auth.mockResolvedValue(adder)
  token.mockResolvedValue('example')
  limit.mockResolvedValue(false)
  post.mockResolvedValue({ ok: true })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetAllMocks() })
afterAll(async () => { await t.pg.close() })

const plain = startView(GOALS[0])
const payloads: Record<SetupKind, object> = {
  add: { display_name: 'Client A', confirmed: true }, check: {}, view: { view: plain, options_version: OPTIONS_VERSION },
  compare: { load_id: loadId, spend: 10.5, results: 2 }, publish: { load_id: loadId }, discard: {}, name: { display_name: 'Client B' },
  pause: {}, start: {}, zero: {}, remove: {}, reopen: {},
}
const ask = (kind: SetupKind, revision: number | null = kind === 'add' ? null : 1, payload: unknown = payloads[kind], id = account) => act.requestSetup(kind, id, revision, payload)
const reason = async (r: ReturnType<typeof ask>) => { const x = await r; return x.ok ? 'ok' : x.reason }

test.each(['off', 'other host', 'signed out', 'client login', 'viewer', 'unknown kind'])('refuses %s and writes nothing', async (why) => {
  if (why === 'off') vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', '')
  if (why === 'other host') headers.mockResolvedValue(new Headers({ origin: 'https://other.example.com', host: 'example.com' }))
  if (why === 'signed out') auth.mockResolvedValue(null)
  if (why === 'client login') auth.mockResolvedValue(clientLogin)
  if (why === 'viewer') auth.mockResolvedValue(viewer)
  const kinds = why === 'unknown kind' ? ['drop', 'constructor', null] : KINDS
  for (const kind of kinds as SetupKind[]) expect(await act.requestSetup(kind, account, 1, payloads[kind] ?? {}), String(kind)).toEqual({ ok: false, reason: 'refused' })
  if (why !== 'viewer') expect(t.queries).toEqual([])
  expect(await t.rows()).toEqual([])
  expect(post).not.toHaveBeenCalled()
})
test('an adder can not remove or reopen, an owner can', async () => {
  await t.client('live')
  expect([await reason(ask('remove')), await reason(ask('reopen'))]).toEqual(['refused', 'refused'])
  auth.mockResolvedValue(owner)
  expect(await reason(ask('remove'))).toBe('ok')
  expect(await t.rows()).toMatchObject([{ kind: 'remove', requested_by: 'owner@avenuez.com' }])
})
test('an unreadable people list says try again', async () => {
  await t.pg.exec(`update creative_funnel_people set adders = '7'`)
  expect(await ask('add')).toEqual({ ok: false, reason: 'unavailable' })
})

test('adds one row, starts the job with no body, and answers with the state', async () => {
  const result = await ask('add')
  expect(result).toMatchObject({ ok: true, joined: false, state: { client: null, broken: false, request: { kind: 'add', status: 'waiting', name: 'Client A', requestedBy: 'adder@avenuez.com' } } })
  expect(await t.rows()).toEqual([{ kind: 'add', account_id: account, revision: null, payload: payloads.add, requested_by: 'adder@avenuez.com', status: 'waiting', code: null }])
  expect(post).toHaveBeenCalledExactlyOnceWith(`https://run.googleapis.com/v2/${job}:run`, { method: 'POST', headers: { Authorization: 'Bearer example' }, signal: expect.any(AbortSignal), redirect: 'error' })
})
test('a bad account or payload writes nothing', async () => {
  for (const id of ['', 'act_1', '1; drop table x', null]) expect(await reason(ask('add', null, payloads.add, id as string))).toBe('invalid')
  expect(await reason(ask('add', null, { ...payloads.add, state: 'live' }))).toBe('invalid')
  expect(await t.rows()).toEqual([])
})
test('an account that is already here is not added again', async () => {
  await t.client('live')
  expect(await reason(ask('add'))).toBe('exists')
  await t.pg.exec(`update creative_funnel_clients set state = 'removed'`)
  expect(await reason(ask('add'))).toBe('removed')
  expect(await t.rows()).toEqual([])
})
test('an old revision, a missing client and a wrong state all moved on', async () => {
  expect(await reason(ask('pause'))).toBe('moved_on')
  await t.client('live', {}, { revision: 2 })
  expect(await ask('pause')).toMatchObject({ ok: false, reason: 'moved_on', state: { client: { revision: 2 } } })
  expect(await reason(ask('pause', null))).toBe('moved_on')
  expect(await reason(ask('start', 2))).toBe('moved_on')
  expect(await t.rows()).toEqual([])
})
test('a record that can not be read is never acted on', async () => {
  await t.client('live', '{')
  for (const kind of ['add', 'pause', 'publish'] as const) expect(await reason(ask(kind))).toBe('unavailable')
  expect(await t.rows()).toEqual([])
})
test('a view has to follow the rules and the current lists', async () => {
  await t.client('checking')
  expect(await reason(ask('view', 1, { ...payloads.view, options_version: '0' }))).toBe('options_changed')
  expect(await ask('view', 1, { view: { ...plain, minimum: 1 }, options_version: OPTIONS_VERSION })).toMatchObject({ ok: false, reason: 'invalid', viewErrors: { minimum: expect.any(String) } })
  expect(await t.rows()).toEqual([])
  expect(await reason(ask('view'))).toBe('ok')
  expect(await t.rows()).toMatchObject([{ kind: 'view', revision: 1, payload: payloads.view }])
})

test('two people at once make one row', async () => {
  await t.client('live')
  const [one, two] = await Promise.all([ask('pause'), ask('pause')])
  expect([one, two].map((r) => r.ok && r.joined).sort()).toEqual([false, true])
  expect(await t.rows()).toHaveLength(1)
})
test('joins what is open, starting it again only after it has waited over 5 minutes', async () => {
  await t.client('live')
  await t.request('name', 'running', '1 minute', { beat: '1 minute' })
  expect(await ask('pause')).toMatchObject({ ok: true, joined: true, state: { request: { kind: 'name', status: 'running' } } })
  expect(post).not.toHaveBeenCalled()
  await t.pg.exec(`update creative_funnel_setup set status = 'waiting', beat_at = null, requested_at = now() - interval '4 minutes 50 seconds'`)
  for (let i = 0; i < 5; i++) expect(await ask('name')).toMatchObject({ ok: true, joined: true, state: { request: { status: 'waiting' } } })
  expect(post).not.toHaveBeenCalled()
  await t.pg.exec(`update creative_funnel_setup set requested_at = now() - interval '5 minutes 1 second'`)
  expect(await ask('name')).toMatchObject({ ok: true, joined: true })
  expect(post).toHaveBeenCalledTimes(1)
  expect(await t.rows()).toHaveLength(1)
})
test('closes a dead row first, only for this account', async () => {
  await t.client('live')
  await t.request('name', 'running', '1 hour', { beat: '6 minutes' })
  await t.request('name', 'running', '59 minutes', { beat: '6 minutes', account: '2' })
  expect(await reason(ask('pause'))).toBe('ok')
  expect(await t.rows()).toMatchObject([{ status: 'failed', code: 'stopped' }, { account_id: '2', status: 'running' }, { kind: 'pause', status: 'waiting' }])
})
test.each(['no', 'throws', 'no token'])('a start that fails (%s) closes the row and says so', async (how) => {
  if (how === 'no') post.mockResolvedValue({ ok: false })
  if (how === 'throws') post.mockRejectedValue(new Error('SECRET https://example.com'))
  if (how === 'no token') token.mockRejectedValue(new Error('SECRET'))
  expect(await ask('add')).toMatchObject({ ok: false, reason: 'start_failed', state: { request: { status: 'failed', code: 'start_failed', name: 'Client A' } } })
  expect(await t.rows()).toMatchObject([{ status: 'failed', code: 'start_failed' }])
  expect(JSON.stringify(errors.mock.calls)).not.toContain('SECRET')
})
test('a start that hangs gives up after 10 seconds', async () => {
  const real = AbortSignal.timeout.bind(AbortSignal)
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => real(20))
  token.mockReturnValue(new Promise(() => {}))
  expect(await ask('add')).toMatchObject({ ok: false, reason: 'start_failed' })
  expect(timeout).toHaveBeenCalledWith(10_000)
  expect(errors.mock.calls).toEqual([[expect.stringMatching(/^\[creative-funnel\] start failed account=1000000000000001 request=[0-9a-f-]{36} kind=add reason=timeout$/)]])
})
test.each([
  ['a new request', undefined], ['one started again', '10 minutes'],
])('%s that Google turns down logs which one and why, once', async (_, age) => {
  await t.client('live')
  const said = async () => {
    await t.pg.exec('truncate creative_funnel_setup')
    errors.mockClear()
    // Asked as a pause, while an older name change may be the one waiting. The line names the row that was started.
    const waiting = age && await t.request('name', 'waiting', age)
    expect(await reason(ask('pause'))).toBe('start_failed')
    const { rows } = await t.pg.query<{ id: string }>('select id from creative_funnel_setup')
    expect(rows).toHaveLength(1)
    if (waiting) expect(rows[0].id).toBe(waiting)
    expect(errors.mock.calls).toHaveLength(1)
    return errors.mock.calls[0][0].replace(`account=${account} request=${rows[0].id} kind=${waiting ? 'name' : 'pause'}`, 'WHICH')
  }
  for (const status of [401, 403, 404, 429, 500]) {
    post.mockResolvedValue({ ok: false, status })
    expect(await said()).toBe(`[creative-funnel] start failed WHICH status=${status}`)
  }
  post.mockRejectedValue(new TypeError('SECRET'))
  expect(await said()).toBe('[creative-funnel] start failed WHICH reason=TypeError')
  token.mockRejectedValue(Object.assign(new Error('SECRET'), { code: 'invalid_grant' }))
  expect(await said()).toBe('[creative-funnel] start failed WHICH reason=invalid_grant')
})
test('a start that works logs nothing', async () => {
  expect(await reason(ask('add'))).toBe('ok')
  expect(errors).not.toHaveBeenCalled()
})
test('a job that came up anyway keeps its row', async () => {
  post.mockImplementation(async () => { await t.pg.exec(`update creative_funnel_setup set status = 'running', beat_at = now()`); throw new Error('lost') })
  expect(await ask('add')).toMatchObject({ ok: true, state: { request: { status: 'running' } } })
})
test('a database error is a label in the log and a try again on screen', async () => {
  await t.pg.exec('alter table creative_funnel_clients rename to gone')
  try {
    expect(await ask('add')).toEqual({ ok: false, reason: 'unavailable' })
    expect(errors.mock.calls.flat()).toEqual([expect.stringMatching(/^\[creative-funnel\] setup request failed account=1000000000000001 kind=add reason=\w+$/)])
  } finally { await t.pg.exec('alter table gone rename to creative_funnel_clients') }
})

test('an error before the request is checked logs nothing that was typed', async () => {
  headers.mockRejectedValue(new Error('SECRET'))
  expect(await act.requestSetup('add', 'typed\nby hand', null, payloads.add)).toEqual({ ok: false, reason: 'unavailable' })
  expect(errors.mock.calls).toEqual([['[creative-funnel] setup request failed account=unchecked kind=add reason=Error']])
})

test('no signature or total is ever asked for or answered', async () => {
  await t.client('ready', { draft_view: view, secret: 'KEEP-OUT' })
  await t.pages('creative_funnel_previews')
  const result = await ask('compare')
  expect(result).toMatchObject({ ok: true, state: { preview: { loadId, opens: false, ranges: [{ key: 'last_7' }, { key: 'last_week' }] } } })
  expect(JSON.stringify(result)).not.toMatch(/SECRET|777123|KEEP-OUT|signature|totals/)
  expect(t.queries.join('\n')).not.toMatch(/signature|totals/i)
  expect(t.queries.filter((q) => /^(insert|update|delete)/i.test(q)).every((q) => /^(insert into|update) "creative_funnel_setup"/i.test(q))).toBe(true)
})

test('only an owner saves the people list, with real avenuez.com emails', async () => {
  const now = (await t.pg.query<{ updated_at: Date }>('select updated_at from creative_funnel_people')).rows[0].updated_at.toISOString()
  expect(await act.savePeopleAction('x@avenuez.com', now)).toMatchObject({ ok: false, error: 'Only an owner can change this list.' })
  auth.mockResolvedValue(owner)
  for (const bad of ['x', 'x@example.com', '@avenuez.com', 'a@b@avenuez.com']) expect(await act.savePeopleAction(bad, now)).toMatchObject({ ok: false, error: expect.stringContaining('@avenuez.com') })
  expect(await act.savePeopleAction('x@avenuez.com', null)).toMatchObject({ ok: false, error: expect.stringContaining('Reload') })
  expect(await act.savePeopleAction(' B@avenuez.com\na@avenuez.com, a@avenuez.com', now)).toEqual({ ok: true, adders: ['a@avenuez.com', 'b@avenuez.com'], updatedAt: expect.any(String) })
})
test('an owner can empty the people list, and only owners get in after that', async () => {
  const saved = async () => (await t.pg.query<{ adders: string[]; updated_at: Date }>('select adders, updated_at from creative_funnel_people')).rows[0]
  auth.mockResolvedValue(owner)
  expect(await act.savePeopleAction('', (await saved()).updated_at.toISOString())).toEqual({ ok: true, adders: [], updatedAt: expect.any(String) })
  expect((await saved()).adders).toEqual([])
  expect(await reason(ask('add'))).toBe('ok')
  auth.mockResolvedValue(adder)
  expect(await reason(ask('add'))).toBe('refused')
  auth.mockResolvedValue(owner)
  expect(await act.savePeopleAction('adder@avenuez.com', (await saved()).updated_at.toISOString())).toMatchObject({ ok: true, adders: ['adder@avenuez.com'] })
})

test('with the spending limit reached nothing is saved that our job could never do', async () => {
  limit.mockResolvedValue(true)
  expect(await reason(ask('add'))).toBe('spending_limit')
  await t.client('live')
  expect(await reason(ask('pause'))).toBe('spending_limit')
  expect(await reason(ask('pause', 9))).toBe('moved_on')
  expect(await t.rows()).toEqual([])
  expect(post).not.toHaveBeenCalled()
})
