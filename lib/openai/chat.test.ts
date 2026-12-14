import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CheckFailed, OpenAiError, chatJson, checkModelAccess } from './chat'

type Call = { url: string; body: Record<string, unknown> | null; auth: string | undefined }
const calls: Call[] = []
const sleeps: number[] = []
const sleep = async (ms: number) => { sleeps.push(ms) }

const ok = (content: unknown, extra: Record<string, unknown> = {}) => new Response(JSON.stringify({
  model: 'gpt-6.2-sol', choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content), refusal: null }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 40 }, completion_tokens_details: { reasoning_tokens: 3 } }, ...extra,
}), { status: 200, headers: { 'x-request-id': 'req_1' } })
const err = (status: number, code: string | null, type = 'x', headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { code, type, message: 'SECRET detail' } }), { status, headers })

function queue(...responses: (Response | Error)[]) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body?: string; headers?: Record<string, string> }) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body) : null, auth: init?.headers?.Authorization })
    const r = responses.shift()
    if (!r) throw new Error('no more responses')
    if (r instanceof Error) throw r
    return r
  }))
}

const base = { model: 'gpt-6.2-sol', name: 'label', system: 'sys', user: { a: 1 }, schema: { type: 'object' }, check: (v: { ok?: boolean }) => v.ok === true, maxCompletionTokens: 1000, sleep, random: () => 0.5 }

beforeEach(() => { calls.length = 0; sleeps.length = 0; process.env.OPENAI_API_KEY = 'sk-test-made-up' })
afterEach(() => vi.unstubAllGlobals())

describe('chatJson request', () => {
  it('sends a strict schema and low effort, never temperature, and maps usage', async () => {
    queue(ok({ ok: true }))
    const r = await chatJson(base)
    expect(r).toEqual({ value: { ok: true }, modelServed: 'gpt-6.2-sol', requestId: 'req_1', usage: { input: 100, cached: 40, output: 20, reasoning: 3 } })
    const body = calls[0].body!
    expect(body.reasoning_effort).toBe('low')
    expect(body.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'label', strict: true, schema: { type: 'object' } } })
    expect(body.max_completion_tokens).toBe(1000)
    expect('temperature' in body || 'top_p' in body).toBe(false)
    expect(body.messages).toEqual([{ role: 'system', content: 'sys' }, { role: 'user', content: '{"a":1}' }])
    expect(calls[0].auth).toBe('Bearer sk-test-made-up')
  })

  it('keyEnv sends the key from that variable, not OPENAI_API_KEY', async () => {
    process.env.CHAT_TEST_OWN_KEY = 'sk-own-made-up'
    try {
      queue(ok({ ok: true }))
      await chatJson({ ...base, keyEnv: 'CHAT_TEST_OWN_KEY' })
      expect(calls[0].auth).toBe('Bearer sk-own-made-up')
    } finally {
      delete process.env.CHAT_TEST_OWN_KEY
    }
  })

  it('keyEnv with its variable unset fails as openai-auth without a call, even with OPENAI_API_KEY set', async () => {
    delete process.env.CHAT_TEST_OWN_KEY
    queue()
    await expect(chatJson({ ...base, keyEnv: 'CHAT_TEST_OWN_KEY' })).rejects.toMatchObject({ code: 'openai-auth' })
    expect(calls).toHaveLength(0)
  })

  it('a missing key fails as openai-auth without a call', async () => {
    delete process.env.OPENAI_API_KEY
    queue()
    await expect(chatJson(base)).rejects.toMatchObject({ code: 'openai-auth' })
    expect(calls).toHaveLength(0)
  })
})

describe('chatJson retries (spec 7.6)', () => {
  it('a rate limit waits Retry-After, then succeeds', async () => {
    queue(err(429, 'rate_limit_exceeded', 'requests', { 'Retry-After': '3' }), ok({ ok: true }))
    await chatJson(base)
    expect(sleeps).toEqual([3000])
  })

  it('a Retry-After over 10 s skips the retry and hands the wait to the step', async () => {
    queue(err(429, 'slow_down', 'rate_limit_error', { 'Retry-After': '30' }))
    await expect(chatJson(base)).rejects.toMatchObject({ code: 'openai-unavailable', retryAfterMs: 30000 })
    expect(calls).toHaveLength(1)
  })

  it.each([
    ['503 overloaded', () => err(503, 'server_is_overloaded', 'service_unavailable_error')],
    ['500', () => err(500, null)],
    ['a network error', () => new TypeError('fetch failed')],
    ['a timeout', () => Object.assign(new Error('timed out'), { name: 'TimeoutError' })],
  ])('%s retries once after 2 s plus jitter, then fails openai-unavailable', async (_n, make) => {
    queue(make(), make())
    await expect(chatJson(base)).rejects.toMatchObject({ code: 'openai-unavailable' })
    expect(calls).toHaveLength(2)
    expect(sleeps).toEqual([2500])
  })

  // api_key_spend_limit_exceeded: a key over its own hard monthly limit (OpenAI's spend limits guide, read 2026-12-14).
  it.each(['credit_balance_exhausted', 'organization_spend_limit_exceeded', 'project_spend_limit_exceeded', 'organization_usage_limit_exceeded', 'api_key_spend_limit_exceeded'])(
    '429 %s is billing, never retried', async (code) => {
      queue(err(429, code))
      await expect(chatJson(base)).rejects.toMatchObject({ code: 'openai-billing' })
      expect(calls).toHaveLength(1)
    })

  it('type insufficient_quota is billing too', async () => {
    queue(err(429, null, 'insufficient_quota'))
    await expect(chatJson(base)).rejects.toMatchObject({ code: 'openai-billing' })
  })

  it.each([[400, null, 'openai-request'], [401, null, 'openai-auth'], [403, 'model_not_found', 'openai-model-unavailable'], [404, 'model_not_found', 'openai-model-unavailable']] as const)(
    '%i %s fails %s with one call', async (status, code, want) => {
      queue(err(status, code))
      await expect(chatJson(base)).rejects.toMatchObject({ code: want, status })
      expect(calls).toHaveLength(1)
    })

  it('a refusal is retried once, then fails refusal', async () => {
    const refusal = () => new Response(JSON.stringify({ model: 'gpt-6.2-sol', choices: [{ message: { content: null, refusal: 'no' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 })
    queue(refusal(), refusal())
    await expect(chatJson(base)).rejects.toMatchObject({ code: 'refusal' })
    expect(calls).toHaveLength(2)
  })

  it('a cut-off answer fails truncated with no retry', async () => {
    queue(new Response(JSON.stringify({ model: 'gpt-6.2-sol', choices: [{ message: { content: '{"ok":tr', refusal: null }, finish_reason: 'length' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200 }))
    await expect(chatJson(base)).rejects.toMatchObject({ code: 'truncated' })
    expect(calls).toHaveLength(1)
  })

  it('a failed check or bad JSON is retried once, then CheckFailed, with usage summed', async () => {
    queue(ok({ ok: false }), ok('not json'))
    const e = await chatJson(base).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(CheckFailed)
    expect((e as CheckFailed).usage).toEqual({ input: 200, cached: 80, output: 40, reasoning: 6 })
    queue(ok({ ok: false }), ok({ ok: true }))
    expect((await chatJson(base)).value).toEqual({ ok: true })
  })

  it('an error never carries the response body', async () => {
    queue(err(400, null))
    const e = (await chatJson(base).catch((x: unknown) => x)) as OpenAiError
    expect(e.message).not.toMatch(/SECRET/)
  })
})

describe('chatJson deadline (spec 7.2; review 5)', () => {
  it('stops before an attempt it has no time for, as a passing failure', async () => {
    let t = 0
    queue(err(503, 'server_is_overloaded', 'service_unavailable_error'), ok({ ok: true }))
    const sleepAdvance = async (ms: number) => { t += ms; sleeps.push(ms) }
    // The first attempt eats almost all of a 10 s deadline, so the retry never starts.
    await expect(chatJson({ ...base, deadlineMs: 10_000, now: () => t, sleep: async (ms) => { await sleepAdvance(ms); t += 6_000 } }))
      .rejects.toMatchObject({ code: 'openai-unavailable' })
    expect(calls).toHaveLength(1)
  })
})

describe('checkModelAccess (spec 7.8 preflight)', () => {
  it.each([[200, { ok: true }], [401, { ok: false, code: 'openai-auth' }], [403, { ok: false, code: 'openai-model-unavailable' }],
    [404, { ok: false, code: 'openai-model-unavailable' }], [503, { ok: false, code: 'openai-unavailable' }]] as const)(
    '%i gives %o', async (status, want) => {
      queue(new Response('{}', { status }))
      expect(await checkModelAccess('gpt-6.2-sol')).toEqual(want)
      expect(calls[0].url).toBe('https://api.openai.com/v1/models/gpt-6.2-sol')
    })

  it('a network error or a missing key is not ok', async () => {
    queue(new TypeError('fetch failed'))
    expect(await checkModelAccess('gpt-6.2-sol')).toEqual({ ok: false, code: 'openai-unavailable' })
    delete process.env.OPENAI_API_KEY
    expect(await checkModelAccess('gpt-6.2-sol')).toEqual({ ok: false, code: 'openai-auth' })
  })
})
