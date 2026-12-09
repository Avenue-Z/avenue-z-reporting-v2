import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// On 9 Dec 2026 Peec answered a burst of Renaissance requests with 429 Too Many Requests (staging and production share
// one customer token). peecPost had no retry, so one 429 failed the whole AEO overview and the page read "No AEO
// provider is configured". peecPost and peecGet now cap their own in-flight requests and retry a 429.
import { PEEC_MAX_IN_FLIGHT, PEEC_429_RETRIES, PEEC_REQUEST_TIMEOUT_MS } from './client'

// The in-flight count and queue live in the module, so each test gets a fresh copy: one test that fails half-way
// cannot leave slots held for the next.
let peecPost: typeof import('./client').peecPost
let peecGet: typeof import('./client').peecGet

const ok = () => new Response(JSON.stringify({ data: [] }), { status: 200 })
const tooMany = (retryAfter?: string, reset?: string) =>
  new Response('Too Many Requests', {
    status: 429,
    headers: {
      ...(retryAfter === undefined ? {} : { 'retry-after': retryAfter }),
      ...(reset === undefined ? {} : { 'x-ratelimit-reset': reset }),
    },
  })

beforeEach(async () => {
  vi.resetModules()
  ;({ peecPost, peecGet } = await import('./client'))
  vi.useFakeTimers()
  vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'test-key')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('peecPost on a 429', () => {
  it('waits Retry-After and retries, then returns the data', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany('3')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = peecPost('/reports/brands', {}, 'proj')
    await vi.advanceTimersByTimeAsync(2_999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(p).resolves.toEqual({ data: [] })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('with no Retry-After header, backs off 1 s, then 2 s, then 4 s (at the low end of the jitter)', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(tooMany())
      .mockResolvedValueOnce(tooMany())
      .mockResolvedValueOnce(tooMany())
      .mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = peecPost('/reports/brands', {}, 'proj')
    await vi.advanceTimersByTimeAsync(999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1_999)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(3_999)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1)
    await expect(p).resolves.toEqual({ data: [] })
  })

  it('jitters the backoff, so calls refused together do not all retry together', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = peecPost('/reports/brands', {}, 'proj')
    await vi.advanceTimersByTimeAsync(1_499)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(p).resolves.toEqual({ data: [] })
  })

  it('waits exactly Retry-After when Peec sends it, with no jitter', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany('2')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = peecPost('/reports/brands', {}, 'proj')
    await vi.advanceTimersByTimeAsync(2_000)
    await expect(p).resolves.toEqual({ data: [] })
  })

  it('with no Retry-After, waits for X-RateLimit-Reset (the header Peec documents)', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany(undefined, '5')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = peecPost('/reports/brands', {}, 'proj')
    await vi.advanceTimersByTimeAsync(4_999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(p).resolves.toEqual({ data: [] })
  })

  it('prefers Retry-After over X-RateLimit-Reset when Peec sends both', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany('2', '9')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = peecPost('/reports/brands', {}, 'proj')
    await vi.advanceTimersByTimeAsync(2_000)
    await expect(p).resolves.toEqual({ data: [] })
  })

  it('caps a long X-RateLimit-Reset at 10 s', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany(undefined, '45')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = peecPost('/reports/brands', {}, 'proj')
    await vi.advanceTimersByTimeAsync(9_999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(p).resolves.toEqual({ data: [] })
  })

  it('waits at least 1 s, even for Retry-After: 0', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany('0')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = peecPost('/reports/brands', {}, 'proj')
    await vi.advanceTimersByTimeAsync(999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(p).resolves.toEqual({ data: [] })
  })

  it('caps a long Retry-After at 10 s', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany('120')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = peecPost('/reports/brands', {}, 'proj')
    await vi.advanceTimersByTimeAsync(10_000)
    await expect(p).resolves.toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('gives up after the retry budget and throws the same error as before', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => tooMany('1'))
    vi.stubGlobal('fetch', fetchMock)
    const p = peecPost('/reports/brands', {}, 'proj')
    const settled = expect(p).rejects.toThrow('Peec.AI API error 429: /reports/brands')
    await vi.advanceTimersByTimeAsync(PEEC_429_RETRIES * 1_000)
    await settled
    expect(fetchMock).toHaveBeenCalledTimes(1 + PEEC_429_RETRIES)
    expect(console.error).toHaveBeenCalledWith('[peec] 429 /reports/brands:', 'Too Many Requests')
  })

  it('does not retry other errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('nope', { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(peecPost('/reports/brands', {}, 'proj')).rejects.toThrow('Peec.AI API error 500: /reports/brands')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('an abort during the retry wait rejects at once and sends no second request', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany('5')).mockResolvedValue(ok())
    vi.stubGlobal('fetch', fetchMock)
    const ctrl = new AbortController()
    const p = peecPost('/reports/brands', {}, 'proj', ctrl.signal)
    const settled = expect(p).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(1_000)
    ctrl.abort()
    await settled
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('peecGet on a 429', () => {
  it('retries too', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany('1')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = peecGet('/projects')
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(p).resolves.toEqual({ data: [] })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('Peec concurrency', () => {
  it(`never has more than ${PEEC_MAX_IN_FLIGHT} requests in flight, and every caller still gets its answer`, async () => {
    let inFlight = 0
    let peak = 0
    const release: (() => void)[] = []
    vi.stubGlobal('fetch', vi.fn(() => {
      inFlight++
      peak = Math.max(peak, inFlight)
      return new Promise<Response>((resolve) => release.push(() => { inFlight--; resolve(ok()) }))
    }))
    const total = PEEC_MAX_IN_FLIGHT * 3
    let settled = 0
    const calls = Array.from({ length: total }, (_, i) =>
      (i % 2 ? peecGet(`/projects?${i}`) : peecPost(`/reports/brands?${i}`, {}, 'proj')).finally(() => { settled++ }))
    for (let round = 0; round < 50 && settled < total; round++) {
      await vi.advanceTimersByTimeAsync(10)
      expect(inFlight).toBeLessThanOrEqual(PEEC_MAX_IN_FLIGHT)
      release.splice(0).forEach((r) => r())
    }
    await expect(Promise.all(calls)).resolves.toHaveLength(total)
    expect(peak).toBe(PEEC_MAX_IN_FLIGHT)
  })

  it('a request aborted while queued rejects, is never sent, and does not hold a slot', async () => {
    const release: (() => void)[] = []
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => release.push(() => resolve(ok()))))
    vi.stubGlobal('fetch', fetchMock)
    const holders = Array.from({ length: PEEC_MAX_IN_FLIGHT }, () => peecPost('/reports/brands', {}, 'proj'))
    const ctrl = new AbortController()
    const queued = peecPost('/reports/domains', {}, 'proj', ctrl.signal)
    const queuedSettled = expect(queued).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(10)
    ctrl.abort()
    await queuedSettled
    release.splice(0).forEach((r) => r())
    await Promise.all(holders)
    expect(fetchMock).toHaveBeenCalledTimes(PEEC_MAX_IN_FLIGHT)
    // Every slot is free again: a full set of new calls all start at once.
    const next = Array.from({ length: PEEC_MAX_IN_FLIGHT }, () => peecPost('/reports/brands', {}, 'proj'))
    await vi.advanceTimersByTimeAsync(10)
    expect(fetchMock).toHaveBeenCalledTimes(PEEC_MAX_IN_FLIGHT * 2)
    release.splice(0).forEach((r) => r())
    await expect(Promise.all(next)).resolves.toHaveLength(PEEC_MAX_IN_FLIGHT)
  })

  it('a caller aborted just as it is handed a slot never sends its request', async () => {
    const release: (() => void)[] = []
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => release.push(() => resolve(new Response('x', { status: 500 })))))
    vi.stubGlobal('fetch', fetchMock)
    const ctrl = new AbortController()
    let armed = true
    // The holder logs its 500 just before it gives its slot to the queued caller; a microtask queued here runs after that
    // hand-over and before the queued caller resumes: the gap the abort must not slip through.
    vi.mocked(console.error).mockImplementation(() => {
      if (armed) { armed = false; queueMicrotask(() => ctrl.abort()) }
    })
    const holders = Array.from({ length: PEEC_MAX_IN_FLIGHT }, () => expect(peecPost('/reports/brands', {}, 'proj')).rejects.toThrow())
    const queued = peecPost('/reports/domains', {}, 'proj', ctrl.signal)
    const queuedSettled = expect(queued).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(10)
    release.shift()!()
    await queuedSettled
    expect(fetchMock).toHaveBeenCalledTimes(PEEC_MAX_IN_FLIGHT)
    release.splice(0).forEach((r) => r())
    await Promise.all(holders)
    // The slot the aborted caller was handed went back: a full set of new calls, held open, all start at once.
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => release.push(() => resolve(ok()))))
    const next = Array.from({ length: PEEC_MAX_IN_FLIGHT }, () => peecPost('/reports/brands', {}, 'proj'))
    await vi.advanceTimersByTimeAsync(10)
    expect(fetchMock).toHaveBeenCalledTimes(PEEC_MAX_IN_FLIGHT * 2)
    release.splice(0).forEach((r) => r())
    await expect(Promise.all(next)).resolves.toHaveLength(PEEC_MAX_IN_FLIGHT)
  })

  it('failed requests free their slots: after a full set of failures, the next call still runs', async () => {
    const fetchMock = vi.fn()
    for (let i = 0; i < PEEC_MAX_IN_FLIGHT; i++) fetchMock.mockRejectedValueOnce(new Error('network'))
    fetchMock.mockImplementation(async () => ok())
    vi.stubGlobal('fetch', fetchMock)
    const failures = Array.from({ length: PEEC_MAX_IN_FLIGHT }, () => expect(peecPost('/reports/brands', {}, 'proj')).rejects.toThrow('network'))
    await vi.advanceTimersByTimeAsync(10)
    await Promise.all(failures)
    const next = peecPost('/reports/brands', {}, 'proj')
    await vi.advanceTimersByTimeAsync(10)
    await expect(next).resolves.toBeTruthy()
  })

  it('a request waiting out a 429 gives its slot back, so other requests run meanwhile', async () => {
    const fetchMock = vi.fn()
    for (let i = 0; i < PEEC_MAX_IN_FLIGHT; i++) fetchMock.mockResolvedValueOnce(tooMany('5'))
    fetchMock.mockImplementation(async () => ok())
    vi.stubGlobal('fetch', fetchMock)
    const refused = Array.from({ length: PEEC_MAX_IN_FLIGHT }, () => peecPost('/reports/brands', {}, 'proj'))
    await vi.advanceTimersByTimeAsync(10)
    const other = peecPost('/reports/domains', {}, 'proj')
    await vi.advanceTimersByTimeAsync(10)
    await expect(other).resolves.toBeTruthy() // well before the 5 s waits end
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(Promise.all(refused)).resolves.toHaveLength(PEEC_MAX_IN_FLIGHT)
  })
})

describe('Peec hung requests', () => {
  // A fetch that never answers until its signal aborts, as a stalled vendor connection would.
  const hang = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true })
  }))

  it('an attempt with no caller signal is cut off, and its slot freed, after PEEC_REQUEST_TIMEOUT_MS', async () => {
    const fetchMock = vi.fn(hang)
    vi.stubGlobal('fetch', fetchMock)
    const hung = Array.from({ length: PEEC_MAX_IN_FLIGHT }, () => expect(peecPost('/reports/brands', {}, 'proj')).rejects.toThrow())
    await vi.advanceTimersByTimeAsync(10)
    fetchMock.mockImplementation(async () => ok())
    const next = peecPost('/reports/domains', {}, 'proj')
    await vi.advanceTimersByTimeAsync(PEEC_REQUEST_TIMEOUT_MS - 100)
    expect(fetchMock).toHaveBeenCalledTimes(PEEC_MAX_IN_FLIGHT) // still queued behind the hung ones
    await vi.advanceTimersByTimeAsync(200)
    await Promise.all(hung)
    await expect(next).resolves.toBeTruthy()
  })

  it("the caller's own abort still cancels an attempt in flight", async () => {
    const fetchMock = vi.fn(hang)
    vi.stubGlobal('fetch', fetchMock)
    const ctrl = new AbortController()
    const p = peecGet('/projects', {}, undefined, ctrl.signal)
    const settled = expect(p).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(10)
    expect(fetchMock).toHaveBeenCalledTimes(1) // the attempt really is in flight
    ctrl.abort()
    await settled
  })
})

describe('Peec error logging', () => {
  it('logs at most 500 characters of an error body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x'.repeat(5_000), { status: 500 })))
    await expect(peecGet('/projects')).rejects.toThrow('Peec.AI API error 500: /projects')
    const logged = String((console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][1])
    expect(logged.length).toBeLessThanOrEqual(500)
  })
})
