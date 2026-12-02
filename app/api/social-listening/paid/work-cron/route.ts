// The Paid Ads Sentiment cron fallback (spec 4): one worker pass over every running run, so a run left when a browser closed
// still finishes. At :05 and :35 (vercel.json). Auth: `Authorization: Bearer <CRON_SECRET>`, checked by cronAuthError
// (lib/cache-warm/run.ts), as the other cron routes. With no client on the Paid setting it stops after one query on the clients
// table, so it never reads the job tables of a database without migration 0033 (Paul, #575 review); otherwise an idle pass is
// three queries (markStalled, runningRunIds, claimSteps).
import { NextResponse } from 'next/server'
import { cronAuthError } from '@/lib/cache-warm/run'
import { paidClientExists } from '@/lib/organic-social/paid-sentiment/store'
import { runPass } from '@/lib/organic-social/paid-sentiment/worker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function GET(req: Request) {
  const startedAt = Date.now()
  const err = cronAuthError(process.env.CRON_SECRET, process.env.AUTH_SECRET, req.headers.get('authorization'))
  if (err) return NextResponse.json(err.body, { status: err.status })
  if (!(await paidClientExists())) return NextResponse.json({ skipped: 'no-paid-client' })
  return NextResponse.json(await runPass({ runId: null, startedAt }))
}
