/**
 * Daily deletion of the install rows whose shop/redact request is over 14 days old (lib/shopify-app/installs.ts).
 *
 * Auth: requires `Authorization: Bearer <CRON_SECRET>` (Vercel Cron sends it), as app/api/tech-audit/sweep/route.ts.
 */
import { NextResponse } from 'next/server'
import { cronAuthError } from '@/lib/cache-warm/run'
import { purgeRedacted } from '@/lib/shopify-app/installs'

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
    return NextResponse.json({ purged: await purgeRedacted(new Date()) })
  } catch {
    // Fixed text only: a database error carries the query and its parameters.
    console.error('[shopify-app] purge failed')
    return NextResponse.json({ error: 'purge failed' }, { status: 500 })
  }
}
