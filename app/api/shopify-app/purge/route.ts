/**
 * Daily: queues a deletion for stores uninstalled over 3 days ago whose shop/redact never came, then deletes the install
 * rows whose request is over 14 days old (lib/shopify-app/installs.ts). Returns and logs the two counts, no store names.
 *
 * Auth: requires `Authorization: Bearer <CRON_SECRET>` (Vercel Cron sends it), as app/api/tech-audit/sweep/route.ts.
 */
import { NextResponse } from 'next/server'
import { cronAuthError } from '@/lib/cache-warm/run'
import { purgeRedacted, queueMissedRedacts } from '@/lib/shopify-app/installs'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  // cronAuthError also checks an AUTH_SECRET for the warmers' session cookie; this route mints none, so the cron secret
  // stands in and that check always passes.
  const denied = cronAuthError(cronSecret, cronSecret, req.headers.get('authorization'))
  if (denied) {
    return typeof denied.body === 'string'
      ? new NextResponse(denied.body, { status: denied.status })
      : NextResponse.json(denied.body, { status: denied.status })
  }

  try {
    const now = new Date()
    const queued = await queueMissedRedacts(now)
    const purged = await purgeRedacted(now)
    console.log(`[shopify-app] purge: queued ${queued}, purged ${purged}`)
    return NextResponse.json({ queued, purged })
  } catch {
    // Fixed text only: a database error carries the query and its parameters.
    console.error('[shopify-app] purge failed')
    return NextResponse.json({ error: 'purge failed' }, { status: 500 })
  }
}
