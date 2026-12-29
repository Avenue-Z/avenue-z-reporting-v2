'use server'

import { headers } from 'next/headers'
import { auth } from '@/auth'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { originAllowed } from '@/lib/aeo-outbound/permissions'
import { isStaff } from '@/lib/auth/route-access'
import { FIVE_MINUTES, refreshJob, type PullResult } from '@/lib/creative-funnel/refresh'
import { closeDead, enqueue, failStart, latestReport, readRefresh } from '@/lib/creative-funnel/refresh-store'
import { googleToken } from '@/lib/technical-audit/google'

async function startJob(job: string, client: string): Promise<boolean> {
  const failed = (why: string) => {
    console.error(`[creative-funnel] start failed client=${client} ${why}`)
    return false
  }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10_000)
  const expired = new Promise<false>((resolve) => {
    controller.signal.addEventListener('abort', () => resolve(false), { once: true })
  })
  try {
    const token = await Promise.race([googleToken(['https://www.googleapis.com/auth/cloud-platform']), expired])
    if (!token || controller.signal.aborted) return failed('reason=timeout')
    const response = await Promise.race([fetch(`https://run.googleapis.com/v2/${job}:run`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: controller.signal, redirect: 'error',
    }), expired])
    if (!response) return failed('reason=timeout')
    return response.ok || failed(`status=${response.status}`)
  } catch (e) {
    return failed(`reason=${controller.signal.aborted ? 'timeout' : errorLabel(e)}`)
  } finally {
    clearTimeout(timeout)
  }
}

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
    // The job refuses a paused client too. Stopping here saves the start and says why.
    if (report.paused) return { ok: false, reason: 'paused' }
    await closeDead(clientSlug)
    const current = await readRefresh(clientSlug, report)
    if (current?.status === 'running') return { ok: true, row: current }

    const restarting = current?.status === 'waiting'
    // Its own start may still be coming up, and with work ahead an extra job would only wait too.
    if (restarting && (current.behind || Date.now() - current.requestedAt <= FIVE_MINUTES)) {
      return { ok: true, row: current, joined: true }
    }
    if (!restarting && current?.limit) return { ok: false, reason: 'limit', until: current.limit.until }
    const created = restarting ? undefined : await enqueue(clientSlug, session.user.email)
    // A conflict joins the winner without another POST. A restart never owns the waiting row.
    const started = !(created || restarting) || await startJob(job, clientSlug)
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
