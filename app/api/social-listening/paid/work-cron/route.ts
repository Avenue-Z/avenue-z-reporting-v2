// The Paid Ads Sentiment cron fallback (spec 4): one worker pass over every running run, so a run left when a browser closed
// still finishes. At :05 and :35 (vercel.json). Auth: `Authorization: Bearer <CRON_SECRET>`, checked by cronAuthError
// (lib/cache-warm/run.ts), as the other cron routes. With no step waiting it is one indexed query.
import { NextResponse } from 'next/server'
import { cronAuthError } from '@/lib/cache-warm/run'
import { runPass } from '@/lib/organic-social/paid-sentiment/worker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function GET(req: Request) {
  const startedAt = Date.now()
  const err = cronAuthError(process.env.CRON_SECRET, process.env.AUTH_SECRET, req.headers.get('authorization'))
  if (err) return NextResponse.json(err.body, { status: err.status })
  return NextResponse.json(await runPass({ runId: null, startedAt }))
}
