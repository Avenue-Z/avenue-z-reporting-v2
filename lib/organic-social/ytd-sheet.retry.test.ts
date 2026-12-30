// Google Sheets reads retry once on a passing failure (spec docs/superpowers/specs/2026-12-08-sheets-read-retry-design.md).
// Made-up sheet id, tab and values only. Every test runs on fake timers so the 1 s wait is simulated.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const { getAccessToken } = vi.hoisted(() => ({ getAccessToken: vi.fn(async () => 'tok') }))
vi.mock('google-auth-library', () => ({ GoogleAuth: vi.fn(function () { return { getAccessToken } }) }))
vi.mock('@/lib/cache', () => ({ cached: (...a: unknown[]) => a[2] }))

import { readMonthTabImpl, readSheetTabTitlesImpl, readYtdTab, readYtdTabImpl, YtdSheetReadError } from './ytd-sheet'

const ID = 'TESTSHEETID_abcdefghij0123'
const TAB = 'Test Co Tab'
const ok = () => new Response(JSON.stringify({ values: [['a']] }), { status: 200 })
const status = (s: number) => () => new Response('no', { status: s })
const never = () => new Promise<never>(() => {})
/** A fetch that answers with each responder in turn. */
function seq(...steps: Array<() => Response | Promise<Response>>) {
  let i = 0
  return vi.fn(async () => { const step = steps[Math.min(i, steps.length - 1)]; i += 1; return step() })
}
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.useFakeTimers()
  getAccessToken.mockReset(); getAccessToken.mockImplementation(async () => 'tok')
  process.env.GOOGLE_SERVICE_ACCOUNT_KEY = Buffer.from(JSON.stringify({ client_email: 'x@y.z', private_key: 'k' })).toString('base64')
  vi.unstubAllGlobals()
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { warn.mockRestore(); vi.useRealTimers() })

/** Start a read, move the clock, and return what it settled to (or 'pending'). */
async function settle<T>(p: Promise<T>, ms: number): Promise<T | Error | 'pending'> {
  const caught = p.catch((e: Error) => e)
  await vi.advanceTimersByTimeAsync(ms)
  return Promise.race([caught, Promise.resolve('pending' as const)])
}

test('1. a 503 then a 200: the grid comes back after 2 fetches, with one warn line that names no sheet or tab', async () => {
  const f = seq(status(503), ok); vi.stubGlobal('fetch', f)
  expect(await settle(readYtdTabImpl(ID, TAB), 1000)).toEqual([['a']])
  expect(f).toHaveBeenCalledTimes(2)
  expect(warn).toHaveBeenCalledTimes(1)
  const line = String(warn.mock.calls[0][0])
  expect(line).toBe('[organic-social] google sheet read retry reader=tab status=503')
  expect(line).not.toContain(ID)
  expect(line).not.toContain(TAB)
})

test.each([429, 500, 502, 504])('2. a %i then a 200 recovers with 2 fetches', async (s) => {
  const f = seq(status(s), ok); vi.stubGlobal('fetch', f)
  expect(await settle(readYtdTabImpl(ID, TAB), 1000)).toEqual([['a']])
  expect(f).toHaveBeenCalledTimes(2)
})

test('3. a dropped connection then a 200 recovers with 2 fetches', async () => {
  const f = seq(() => { throw new TypeError('fetch failed') }, ok); vi.stubGlobal('fetch', f)
  expect(await settle(readYtdTabImpl(ID, TAB), 1000)).toEqual([['a']])
  expect(f).toHaveBeenCalledTimes(2)
})

test('4. a 503 twice: throws 503 after exactly 2 fetches', async () => {
  const f = seq(status(503)); vi.stubGlobal('fetch', f)
  const e = await settle(readYtdTabImpl(ID, TAB), 5000)
  expect(e).toBeInstanceOf(YtdSheetReadError)
  expect((e as YtdSheetReadError).status).toBe('503')
  expect(f).toHaveBeenCalledTimes(2)
})

test.each([400, 401, 403, 404])('5. a %i is final: 1 fetch, throws that status', async (s) => {
  const f = seq(status(s)); vi.stubGlobal('fetch', f)
  const e = await settle(readYtdTabImpl(ID, TAB), 5000)
  expect((e as YtdSheetReadError).status).toBe(String(s))
  expect(f).toHaveBeenCalledTimes(1)
  expect(warn).not.toHaveBeenCalled()
})

test('5b. a month tab answering 400 is still "gone" after 1 fetch', async () => {
  const f = seq(status(400)); vi.stubGlobal('fetch', f)
  expect(await settle(readMonthTabImpl(ID, 'November 2026'), 5000)).toBe('gone')
  expect(f).toHaveBeenCalledTimes(1)
})

test('6. a malformed answer is final: 1 fetch', async () => {
  const f = seq(() => new Response(JSON.stringify({ values: 'x' }), { status: 200 })); vi.stubGlobal('fetch', f)
  expect(((await settle(readYtdTabImpl(ID, TAB), 5000)) as YtdSheetReadError).status).toBe('malformed')
  expect(f).toHaveBeenCalledTimes(1)
})

test('7. a token failure is final: "auth", one token request, no fetch', async () => {
  getAccessToken.mockImplementation(async () => { throw new Error('token endpoint down') })
  const f = seq(ok); vi.stubGlobal('fetch', f)
  expect(((await settle(readYtdTabImpl(ID, TAB), 5000)) as YtdSheetReadError).status).toBe('auth')
  expect(getAccessToken).toHaveBeenCalledTimes(1)
  expect(f).not.toHaveBeenCalled()
})

test('8. a first fetch that hangs ends as "timeout" at 10 s, with no second fetch and no timer left', async () => {
  const f = vi.fn(never); vi.stubGlobal('fetch', f)
  const e = await settle(readYtdTabImpl(ID, TAB), 10_000)
  expect((e as YtdSheetReadError).status).toBe('timeout')
  await vi.advanceTimersByTimeAsync(2000)
  expect(f).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

test('9. a 503 that arrives at 9.5 s: "timeout" at 10 s, and the second fetch never starts', async () => {
  const f = seq(() => new Promise<Response>((r) => setTimeout(() => r(new Response('no', { status: 503 })), 9500)), ok)
  vi.stubGlobal('fetch', f)
  const p = readYtdTabImpl(ID, TAB)
  expect(await settle(p, 9999)).toBe('pending')
  const e = await settle(p, 1)
  expect((e as YtdSheetReadError).status).toBe('timeout')
  await vi.advanceTimersByTimeAsync(2000)
  expect(f).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

test('9b. the wait is 1000 ms: one fetch at 999 ms, the second at 1000 ms', async () => {
  const f = seq(status(503), ok); vi.stubGlobal('fetch', f)
  const p = readYtdTabImpl(ID, TAB)
  await vi.advanceTimersByTimeAsync(999)
  expect(f).toHaveBeenCalledTimes(1)
  expect(await settle(p, 1)).toEqual([['a']])
  expect(f).toHaveBeenCalledTimes(2)
})

test('10. a 503 then a retry that hangs: "timeout" at 10 s after exactly 2 fetches, no timer left', async () => {
  const f = seq(status(503), never); vi.stubGlobal('fetch', f)
  const e = await settle(readYtdTabImpl(ID, TAB), 10_000)
  expect((e as YtdSheetReadError).status).toBe('timeout')
  await vi.advanceTimersByTimeAsync(2000)
  expect(f).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})

test('11. the titles read retries too: a 503 then the titles; a 403 is 1 fetch', async () => {
  const titles = () => new Response(JSON.stringify({ sheets: [{ properties: { title: 'November 2026' } }] }), { status: 200 })
  const f = seq(status(503), titles); vi.stubGlobal('fetch', f)
  expect(await settle(readSheetTabTitlesImpl(ID), 1000)).toEqual(['November 2026'])
  expect(f).toHaveBeenCalledTimes(2)
  expect(String(warn.mock.calls[0][0])).toBe('[organic-social] google sheet read retry reader=titles status=503')
  const g = seq(status(403)); vi.stubGlobal('fetch', g)
  expect(((await settle(readSheetTabTitlesImpl(ID), 5000)) as YtdSheetReadError).status).toBe('403')
  expect(g).toHaveBeenCalledTimes(1)
})

test('12. two reads of one tab in flight share the retry: 2 fetches in total, both get the grid', async () => {
  const f = seq(status(503), ok); vi.stubGlobal('fetch', f)
  const a = readYtdTab(ID, TAB), b = readYtdTab(ID, TAB)
  await vi.advanceTimersByTimeAsync(1000)
  expect(await Promise.all([a, b])).toEqual([[['a']], [['a']]])
  expect(f).toHaveBeenCalledTimes(2)
})

