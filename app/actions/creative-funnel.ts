'use server'

import { headers } from 'next/headers'
import { auth } from '@/auth'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { originAllowed } from '@/lib/aeo-outbound/permissions'
import { isStaff } from '@/lib/auth/route-access'
import { FIVE_MINUTES, refreshJob, type PullResult } from '@/lib/creative-funnel/refresh'
import { closeDead, enqueue, failStart, latestReport, readRefresh } from '@/lib/creative-funnel/refresh-store'
import { limitReached } from '@/lib/creative-funnel/spend-cap'
import { startJob } from '@/lib/creative-funnel/start-job'

export async function pullNewNumbers(clientSlug: string): Promise<PullResult> {
  const refused = { ok: false, reason: 'refused' } as const
  try {
    const job = refreshJob(process.env.CREATIVE_FUNNEL_REFRESH_JOB)
    if (!job) return refused
    const h = await headers()
    if (!originAllowed(h.get('origin'), h.get('host'))) return refused
    const session = await auth()
    if (!session?.user?.email || !isStaff(session.user)) return refused

    if (typeof clientSlug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(clientSlug)) {
      return { ok: false, reason: 'unknown_client' }
    }
    const report = await latestReport(clientSlug)
    if (!report) return { ok: false, reason: 'unknown_client' }
    await closeDead(clientSlug)
    // The job refuses a paused client too. Stopping here saves the start and says why.
    if (report.paused) return { ok: false, reason: 'paused' }
    const current = await readRefresh(clientSlug, report)
    if (current?.status === 'running') return { ok: true, row: current }

    const restarting = current?.status === 'waiting'
    // Its own start may still be coming up, and with work ahead an extra job would only wait too.
    if (restarting && (current.behind || Date.now() - current.requestedAt <= FIVE_MINUTES)) {
      return { ok: true, row: current, joined: true }
    }
    if (!restarting && current?.limit) return { ok: false, reason: 'limit', until: current.limit.until }
    // Google may take the start and then never run it. Asking first leaves nothing waiting, and says why.
    if (await limitReached()) return { ok: false, reason: 'spending_limit' }
    const created = restarting ? undefined : await enqueue(clientSlug, session.user.email)
    // A conflict joins the winner without another POST. A restart never owns the waiting row.
    const started = !(created || restarting) || await startJob(job, `client=${clientSlug}`)
    if (!started && created && await failStart(created)) return { ok: false, reason: 'start_failed' }

    const row = await readRefresh(clientSlug, await latestReport(clientSlug) ?? report)
    if (!row) return { ok: false, reason: 'unavailable' }
    if (!started && restarting && row.id === current.id && row.status === 'waiting') {
      return { ok: false, reason: 'start_failed' }
    }
    return { ok: true, row }
  } catch (e) {
    console.error(`[creative-funnel] pull failed reason=${errorLabel(e)}`)
    return { ok: false, reason: 'unavailable' }
  }
}
