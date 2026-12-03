// Paid Ads Sentiment "Generate draft" (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, 4, 7.8). Staff
// only. Checks in order and writes nothing until the last one passes: session, client and setting, the served month has
// ended (uploadMonth, the rule uploads use), the OpenAI preflight, the sheet read, the comment caps. Then the run, its
// comments and phase 1 are stored in one batch; the worker does the rest. `/api` is outside the proxy, so every check is here.
import { auth } from '@/auth'
import { getClientBySlug } from '@/lib/db/queries'
import { checkModelAccess } from '@/lib/openai/chat'
import { requestClock } from '@/lib/organic-social/locked-range'
import { monthTitle } from '@/lib/organic-social/reporting-months'
import { slCapabilities } from '@/lib/organic-social/social-listening/capabilities'
import { hasSocialListeningTab, parseSocialListeningSetting } from '@/lib/organic-social/social-listening/setting'
import { uploadMonth } from '@/lib/organic-social/social-listening/upload-month'
import { ERROR_TEXT, sheetFailure } from '@/lib/organic-social/paid-sentiment/messages'
import { PAID_MODEL } from '@/lib/organic-social/paid-sentiment/model'
import { PaidSheetError, readPaidMonth } from '@/lib/organic-social/paid-sentiment/sheet'
import { startRun } from '@/lib/organic-social/paid-sentiment/worker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export const MAX_COMMENTS = 15_000
const json = (body: unknown, status: number) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(req: Request) {
  const session = await auth()
  const email = session?.user?.email ?? null
  if (!email || !slCapabilities(session?.user?.role, email).canEdit) return json({ error: 'forbidden' }, 403)
  const body = (await req.json().catch(() => null)) as { clientSlug?: unknown; range?: unknown; newThemes?: unknown } | null
  if (!body || typeof body.clientSlug !== 'string' || typeof body.range !== 'string') return json({ error: 'bad request' }, 400)

  const client = await getClientBySlug(body.clientSlug)
  const parsed = client ? parseSocialListeningSetting(client.dashSocialConfig?.socialListening) : null
  if (!client || parsed?.kind !== 'ok' || !parsed.setting.paid || !hasSocialListeningTab(client)) return json({ error: 'not found' }, 404)
  const paid = parsed.setting.paid

  const m = uploadMonth(client, body.range, requestClock())
  if (!m.ok) {
    return /opens when/.test(m.error) ? json({ error: m.error.replace(/^Upload/, 'Generate') }, 409) : json({ error: m.error }, 400)
  }

  const pre = await checkModelAccess(PAID_MODEL)
  if (!pre.ok) {
    console.warn(`[paid-sentiment] preflight failed slug=${client.slug} status=${pre.code}`)
    return json({ error: pre.code, message: ERROR_TEXT[pre.code] }, 503)
  }

  let read: Awaited<ReturnType<typeof readPaidMonth>>
  try {
    read = await readPaidMonth(paid.sheetId, m.month, paid.timeZone, undefined, paid.layout)
  } catch (e) {
    const status = e instanceof PaidSheetError ? e.status : 'unknown'
    console.warn(`[paid-sentiment] sheet read failed slug=${client.slug} month=${m.month} status=${status}`)
    return json(sheetFailure(status), 502)
  }
  if (read.comments.length === 0) return json({ error: 'no-comments', message: `No ad comments in ${monthTitle(m.month)}.` }, 422)
  if (read.comments.length > MAX_COMMENTS) return json({ error: 'too-many', message: ERROR_TEXT['too-many'] }, 422)

  const r = await startRun({ clientId: client.id, month: m.month, createdBy: email, comments: read.comments, tabsRead: read.tabsRead, newThemes: body.newThemes === true })
  if ('conflict' in r) return json({ error: ERROR_TEXT.running }, 409)
  console.info(`[paid-sentiment] run started slug=${client.slug} month=${m.month} run=${r.runId} comments=${read.comments.length} bad=${read.bad}`)
  return json({ runId: r.runId }, 202)
}
