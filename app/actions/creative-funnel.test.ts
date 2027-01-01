// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { job, staff, testQueue } from '@/lib/creative-funnel/refresh-fixtures'

const queue = testQueue()
const { pg, add, rows, queries } = queue
const auth = vi.fn(), headers = vi.fn(), token = vi.fn(), post = vi.fn(), limit = vi.fn()
vi.mock('@/lib/db/client', () => ({ db: queue.db }))
vi.mock('@/auth', () => ({ auth }))
vi.mock('next/headers', () => ({ headers }))
vi.mock('@/lib/technical-audit/google', () => ({ googleToken: token }))
vi.mock('@/lib/creative-funnel/spend-cap', () => ({ limitReached: limit }))
let pull: typeof import('./creative-funnel').pullNewNumbers

beforeAll(async () => {
  await queue.setup()
  pull = (await import('./creative-funnel')).pullNewNumbers
}, 20_000)
beforeEach(async () => {
  await queue.reset()
  vi.stubEnv('CREATIVE_FUNNEL_REFRESH_JOB', job)
  vi.stubGlobal('fetch', post)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  headers.mockResolvedValue(new Headers({ origin: 'https://example.com', host: 'example.com' }))
  auth.mockResolvedValue(staff)
  token.mockResolvedValue('example')
  limit.mockResolvedValue(false)
  post.mockResolvedValue({ ok: true })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})
afterAll(async () => { await pg.close() })

test.each(['off', 'malformed', 'wrong host', 'signed out', 'client', 'no email'])('refuses %s before a read', async (why) => {
  if (why === 'off') vi.stubEnv('CREATIVE_FUNNEL_REFRESH_JOB', undefined)
  if (why === 'malformed') vi.stubEnv('CREATIVE_FUNNEL_REFRESH_JOB', job + '?bad')
  if (why === 'wrong host') headers.mockResolvedValue(new Headers({ origin: 'https://other.example.com', host: 'example.com' }))
  if (why === 'signed out') auth.mockResolvedValue(null)
  if (why === 'client') auth.mockResolvedValue({ user: { ...staff.user, role: 'CLIENT_ADMIN' } })
  if (why === 'no email') auth.mockResolvedValue({ user: { role: staff.user.role } })
  expect(await pull('a')).toEqual({ ok: false, reason: 'refused' })
  expect(queries).toEqual([])
  expect(token).not.toHaveBeenCalled()
})

test('a client without reports cannot close a dead runner or press', async () => {
  await add('running', '10 minutes')
  expect(await pull('b')).toEqual({ ok: false, reason: 'unknown_client' })
  expect(await rows()).toMatchObject([{ status: 'running' }])
  expect(queries.join(' ')).not.toContain('creative_funnel_refreshes')
  expect(token).not.toHaveBeenCalled()
})

test('two simultaneous presses return the same row and the insert loser never starts another job', async () => {
  const [one, two] = await Promise.all([pull('a'), pull('a')])
  expect(one).toEqual(two)
  expect(one).toMatchObject({ ok: true, row: { status: 'waiting', requestedBy: 'me@example.com', kind: 'numbers' } })
  expect(await rows()).toMatchObject([{ status: 'waiting', requested_by: 'me@example.com', kind: 'numbers' }])
  expect(token).toHaveBeenCalledExactlyOnceWith(['https://www.googleapis.com/auth/cloud-platform'])
  expect(post).toHaveBeenCalledExactlyOnceWith(`https://run.googleapis.com/v2/${job}:run`, {
    method: 'POST', headers: { Authorization: 'Bearer example' }, signal: expect.any(AbortSignal), redirect: 'error',
  })
})

test.each([
  ['running', '0 minutes', 0], ['waiting', '0 minutes', 0], ['waiting', '4 minutes 50 seconds', 0], ['waiting', '5 minutes 1 second', 1],
])('joins %s asked for %s ago before looking at limits, with %i starts', async (status, age, starts) => {
  await add('done', '10 minutes', 'schedule')
  await add(status, age)
  expect(await pull('a')).toMatchObject({ ok: true, row: { status } })
  expect(post).toHaveBeenCalledTimes(starts)
  expect(await rows()).toHaveLength(2)
})

test('pressing again and again on a fresh wait never starts another job', async () => {
  expect(await pull('a')).not.toHaveProperty('joined')
  for (let i = 0; i < 4; i++) expect(await pull('a')).toMatchObject({ ok: true, joined: true, row: { status: 'waiting' } })
  expect(post).toHaveBeenCalledOnce()
  expect(await rows()).toHaveLength(1)
})

test('a wait behind another client is joined without a start, however old, until nothing is ahead', async () => {
  await add('running', '1 minute', 'schedule', null, 'b')
  await add('waiting', '20 minutes')
  for (let i = 0; i < 5; i++) expect(await pull('a')).toMatchObject({ ok: true, row: { status: 'waiting', behind: true } })
  expect(token).not.toHaveBeenCalled()
  expect(post).not.toHaveBeenCalled()
  await pg.exec("update creative_funnel_refreshes set status = 'done', finished_at = now() where client_slug = 'b'")
  const restarted = await pull('a')
  expect(restarted).toMatchObject({ ok: true, row: { status: 'waiting', behind: false } })
  expect(restarted).not.toHaveProperty('joined')
  expect(post).toHaveBeenCalledOnce()
})

test('a second person joins a start that worked, even when Google would now refuse', async () => {
  expect(await pull('a')).toMatchObject({ ok: true })
  post.mockResolvedValue({ ok: false, status: 503 })
  auth.mockResolvedValue({ user: { ...staff.user, email: 'other@example.com' } })
  expect(await pull('a')).toMatchObject({ ok: true, row: { status: 'waiting', requestedBy: 'me@example.com' } })
  expect(post).toHaveBeenCalledOnce()
})

test.each(['schedule', 'me@example.com'])('last completion by %s limits for an hour from finish', async (who) => {
  await add('done', '10 minutes', who)
  await pg.exec("update creative_funnel_refreshes set requested_at = now() - interval '4 hours'")
  const result = await pull('a')
  expect(result).toMatchObject({ ok: false, reason: 'limit', until: expect.any(Number) })
  if (!result.ok) expect(Math.abs(result.until! - Date.now() - 50 * 60_000)).toBeLessThan(5000)
  expect(post).not.toHaveBeenCalled()
})

test('three qualifying attempts in the hour set a retry time, even with a later failure', async () => {
  for (const minutes of [47, 25, 12]) await add('failed', minutes + ' minutes')
  await add('failed', '3 minutes', 'schedule')
  await add('failed', '1 minute', 'me@example.com', 'start_failed')
  const result = await pull('a')
  expect(result).toMatchObject({ ok: false, reason: 'limit' })
  if (!result.ok) expect(Math.abs(result.until! - Date.now() - 13 * 60_000)).toBeLessThan(5000)
  expect(post).not.toHaveBeenCalled()
})

test.each(['start_failed', 'meta_unavailable', 'checks_failed', 'zero_results', 'setup', 'access', 'save_failed', 'stopped', 'other'])(
  'can press immediately after %s', async (code) => {
    await add('failed', '1 minute', 'me@example.com', code)
    expect(await pull('a')).toMatchObject({ ok: true, row: { status: 'waiting' } })
    expect(post).toHaveBeenCalledTimes(1)
  })

test('closes a dead wait and any stalled runner but leaves other waits alone', async () => {
  await add('waiting', '5 hours', 'schedule', null, 'b')
  await add('waiting', '4 hours')
  await add('running', '10 minutes', 'schedule', null, 'c')
  expect(await pull('a')).toMatchObject({ ok: true, row: { status: 'waiting', behind: false } })
  expect(await rows()).toMatchObject([
    { status: 'waiting' },
    { status: 'failed', error: 'stopped', finished_at: expect.any(Date) },
    { status: 'failed', error: 'stopped', finished_at: expect.any(Date) },
    { status: 'waiting' },
  ])
})

test('a fresh beat keeps a runner alive even with an old start', async () => {
  await add('running', '30 minutes')
  await pg.exec('update creative_funnel_refreshes set beat_at = now()')
  expect(await pull('a')).toMatchObject({ ok: true, row: { status: 'running' } })
  expect(post).not.toHaveBeenCalled()
})

test('a failed restart leaves the existing row waiting', async () => {
  await add('waiting', '10 minutes')
  post.mockResolvedValue({ ok: false })
  expect(await pull('a')).toEqual({ ok: false, reason: 'start_failed' })
  expect(await rows()).toMatchObject([{ status: 'waiting', error: null }])
})

test('only the creator can fail its own waiting row, and those rows never count against the limit', async () => {
  post.mockResolvedValue({ ok: false })
  for (let i = 0; i < 4; i++) expect(await pull('a')).toEqual({ ok: false, reason: 'start_failed' })
  expect(await rows()).toMatchObject(Array(4).fill({ status: 'failed', error: 'start_failed', finished_at: expect.any(Date) }))
})

test.each(['running', 'done'])('a lost reply after the worker reached %s cannot overwrite it', async (status) => {
  post.mockImplementation(async () => {
    await pg.query("update creative_funnel_refreshes set status = $1, started_at = now() where status = 'waiting'", [status])
    throw new Error('private')
  })
  expect(await pull('a')).toMatchObject({ ok: true, row: { status, error: null } })
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('private')
})

test.each([
  ['a new press', undefined], ['a restart', '10 minutes'],
])('%s that fails logs the client and why, once', async (_, age) => {
  const said = vi.mocked(console.error)
  const failing = async () => {
    await queue.reset()
    said.mockClear()
    if (age) await add('waiting', age)
    expect(await pull('a')).toEqual({ ok: false, reason: 'start_failed' })
    return said.mock.calls
  }
  for (const status of [401, 403, 404, 429, 500]) {
    post.mockResolvedValue({ ok: false, status })
    expect(await failing()).toEqual([[`[creative-funnel] start failed client=a status=${status}`]])
  }
  post.mockRejectedValue(new TypeError('private'))
  expect(await failing()).toEqual([['[creative-funnel] start failed client=a reason=TypeError']])
  token.mockRejectedValue(Object.assign(new Error('private'), { code: 'invalid_grant' }))
  expect(await failing()).toEqual([['[creative-funnel] start failed client=a reason=invalid_grant']])
  token.mockResolvedValue(null)
  expect(await failing()).toEqual([['[creative-funnel] start failed client=a reason=no_token']])
})

test('a start that works logs nothing', async () => {
  expect(await pull('a')).toMatchObject({ ok: true })
  expect(console.error).not.toHaveBeenCalled()
})

// AbortSignal.timeout runs on a clock the fake timers can't move, so this puts the same deadline on one they can.
function fakeDeadline() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(new DOMException('private', 'TimeoutError')), ms)
    return controller.signal
  })
}

test.each(['token', 'post'])('one ten second deadline covers a slow %s', async (slow) => {
  fakeDeadline()
  let release!: (value: string) => void
  token.mockImplementation(() => new Promise<string>((resolve) => { release = resolve }))
  post.mockImplementation(() => new Promise(() => {}))
  const pending = pull('a')
  await vi.waitUntil(() => token.mock.calls.length > 0)
  await vi.advanceTimersByTimeAsync(9000)
  if (slow === 'post') release('example')
  await vi.advanceTimersByTimeAsync(1000)
  expect(await pending).toEqual({ ok: false, reason: 'start_failed' })
  release('late')
  await Promise.resolve()
  if (slow === 'token') expect(post).not.toHaveBeenCalled()
  else expect(post.mock.calls[0][1].signal.aborted).toBe(true)
  expect(await rows()).toMatchObject([{ status: 'failed', error: 'start_failed' }])
  expect(console.error).toHaveBeenCalledExactlyOnceWith('[creative-funnel] start failed client=a reason=timeout')
})

test('an aborted request that rejects first is still a timeout in the log', async () => {
  fakeDeadline()
  post.mockImplementation((_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('private', 'AbortError')))
  }))
  const pending = pull('a')
  await vi.waitUntil(() => post.mock.calls.length > 0)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await pending).toEqual({ ok: false, reason: 'start_failed' })
  expect(console.error).toHaveBeenCalledExactlyOnceWith('[creative-funnel] start failed client=a reason=timeout')
})

test('an unreadable queue returns unavailable and logs only the label', async () => {
  await pg.exec('alter table creative_funnel_refreshes rename to offline')
  try {
    expect(await pull('a')).toEqual({ ok: false, reason: 'unavailable' })
    expect(console.error).toHaveBeenCalledExactlyOnceWith('[creative-funnel] pull failed reason=42P01')
    expect(post).not.toHaveBeenCalled()
  } finally {
    await pg.exec('alter table offline rename to creative_funnel_refreshes')
  }
})

test('with client setup on, a live client pulls as before', async () => {
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', job)
  await queue.client('live')
  expect(await pull('a')).toMatchObject({ ok: true, row: { status: 'waiting' } })
  expect(post).toHaveBeenCalledOnce()
})

test.each([['paused', 'paused'], ['removed', 'unknown_client'], ['checking', 'unknown_client'], [null, 'unknown_client']] as const)('with client setup on, a client that is %s starts nothing', async (state, reason) => {
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', job)
  if (state) await queue.client(state)
  await add('waiting', '6 minutes')
  const before = await rows()
  expect(await pull('a')).toEqual({ ok: false, reason })
  expect(await rows()).toEqual(before)
  expect(token).not.toHaveBeenCalled()
  expect(post).not.toHaveBeenCalled()
})

test('a client removed while its job is starting still gets its answer', async () => {
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', job)
  await queue.client('live')
  post.mockImplementation(async () => { await queue.client('removed'); return { ok: true } })
  expect(await pull('a')).toMatchObject({ ok: true, row: { status: 'waiting' } })
  expect(console.error).not.toHaveBeenCalled()
})

test('with client setup off, the clients table is never read', async () => {
  await queue.client('removed')
  queries.length = 0
  expect(await pull('a')).toMatchObject({ ok: true })
  expect(queries.join()).not.toContain('creative_funnel_clients')
})

test('a press on a paused client still closes its own dead wait, so starting it again is not held up', async () => {
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', job)
  await queue.client('paused')
  await add('waiting', '4 hours')
  expect(await pull('a')).toEqual({ ok: false, reason: 'paused' })
  expect(await rows()).toMatchObject([{ status: 'failed', error: 'stopped' }])
  expect(post).not.toHaveBeenCalled()
})

test('with the spending limit reached a press says so, and leaves nothing waiting that could never start', async () => {
  limit.mockResolvedValue(true)
  expect(await pull('a')).toEqual({ ok: false, reason: 'spending_limit' })
  expect(await rows()).toEqual([])
  await add('waiting', '6 minutes')
  expect(await pull('a')).toEqual({ ok: false, reason: 'spending_limit' })
  expect(await rows()).toHaveLength(1)
  expect(post).not.toHaveBeenCalled()
})

test('a press that starts nothing does not ask about the limit', async () => {
  await add('running')
  expect(await pull('a')).toMatchObject({ ok: true })
  await queue.reset()
  await add('done', '10 minutes')
  expect(await pull('a')).toMatchObject({ ok: false, reason: 'limit' })
  expect(limit).not.toHaveBeenCalled()
})
