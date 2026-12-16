/**
 * Hourly check of the AEO Opportunity Model sheet (lib/aeo-opportunity-model/sheet/check.ts).
 *
 * Auth: requires `Authorization: Bearer <CRON_SECRET>` (Vercel Cron sends it), as app/api/tech-audit/sweep/route.ts.
 */
import { NextResponse } from 'next/server'
import { checkModelSheet } from '@/lib/aeo-opportunity-model/sheet/run'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return NextResponse.json({ error: 'CRON_SECRET not set' }, { status: 500 })
  if (req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  try {
    return NextResponse.json(await checkModelSheet(new Date()))
  } catch {
    // Fixed text only: a store error carries SQL and params.
    console.error('[aeo-model-sheet] check failed')
    return NextResponse.json({ error: 'check failed' }, { status: 500 })
  }
}
