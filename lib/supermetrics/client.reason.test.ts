import { describe, expect, test, vi } from 'vitest'
import { smQuery } from './client'
import { SmQueryError, SmTimeoutError } from './types'

// The incident (2026-11-29): every Salesforce query for one client failed with
// `SmQueryError: Supermetrics 403` for days, and the reason, QUERY_AUTH_EXPIRED,
// was in the response body that call() threw away. These pin the reason into the
// message, and pin every way the body can be unusable back to the old message.

const KEY = 'test-key'
const params = { apiKey: KEY, dsId: 'SF', dsAccounts: '1', fields: ['Cost'], dateRange: '2026-11-01,2026-11-07' }

const AUTH_EXPIRED = {
  error: {
    code: 'QUERY_AUTH_EXPIRED',
    message: 'Data source access token has expired',
    description: "Salesforce access token has expired and can't be refreshed. Please try logging out and logging in again.",
  },
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const fetchOnce = (make: () => Response) => {
  const f = vi.fn(async () => make())
  return f as unknown as typeof fetch & { mock: { calls: unknown[] } }
}

async function failure(fetchImpl: typeof fetch): Promise<Error> {
  try {
    await smQuery(params, { fetchImpl, retryDelayMs: 1 })
  } catch (e) {
    return e as Error
  }
  throw new Error('expected smQuery to reject')
}

describe('a failed request says why', () => {
  test('a 403 carries the code, the message and the description', async () => {
    const e = await failure(fetchOnce(() => json(403, AUTH_EXPIRED)))
    expect(e).toBeInstanceOf(SmQueryError)
    expect((e as SmQueryError).status).toBe(403)
    expect(e.message).toBe(
      "Supermetrics 403 QUERY_AUTH_EXPIRED: Data source access token has expired Salesforce access token has expired and can't be refreshed. Please try logging out and logging in again.",
    )
  })

  test('an HTML body adds nothing', async () => {
    const e = await failure(fetchOnce(() => new Response('<html><body>Bad gateway</body></html>', { status: 400 })))
    expect(e.message).toBe('Supermetrics 400')
  })

  test('an empty body adds nothing', async () => {
    const e = await failure(fetchOnce(() => new Response(null, { status: 404 })))
    expect(e.message).toBe('Supermetrics 404')
  })

  test('an error that is a string, not an object, adds nothing', async () => {
    const e = await failure(fetchOnce(() => json(400, { error: 'nope' })))
    expect(e.message).toBe('Supermetrics 400')
  })

  test('a code with odd characters is left out and the text is kept', async () => {
    const e = await failure(fetchOnce(() => json(400, { error: { code: 'bad code!', message: 'Field not found' } })))
    expect(e.message).toBe('Supermetrics 400 Field not found')
  })

  test('the key is never in the message, even when the vendor echoes it', async () => {
    const e = await failure(fetchOnce(() => json(401, { error: { code: 'AUTH', message: `Key ${KEY} is not valid` } })))
    expect(e.message).not.toContain(KEY)
    expect(e.message).toBe('Supermetrics 401 AUTH: Key [key] is not valid')
  })

  test('a long message is capped at 300 characters of reason, CODE: included', async () => {
    // 1,000 characters keeps the body under the 4096-byte read, so it still parses.
    const e = await failure(fetchOnce(() => json(400, { error: { code: 'BIG', message: 'x'.repeat(1_000) } })))
    const reason = e.message.slice('Supermetrics 400 '.length)
    expect(reason.length).toBe(300)
    expect(reason.startsWith('BIG: xxx')).toBe(true)
  })

  test('newlines and tabs cannot forge extra log lines', async () => {
    const e = await failure(fetchOnce(() => json(400, { error: { code: 'X', message: 'line one\n[fake] line two\t\r\nend' } })))
    expect(e.message).toBe('Supermetrics 400 X: line one [fake] line two end')
  })

  test('a body that errors mid-read falls back to the plain message, never a timeout', async () => {
    const broken = new ReadableStream<Uint8Array>({
      pull(c) { c.error(new Error('socket hang up')) },
    })
    const e = await failure(fetchOnce(() => new Response(broken, { status: 403 })))
    expect(e).toBeInstanceOf(SmQueryError)
    expect(e).not.toBeInstanceOf(SmTimeoutError)
    expect(e.message).toBe('Supermetrics 403')
  })

  test('a body that stalls until the deadline still reports the 403, not a timeout', async () => {
    // The abort timer is still armed while the body is read, and the read's own
    // limit lands on the same deadline here. Whichever fires first, a stalled body
    // must not turn a real 403 into SmTimeoutError.
    const fetchImpl = (async (_u: string, init?: RequestInit) => {
      const stalled = new ReadableStream<Uint8Array>({
        start(c) {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted'); err.name = 'AbortError'; c.error(err)
          })
        },
      })
      return new Response(stalled, { status: 403 })
    }) as unknown as typeof fetch
    let caught: unknown
    try { await smQuery(params, { fetchImpl, timeoutMs: 30, retryDelayMs: 1 }) } catch (e) { caught = e }
    expect(caught).toBeInstanceOf(SmQueryError)
    expect((caught as Error).message).toBe('Supermetrics 403')
  })

  test('vendor text can never form a Slack mention in the health alert', async () => {
    const e = await failure(fetchOnce(() => json(400, { error: { code: 'X', message: 'hi <!here> and <@U123>' } })))
    expect(e.message).not.toMatch(/[<>]/)
    expect(e.message).toBe('Supermetrics 400 X: hi !here and @U123')
  })

  test('unicode line separators are collapsed too', async () => {
    const e = await failure(fetchOnce(() => json(400, { error: { code: 'X', message: 'a\u2028b\u2029c' } })))
    expect(e.message).toBe('Supermetrics 400 X: a b c')
  })

  test('bidi overrides and zero-width characters are collapsed', async () => {
    const e = await failure(fetchOnce(() => json(400, { error: { code: 'X', message: 'a\u202Eb\u200Bc\uFEFFd' } })))
    expect(e.message).toBe('Supermetrics 400 X: a b c d')
  })

  test('a code with no text still shows the code', async () => {
    const e = await failure(fetchOnce(() => json(400, { error: { code: 'ONLY_CODE' } })))
    expect(e.message).toBe('Supermetrics 400 ONLY_CODE')
  })

  test('a body that stalls and ignores the abort is given up on after about 2 seconds', async () => {
    const stalled = new ReadableStream<Uint8Array>({ start() { /* never enqueues, never closes */ } })
    const started = Date.now()
    const e = await failure(fetchOnce(() => new Response(stalled, { status: 403 })))
    const took = Date.now() - started
    expect(e).toBeInstanceOf(SmQueryError)
    expect(e.message).toBe('Supermetrics 403')
    expect(took).toBeGreaterThanOrEqual(1_900)
    expect(took).toBeLessThan(4_000)
  }, 10_000)

  test('a mock response with no stream still has its body released once', async () => {
    const cancel = vi.fn(async () => {})
    const mock = { ok: false, status: 403, headers: { get: () => null }, body: { cancel } } as unknown as Response
    const e = await failure(fetchOnce(() => mock))
    expect(e.message).toBe('Supermetrics 403')
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  test('only the first 4096 bytes are read: a reason past them is not found', async () => {
    const padded = `{"pad":"${'p'.repeat(5000)}","error":{"code":"LATE","message":"too far"}}`
    const e = await failure(fetchOnce(() => new Response(padded, { status: 400 })))
    expect(e.message).toBe('Supermetrics 400')
  })
})

describe('retries are unchanged', () => {
  test('a 4xx is still requested once', async () => {
    const f = fetchOnce(() => json(403, AUTH_EXPIRED))
    await failure(f)
    expect(f).toHaveBeenCalledTimes(1)
  })

  // Paul's review of #547: a 5xx with attempts left but no time left for another one threw a bare
  // `Supermetrics 5xx`, because the body was discarded before the time check. That is the slow,
  // wide Salesforce query, the 5xx most likely to need a reason.
  test('a 5xx with no time left to retry is requested once and carries the reason', async () => {
    const f = fetchOnce(() => json(500, { error: { code: 'CURRENCY', message: 'Currency conversion failed' } }))
    let caught: unknown
    try { await smQuery(params, { fetchImpl: f, timeoutMs: 5_000, retryDelayMs: 10_000 }) } catch (e) { caught = e }
    expect(f).toHaveBeenCalledTimes(1)
    expect(caught).toBeInstanceOf(SmQueryError)
    expect((caught as SmQueryError).status).toBe(500)
    expect((caught as Error).message).toBe('Supermetrics 500 CURRENCY: Currency conversion failed')
  })

  test('a 5xx with no time left and a stalled body still reports the 500, not a timeout', async () => {
    const fetchImpl = (async (_u: string, init?: RequestInit) => {
      const stalled = new ReadableStream<Uint8Array>({
        start(c) {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted'); err.name = 'AbortError'; c.error(err)
          })
        },
      })
      return new Response(stalled, { status: 500 })
    }) as unknown as typeof fetch
    let caught: unknown
    try { await smQuery(params, { fetchImpl, timeoutMs: 30, retryDelayMs: 10_000 }) } catch (e) { caught = e }
    expect(caught).toBeInstanceOf(SmQueryError)
    expect(caught).not.toBeInstanceOf(SmTimeoutError)
    expect((caught as Error).message).toBe('Supermetrics 500')
  })

  test('a 5xx on every attempt still makes 3 requests, and the last carries the reason', async () => {
    const f = fetchOnce(() => json(500, { error: { code: 'CURRENCY', message: 'Currency conversion failed' } }))
    const e = await failure(f)
    expect(f).toHaveBeenCalledTimes(3)
    expect((e as SmQueryError).status).toBe(500)
    expect(e.message).toBe('Supermetrics 500 CURRENCY: Currency conversion failed')
  })
})

// Paul's review of #547 (#550): the reason read is limited to what is left of the deadline, not a flat 2 seconds. It only
// shows with a body that ignores the abort: otherwise the abort timer already ends the read at the deadline.
describe('the reason read never outlasts the deadline', () => {
  test('a 403 that arrives near the deadline with a body that ignores the abort rejects at the deadline, not 2s later', async () => {
    const fetchImpl = (async () => {
      await new Promise((r) => setTimeout(r, 250))
      return new Response(new ReadableStream<Uint8Array>({ start() { /* never enqueues, never closes, no abort listener */ } }), { status: 403 })
    }) as unknown as typeof fetch
    const started = Date.now()
    let caught: unknown
    try { await smQuery(params, { fetchImpl, timeoutMs: 400, retryDelayMs: 1 }) } catch (e) { caught = e }
    const took = Date.now() - started
    expect(caught).toBeInstanceOf(SmQueryError)
    expect(caught).not.toBeInstanceOf(SmTimeoutError)
    expect((caught as Error).message).toBe('Supermetrics 403')
    // The deadline is 400ms out. Without the clamp the read alone would take 2000ms more.
    expect(took).toBeLessThan(700)
  })
})
