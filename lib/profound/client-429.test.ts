import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Profound answers 429 "Too many concurrent report requests for this credential. Retry after 5 seconds." when one
// credential has too many reports in flight. The AEO Overview v2 page sends several at once, so on staging every
// Profound-view load failed five sections. profoundPost now caps its own in-flight requests and retries a 429.
import { PROFOUND_MAX_IN_FLIGHT, PROFOUND_429_RETRIES, PROFOUND_REQUEST_TIMEOUT_MS } from './client'

// The in-flight count and queue live in the module, so each test gets a fresh copy: one test that fails half-way
// cannot leave slots held for the next.
let profoundPost: typeof import('./client').profoundPost

const ok = () => new Response(JSON.stringify({ info: {}, data: [] }), { status: 200 })
const tooMany = (retryAfter?: string) =>
  new Response('{"detail":"Too many concurrent report requests for this credential. Retry after 5 seconds."}', {
    status: 429,
    headers: retryAfter === undefined ? {} : { 'retry-after': retryAfter },
  })

beforeEach(async () => {
  vi.resetModules()
  ;({ profoundPost } = await import('./client'))
  vi.useFakeTimers()
  vi.stubEnv('PROFOUND_AI_ACCESS_TOKEN', 'test-key')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('profoundPost on a 429', () => {
  it('waits Retry-After and retries, then returns the data', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany('3')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = profoundPost('/v1/reports/visibility', {})
    await vi.advanceTimersByTimeAsync(2_999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(p).resolves.toEqual({ info: {}, data: [] })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('with no Retry-After header, waits the 5 s Profound names in its message', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = profoundPost('/v1/reports/citations', {})
    await vi.advanceTimersByTimeAsync(4_999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(p).resolves.toBeTruthy()
  })

  it('waits at least 1 s, even for Retry-After: 0', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany('0')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = profoundPost('/v1/reports/visibility', {})
    await vi.advanceTimersByTimeAsync(999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(p).resolves.toBeTruthy()
  })

  it('caps a long Retry-After at 10 s', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany('120')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const p = profoundPost('/v1/reports/visibility', {})
    await vi.advanceTimersByTimeAsync(10_000)
    await expect(p).resolves.toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('gives up after the retry budget and throws the same error as before', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => tooMany('1'))
    vi.stubGlobal('fetch', fetchMock)
    const p = profoundPost('/v1/reports/visibility', {})
    const settled = expect(p).rejects.toThrow('Profound API error 429: /v1/reports/visibility')
    await vi.advanceTimersByTimeAsync(PROFOUND_429_RETRIES * 1_000)
    await settled
    expect(fetchMock).toHaveBeenCalledTimes(1 + PROFOUND_429_RETRIES)
  })

  it('does not retry other errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('nope', { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(profoundPost('/v1/reports/visibility', {})).rejects.toThrow('Profound API error 500')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('profoundPost concurrency', () => {
  it(`never has more than ${PROFOUND_MAX_IN_FLIGHT} requests in flight, and every caller still gets its answer`, async () => {
    let inFlight = 0
    let peak = 0
    const release: (() => void)[] = []
    vi.stubGlobal('fetch', vi.fn(() => {
      inFlight++
      peak = Math.max(peak, inFlight)
      return new Promise<Response>((resolve) => release.push(() => { inFlight--; resolve(ok()) }))
    }))
    const total = PROFOUND_MAX_IN_FLIGHT * 3
    let settled = 0
    const calls = Array.from({ length: total }, (_, i) =>
      profoundPost(`/v1/reports/visibility?${i}`, {}).finally(() => { settled++ }))
    for (let round = 0; round < 50 && settled < total; round++) {
      await vi.advanceTimersByTimeAsync(10)
      expect(inFlight).toBeLessThanOrEqual(PROFOUND_MAX_IN_FLIGHT)
      release.splice(0).forEach((r) => r())
    }
    await expect(Promise.all(calls)).resolves.toHaveLength(total)
    expect(peak).toBe(PROFOUND_MAX_IN_FLIGHT)
  })

  it('failed requests free their slots: after a full set of failures, the next call still runs', async () => {
    const fetchMock = vi.fn()
    for (let i = 0; i < PROFOUND_MAX_IN_FLIGHT; i++) fetchMock.mockRejectedValueOnce(new Error('aborted'))
    fetchMock.mockImplementation(async () => ok())
    vi.stubGlobal('fetch', fetchMock)
    const failures = Array.from({ length: PROFOUND_MAX_IN_FLIGHT }, () => expect(profoundPost('/v1/reports/visibility', {})).rejects.toThrow('aborted'))
    await vi.advanceTimersByTimeAsync(10)
    await Promise.all(failures)
    const next = profoundPost('/v1/reports/visibility', {})
    await vi.advanceTimersByTimeAsync(10)
    await expect(next).resolves.toBeTruthy()
  })

  it('a request waiting out a 429 gives its slot back, so other requests run meanwhile', async () => {
    const fetchMock = vi.fn()
    for (let i = 0; i < PROFOUND_MAX_IN_FLIGHT; i++) fetchMock.mockResolvedValueOnce(tooMany('5'))
    fetchMock.mockImplementation(async () => ok())
    vi.stubGlobal('fetch', fetchMock)
    const refused = Array.from({ length: PROFOUND_MAX_IN_FLIGHT }, () => profoundPost('/v1/reports/visibility', {}))
    await vi.advanceTimersByTimeAsync(10)
    const other = profoundPost('/v1/reports/citations', {})
    await vi.advanceTimersByTimeAsync(10)
    await expect(other).resolves.toBeTruthy() // well before the 5 s waits end
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(Promise.all(refused)).resolves.toHaveLength(PROFOUND_MAX_IN_FLIGHT)
  })

  it(`every attempt carries a ${PROFOUND_REQUEST_TIMEOUT_MS / 1000} s timeout signal, so a hung request cannot hold a slot`, async () => {
    const fetchMock = vi.fn(async (_u: string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      return ok()
    })
    vi.stubGlobal('fetch', fetchMock)
    await expect(profoundPost('/v1/reports/visibility', {})).resolves.toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
