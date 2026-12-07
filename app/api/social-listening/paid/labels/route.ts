// A Paid Ads Sentiment run's labels as CSV, for the reviewer's check (spec 8.3, section 9). Staff only; anything else is 404,
// so a refusal never says whether the run exists.
import { type NextRequest } from 'next/server'
import { auth } from '@/auth'
import { viewerForRole } from '@/lib/organic-social/reporting-months'
import { labelsCsv } from '@/lib/organic-social/paid-sentiment/csv'
import { runComments, runRow } from '@/lib/organic-social/paid-sentiment/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user || viewerForRole(session.user.role) !== 'team') return notFound()
  const id = req.nextUrl.searchParams.get('run') ?? ''
  if (!UUID.test(id)) return notFound()
  const run = await runRow(id)
  if (!run) return notFound()
  return new Response(labelsCsv(await runComments(id)), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="paid-ads-sentiment-labels-${String(run.month).slice(0, 7)}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
