// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const token = vi.fn(), get = vi.fn()
vi.mock('@/lib/technical-audit/google', () => ({ googleToken: token }))
const { limitReached, morningsOn, spendCap } = await import('./spend-cap')
const setting = 'my-project/0A1B2C-3D4E5F-678901/00000000-1111-2222-3333-444444444444'
const errors = vi.spyOn(console, 'error')
const answer = (outputState?: unknown) => ({ ok: true, status: 200, json: async () => ({ displayName: 'SECRET', spendCap: { outputState } }) })

beforeEach(() => {
  vi.stubEnv('CREATIVE_FUNNEL_SPEND_CAP', setting)
  vi.stubGlobal('fetch', get)
  errors.mockImplementation(() => {})
  token.mockResolvedValue('example')
  get.mockResolvedValue(answer('CONFIGURED'))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetAllMocks() })

test.each([undefined, '', 'my-project', `${setting}/x`, `${setting}?a=b`, setting.replace('my-project', '../x'), setting.replace('0A1B2C', '0a1b2c')])('%s is no setting', (value) => {
  expect(spendCap(value ?? '')).toBeNull()
})

test('asks Google for that one budget, on the project our jobs run in', async () => {
  expect(await limitReached()).toBe(false)
  expect(token).toHaveBeenCalledExactlyOnceWith(['https://www.googleapis.com/auth/cloud-platform'])
  expect(get).toHaveBeenCalledExactlyOnceWith(
    'https://billingbudgets.googleapis.com/v1/billingAccounts/0A1B2C-3D4E5F-678901/budgets/00000000-1111-2222-3333-444444444444',
    { headers: { Authorization: 'Bearer example', 'x-goog-user-project': 'my-project' }, cache: 'no-store', redirect: 'error', signal: expect.any(AbortSignal) },
  )
  expect(errors).not.toHaveBeenCalled()
})

test('is reached only when Google says the cap is enforced', async () => {
  get.mockResolvedValue(answer('ENFORCED'))
  expect(await limitReached()).toBe(true)
  for (const state of ['CONFIGURED', 'AWAITING_NEXT_PERIOD']) {
    get.mockResolvedValue(answer(state))
    expect(await limitReached()).toBe(false)
  }
  expect(errors).not.toHaveBeenCalled()
})

test.each([
  ['refused', () => get.mockResolvedValue({ ok: false, status: 403 }), 'status=403'],
  ['network', () => get.mockRejectedValue(Object.assign(new Error('SECRET'), { code: 'ECONNRESET' })), 'reason=ECONNRESET'],
  ['sign-in', () => token.mockRejectedValue(new Error('SECRET')), 'reason='],
  ['no cap on it', () => get.mockResolvedValue(answer()), 'reason=no_state'],
  ['a state we do not know', () => get.mockResolvedValue(answer('SOMETHING_NEW')), 'reason=no_state'],
  ['not an object', () => get.mockResolvedValue({ ok: true, json: async () => null }), 'reason=no_state'],
])('a read that fails (%s) is not "reached", and is in the log without anything private', async (_, fail, said) => {
  fail()
  expect(await limitReached()).toBe(false)
  expect(errors).toHaveBeenCalledOnce()
  const line = String(errors.mock.calls[0])
  expect(line).toContain('[creative-funnel] spending limit not read')
  expect(line).toContain(said)
  expect(line).not.toMatch(/SECRET|0A1B2C|44444/)
})

test('gives up after 3 seconds, a slow sign-in included', async () => {
  for (const slow of [token, get]) {
    vi.useFakeTimers()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const c = new AbortController()
      setTimeout(() => c.abort(new DOMException('late', 'TimeoutError')), ms)
      return c.signal
    })
    slow.mockReturnValueOnce(new Promise(() => {}))
    const read = limitReached()
    await vi.advanceTimersByTimeAsync(2_999)
    expect(timeout).toHaveBeenCalledWith(3_000)
    await vi.advanceTimersByTimeAsync(1)
    expect(await read).toBe(false)
    expect(String(errors.mock.lastCall)).toContain('reason=timeout')
    timeout.mockRestore()
    vi.useRealTimers()
  }
})

test('a stray space or line end around the setting changes nothing', async () => {
  vi.stubEnv('CREATIVE_FUNNEL_SPEND_CAP', ` ${setting}\n`)
  get.mockResolvedValue(answer('ENFORCED'))
  expect(await limitReached()).toBe(true)
  expect(morningsOn()).toBe(true)
})

test.each([[undefined, false], ['', false], [' \n', false], ['wrong', true], [setting, true]])('with %j the mornings count as on: %s', (value, on) => {
  vi.stubEnv('CREATIVE_FUNNEL_SPEND_CAP', value)
  expect(morningsOn()).toBe(on)
})

test('with no setting nothing is asked. One that is wrong is said in the log', async () => {
  vi.stubEnv('CREATIVE_FUNNEL_SPEND_CAP', '')
  expect(await limitReached()).toBe(false)
  expect(errors).not.toHaveBeenCalled()
  vi.stubEnv('CREATIVE_FUNNEL_SPEND_CAP', 'wrong')
  expect(await limitReached()).toBe(false)
  expect(errors).toHaveBeenCalledExactlyOnceWith('[creative-funnel] spending limit not read reason=setting')
  expect(token).not.toHaveBeenCalled()
  expect(get).not.toHaveBeenCalled()
})
