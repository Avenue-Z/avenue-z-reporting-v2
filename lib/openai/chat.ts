// lib/openai/chat.ts
// One OpenAI Chat Completions call with a strict JSON schema, and its retries (spec
// docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, 7.6; OpenAI's error guide, noted in
// docs/findings/2026-12-02-paid-ads-model-choice.md). Server only. No SDK: one fetch, so every retry rule is ours and tested.
// An error carries a code, the HTTP status, a wait and OpenAI's request id; never the response body or the key.
import type { PaidErrorCode } from '@/lib/organic-social/paid-sentiment/types'

const BASE = 'https://api.openai.com/v1'
export const CALL_TIMEOUT_MS = 75_000
/** All of one chatJson's attempts and waits fit in this, so a step stays inside its 200 s lease (spec 7.2). */
export const CALL_DEADLINE_MS = 150_000
const MAX_WAIT_MS = 10_000
// api_key_spend_limit_exceeded is a key over its own hard monthly limit (OpenAI's spend limits guide, read 2026-12-14).
const BILLING_CODES = new Set(['credit_balance_exhausted', 'organization_spend_limit_exceeded', 'project_spend_limit_exceeded', 'organization_usage_limit_exceeded', 'api_key_spend_limit_exceeded'])

export type ChatUsage = { input: number; cached: number; output: number; reasoning: number }
const ZERO: ChatUsage = { input: 0, cached: 0, output: 0, reasoning: 0 }
const add = (a: ChatUsage, b: ChatUsage): ChatUsage => ({ input: a.input + b.input, cached: a.cached + b.cached, output: a.output + b.output, reasoning: a.reasoning + b.reasoning })

export class OpenAiError extends Error {
  constructor(readonly code: PaidErrorCode, readonly status: number | null, readonly retryAfterMs: number | null, readonly requestId: string | null, readonly usage: ChatUsage = ZERO) {
    super(`openai call failed: ${code}${status ? ` (${status})` : ''}`)
    this.name = 'OpenAiError'
  }
}

/** The answer parsed but failed its check twice (spec 7.3): a passing error for the step, never a run failure by itself. */
export class CheckFailed extends Error {
  constructor(readonly usage: ChatUsage, readonly requestId: string | null) { super('openai answer failed its check twice'); this.name = 'CheckFailed' }
}

export type ChatJsonInput<T> = {
  model: string; name: string; system: string; user: unknown; schema: object; check: (v: T) => boolean; maxCompletionTokens: number
  timeoutMs?: number; deadlineMs?: number; sleep?: (ms: number) => Promise<void>; random?: () => number; now?: () => number
  /** The name of the environment variable that holds this caller's key. Default OPENAI_API_KEY. Unset, the call fails as
   *  openai-auth and never falls back to another key, so a caller with its own key stays isolated. */
  keyEnv?: string
}
export type ChatJsonResult<T> = { value: T; modelServed: string; requestId: string | null; usage: ChatUsage }

type Body = { model?: string; choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number }; completion_tokens_details?: { reasoning_tokens?: number } }
  error?: { code?: string | null; type?: string | null } }

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function retryAfterMs(res: Response): number | null {
  const v = res.headers.get('retry-after')
  if (!v) return null
  const s = Number(v)
  return Number.isFinite(s) && s >= 0 ? Math.round(s * 1000) : null
}

function classify(status: number, body: Body | null): { code: PaidErrorCode; transient: boolean } {
  const code = body?.error?.code ?? null
  const type = body?.error?.type ?? null
  if (status === 429 && ((code && BILLING_CODES.has(code)) || type === 'insufficient_quota')) return { code: 'openai-billing', transient: false }
  if (status === 429 || status >= 500) return { code: 'openai-unavailable', transient: true }
  if ((status === 403 || status === 404) && code === 'model_not_found') return { code: 'openai-model-unavailable', transient: false }
  if (status === 401 || status === 403) return { code: 'openai-auth', transient: false }
  return { code: 'openai-request', transient: false }
}

/** One call: at most one retry for a passing error (waiting `Retry-After` up to 10 s, else 2 s plus jitter), one for a
 *  refusal, one for an answer that fails its check. Billing, auth and request errors are never retried. */
export async function chatJson<T>(o: ChatJsonInput<T>): Promise<ChatJsonResult<T>> {
  const key = process.env[o.keyEnv ?? 'OPENAI_API_KEY']
  if (!key) throw new OpenAiError('openai-auth', null, null, null)
  const sleep = o.sleep ?? realSleep
  const random = o.random ?? Math.random
  let usage = ZERO
  let transientLeft = 1
  let contentLeft = 1
  let refusalLeft = 1
  const now = o.now ?? Date.now
  const end = now() + (o.deadlineMs ?? CALL_DEADLINE_MS)
  const left = () => end - now()
  for (;;) {
    // No time for another attempt inside the deadline: a passing failure, so the step waits and tries again.
    if (left() < 5_000) throw new OpenAiError('openai-unavailable', null, null, null, usage)
    let res: Response
    try {
      res = await fetch(`${BASE}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: o.model, reasoning_effort: 'low', max_completion_tokens: o.maxCompletionTokens,
          response_format: { type: 'json_schema', json_schema: { name: o.name, strict: true, schema: o.schema } },
          messages: [{ role: 'system', content: o.system }, { role: 'user', content: JSON.stringify(o.user) }],
        }),
        signal: AbortSignal.timeout(Math.min(o.timeoutMs ?? CALL_TIMEOUT_MS, left())),
      })
    } catch {
      if (transientLeft-- > 0) { await sleep(2000 + Math.floor(random() * 1000)); continue }
      throw new OpenAiError('openai-unavailable', null, null, null, usage)
    }
    const requestId = res.headers.get('x-request-id')
    const body = (await res.json().catch(() => null)) as Body | null
    if (!res.ok) {
      const c = classify(res.status, body)
      const wait = retryAfterMs(res)
      if (c.transient && transientLeft-- > 0 && (wait === null || wait <= MAX_WAIT_MS)) {
        await sleep(wait ?? 2000 + Math.floor(random() * 1000))
        continue
      }
      throw new OpenAiError(c.code, res.status, c.transient ? wait : null, requestId, usage)
    }
    const u = body?.usage
    usage = add(usage, { input: u?.prompt_tokens ?? 0, cached: u?.prompt_tokens_details?.cached_tokens ?? 0, output: u?.completion_tokens ?? 0, reasoning: u?.completion_tokens_details?.reasoning_tokens ?? 0 })
    const choice = body?.choices?.[0]
    if (choice?.finish_reason === 'length') throw new OpenAiError('truncated', 200, null, requestId, usage)
    if (choice?.message?.refusal) {
      if (refusalLeft-- > 0) continue
      throw new OpenAiError('refusal', 200, null, requestId, usage)
    }
    let value: T | null = null
    try { value = JSON.parse(choice?.message?.content ?? '') as T } catch { value = null }
    if (value !== null && o.check(value)) return { value, modelServed: body?.model ?? o.model, requestId, usage }
    if (contentLeft-- > 0) continue
    throw new CheckFailed(usage, requestId)
  }
}

/** The preflight (spec 7.8): can this key and project use the model? A free, read-only call; 5 s. */
export async function checkModelAccess(model: string, timeoutMs = 5000): Promise<{ ok: true } | { ok: false; code: 'openai-auth' | 'openai-model-unavailable' | 'openai-unavailable' }> {
  const key = process.env.OPENAI_API_KEY
  if (!key) return { ok: false, code: 'openai-auth' }
  let res: Response
  try {
    res = await fetch(`${BASE}/models/${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(timeoutMs) })
  } catch {
    return { ok: false, code: 'openai-unavailable' }
  }
  if (res.ok) return { ok: true }
  if (res.status === 401) return { ok: false, code: 'openai-auth' }
  if (res.status === 403 || res.status === 404) return { ok: false, code: 'openai-model-unavailable' }
  return { ok: false, code: 'openai-unavailable' }
}
