import { describe, expect, test, vi } from 'vitest'
import { smAccounts, smFieldsAndDimensions } from './discovery'
import { SmQueryError } from './types'

// Paul's review of #547 (#549): the field and account lookups have their own fetch (getJson in discovery.ts), so #547's
// reason never reached them. An expired login on a lookup logged as a bare `Supermetrics 403`, and the failed response's
// body was never read or released. These pin the same reason, cleaning and release as call() in client.ts.

const KEY = 'test-key'
const AUTH_EXPIRED = {
  error: {
    code: 'QUERY_AUTH_EXPIRED',
    message: 'Data source access token has expired',
    description: "Salesforce access token has expired and can't be refreshed. Please try logging out and logging in again.",
  },
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const once = (make: () => Response) => vi.fn(async () => make()) as unknown as typeof fetch

async function failure(p: Promise<unknown>): Promise<Error> {
  try { await p } catch (e) { return e as Error }
  throw new Error('expected the lookup to reject')
}

describe('a failed lookup says why', () => {
  test('an account lookup with an expired login carries the code, the message and the description', async () => {
    const e = await failure(smAccounts(KEY, 'SF', once(() => json(403, AUTH_EXPIRED))))
    expect(e).toBeInstanceOf(SmQueryError)
    expect((e as SmQueryError).status).toBe(403)
    expect(e.message).toBe(
      "Supermetrics 403 QUERY_AUTH_EXPIRED: Data source access token has expired Salesforce access token has expired and can't be refreshed. Please try logging out and logging in again.",
    )
  })

  test('a field lookup never puts the key in the message, even when the vendor echoes it', async () => {
    const e = await failure(smFieldsAndDimensions(KEY, 'FA', once(() => json(401, { error: { code: 'AUTH', message: `Key ${KEY} is not valid` } }))))
    expect(e.message).not.toContain(KEY)
    expect(e.message).toBe('Supermetrics 401 AUTH: Key [key] is not valid')
  })

  test('an HTML body adds nothing', async () => {
    const e = await failure(smAccounts(KEY, 'FA', once(() => new Response('<html>Bad gateway</html>', { status: 502 }))))
    expect(e).toBeInstanceOf(SmQueryError)
    expect(e.message).toBe('Supermetrics 502')
  })
})

describe('a failed lookup releases its body', () => {
  test('a body past the read cap is cancelled, so the socket is released', async () => {
    const cancel = vi.fn()
    const big = new TextEncoder().encode('x'.repeat(5000))
    const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(big) /* never closes */ }, cancel })
    const e = await failure(smAccounts(KEY, 'FA', once(() => new Response(stream, { status: 403 }))))
    expect(e.message).toBe('Supermetrics 403')
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  test('a mock response with no stream still has its body released once', async () => {
    const cancel = vi.fn(async () => {})
    const mock = { ok: false, status: 403, headers: { get: () => null }, body: { cancel } } as unknown as Response
    const e = await failure(smAccounts(KEY, 'FA', once(() => mock)))
    expect(e.message).toBe('Supermetrics 403')
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  test('a body that stalls is given up on after about 2 seconds, not held forever', async () => {
    const stalled = new ReadableStream<Uint8Array>({ start() { /* never enqueues, never closes */ } })
    const started = Date.now()
    const e = await failure(smAccounts(KEY, 'FA', once(() => new Response(stalled, { status: 403 }))))
    const took = Date.now() - started
    expect(e.message).toBe('Supermetrics 403')
    expect(took).toBeGreaterThanOrEqual(1_900)
    expect(took).toBeLessThan(4_000)
  }, 10_000)
})
