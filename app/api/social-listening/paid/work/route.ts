// One worker pass for one Paid Ads Sentiment run (spec 4, 7.2): the staff page calls it again 5 s after each answer while the
// run works, and shows the answer as the status bar. Staff only.
import { auth } from '@/auth'
import { slCapabilities } from '@/lib/organic-social/social-listening/capabilities'
import { runRow } from '@/lib/organic-social/paid-sentiment/store'
import { runPass } from '@/lib/organic-social/paid-sentiment/worker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const json = (body: unknown, status: number) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(req: Request) {
  const startedAt = Date.now()
  const session = await auth()
  const email = session?.user?.email ?? null
  if (!email || !slCapabilities(session?.user?.role, email).canEdit) return json({ error: 'forbidden' }, 403)
  const body = (await req.json().catch(() => null)) as { runId?: unknown } | null
  if (!body || typeof body.runId !== 'string' || !UUID.test(body.runId)) return json({ error: 'bad request' }, 400)
  if (!(await runRow(body.runId))) return json({ error: 'not found' }, 404)
  return json(await runPass({ runId: body.runId, startedAt }), 200)
}
