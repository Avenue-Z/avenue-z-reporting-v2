import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { postSlack } from './slack'

const TEXT = 'Rates changed: growth 0.5 SECRET-TEXT'
const TOKEN = 'xoxb-test-token-123'
const CHANNEL = 'C0TESTCHAN'
const env = { AEO_MODEL_SLACK_CHANNEL_ID: CHANNEL, SLACK_BOT_TOKEN: TOKEN } as unknown as NodeJS.ProcessEnv

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

let warn: ReturnType<typeof vi.spyOn>
let info: ReturnType<typeof vi.spyOn>
let error: ReturnType<typeof vi.spyOn>

function logged(): string {
  return [warn, info, error].flatMap((s) => s.mock.calls.map((c: unknown[]) => c.join(' '))).join('\n')
}

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  info = vi.spyOn(console, 'info').mockImplementation(() => {})
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('postSlack', () => {
  it('returns ok when HTTP and body are ok, with the right request shape', async () => {
    const f = vi.fn(async () => json({ ok: true }))
    expect(await postSlack(TEXT, { fetch: f as unknown as typeof fetch, env })).toBe('ok')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://slack.com/api/chat.postMessage')
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json; charset=utf-8',
    })
    expect(JSON.parse(init.body as string)).toEqual({
      channel: CHANNEL,
      text: TEXT,
      unfurl_links: false,
      unfurl_media: false,
    })
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(warn).not.toHaveBeenCalled()
  })

  it('returns failed and logs the slack error code', async () => {
    const f = vi.fn(async () => json({ ok: false, error: 'not_in_channel' }))
    expect(await postSlack(TEXT, { fetch: f as unknown as typeof fetch, env })).toBe('failed')
    expect(warn).toHaveBeenCalledWith('[aeo-model-sheet] slack post failed reason=slack-not_in_channel')
  })

  it('uses unknown when error is missing or not a string, and strips odd characters', async () => {
    for (const [body, reason] of [
      [{ ok: false }, 'slack-unknown'],
      [{ ok: false, error: 42 }, 'slack-unknown'],
      [{ ok: false, error: 'Bad-Token 1!' }, 'slack-adoken'],
    ] as const) {
      warn.mockClear()
      const f = vi.fn(async () => json(body))
      expect(await postSlack(TEXT, { fetch: f as unknown as typeof fetch, env })).toBe('failed')
      expect(warn).toHaveBeenCalledWith(`[aeo-model-sheet] slack post failed reason=${reason}`)
    }
  })

  it('returns failed on HTTP 500', async () => {
    const f = vi.fn(async () => json({ ok: true }, 500))
    expect(await postSlack(TEXT, { fetch: f as unknown as typeof fetch, env })).toBe('failed')
    expect(warn).toHaveBeenCalledWith('[aeo-model-sheet] slack post failed reason=slack-http-500')
  })

  it('returns failed on a network error', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    expect(await postSlack(TEXT, { fetch: f as unknown as typeof fetch, env })).toBe('failed')
    expect(warn).toHaveBeenCalledWith('[aeo-model-sheet] slack post failed reason=slack-network')
  })

  it('returns failed on a body that is not JSON', async () => {
    const f = vi.fn(async () => new Response('<html>nope</html>', { status: 200 }))
    expect(await postSlack(TEXT, { fetch: f as unknown as typeof fetch, env })).toBe('failed')
    expect(warn).toHaveBeenCalledWith('[aeo-model-sheet] slack post failed reason=slack-malformed')
  })

  it('times out at 10 s on a hang', async () => {
    vi.useFakeTimers()
    const f = vi.fn(
      (_u: string, init: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))
        }),
    )
    const p = postSlack(TEXT, { fetch: f as unknown as typeof fetch, env })
    await vi.advanceTimersByTimeAsync(9_999)
    expect(warn).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await p).toBe('failed')
    expect(warn).toHaveBeenCalledWith('[aeo-model-sheet] slack post failed reason=slack-timeout')
  })

  it('returns off with no fetch when the channel or token is unset', async () => {
    for (const e of [
      { SLACK_BOT_TOKEN: TOKEN },
      { AEO_MODEL_SLACK_CHANNEL_ID: CHANNEL },
      { AEO_MODEL_SLACK_CHANNEL_ID: '', SLACK_BOT_TOKEN: TOKEN },
    ]) {
      info.mockClear()
      const f = vi.fn()
      expect(await postSlack(TEXT, { fetch: f as unknown as typeof fetch, env: e as unknown as NodeJS.ProcessEnv })).toBe('off')
      expect(f).not.toHaveBeenCalled()
      expect(info).toHaveBeenCalledWith('[aeo-model-sheet] slack off')
    }
  })

  it('never logs the text, the channel or the token', async () => {
    const cases: Array<() => Promise<Response>> = [
      async () => json({ ok: false, error: 'invalid_auth' }),
      async () => json({ ok: true }, 500),
      async () => new Response('x'),
      async () => {
        throw new Error(`boom ${TOKEN} ${TEXT}`)
      },
    ]
    for (const c of cases) await postSlack(TEXT, { fetch: c as unknown as typeof fetch, env })
    const out = logged()
    expect(out).not.toContain('SECRET-TEXT')
    expect(out).not.toContain(TOKEN)
    expect(out).not.toContain(CHANNEL)
  })

  it('never throws', async () => {
    const f = vi.fn(() => {
      throw new Error('sync boom')
    })
    await expect(postSlack(TEXT, { fetch: f as unknown as typeof fetch, env })).resolves.toBe('failed')
  })
})
