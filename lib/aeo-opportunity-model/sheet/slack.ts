/**
 * Posts one message to the model channel and reports whether it landed.
 * Never throws. Logs one line per failure with a reason code, and never the
 * message text, the channel id or the token.
 */

const SLACK_URL = 'https://slack.com/api/chat.postMessage'
const TIMEOUT_MS = 10_000
const TAG = '[aeo-model-sheet]'

export type SlackResult = 'ok' | 'failed' | 'off'

export interface SlackDeps {
  fetch?: typeof fetch
  env?: NodeJS.ProcessEnv
}

function fail(reason: string): SlackResult {
  console.warn(`${TAG} slack post failed reason=${reason}`)
  return 'failed'
}

export async function postSlack(text: string, deps: SlackDeps = {}): Promise<SlackResult> {
  const env = deps.env ?? process.env
  const doFetch = deps.fetch ?? fetch
  const channel = env.AEO_MODEL_SLACK_CHANNEL_ID
  const token = env.SLACK_BOT_TOKEN
  if (!channel || !token) {
    console.info(`${TAG} slack off`)
    return 'off'
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await doFetch(SLACK_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({ channel, text, unfurl_links: false, unfurl_media: false }),
      signal: controller.signal,
    })
    if (!res.ok) return fail(`slack-http-${res.status}`)
    let body: unknown
    try {
      body = await res.json()
    } catch {
      return controller.signal.aborted ? fail('slack-timeout') : fail('slack-malformed')
    }
    const parsed = body as { ok?: unknown; error?: unknown } | null
    if (parsed && typeof parsed === 'object' && parsed.ok === true) return 'ok'
    const raw = parsed && typeof parsed === 'object' && typeof parsed.error === 'string' ? parsed.error : ''
    const code = raw.replace(/[^a-z_]/g, '')
    return fail(`slack-${code || 'unknown'}`)
  } catch {
    return controller.signal.aborted ? fail('slack-timeout') : fail('slack-network')
  } finally {
    clearTimeout(timer)
  }
}
