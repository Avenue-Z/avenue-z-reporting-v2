'use server'

// Approve and revoke a Paid Ads Sentiment run (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, 4, 9).
// Approvers only (COMMENTARY_APPROVERS, via slCapabilities). Approving clears the month's other approval first; revoking
// leaves the month with none, and a client loses the Paid pill. Each expires the db tag with updateTag after a write that took
// effect, as every action that saves does (app/actions/cache-invalidation.test.ts). The job's own writes (draft, work, the cron)
// need none: nothing they write is read through the db-tagged cache.
import { updateTag } from 'next/cache'
import { auth } from '@/auth'
import { getClientBySlug } from '@/lib/db/queries'
import { slCapabilities } from '@/lib/organic-social/social-listening/capabilities'
import { approveRun, revokeRun } from '@/lib/organic-social/paid-sentiment/store'

type Result = { ok: true } | { ok: false; error: string }

async function approver() {
  const session = await auth()
  const email = session?.user?.email ?? null
  return { email, canApprove: !!email && slCapabilities(session?.user?.role, email).canApprove }
}

export async function approvePaidRun(clientSlug: string, runId: string): Promise<Result> {
  const who = await approver()
  if (!who.canApprove) return { ok: false, error: 'forbidden' }
  const client = await getClientBySlug(clientSlug)
  if (!client) return { ok: false, error: 'client not found' }
  const r = await approveRun(client.id, runId, who.email!)
  if (r === 'conflict') return { ok: false, error: 'Someone else just approved a draft for this month. Reload to see it.' }
  if (r !== 'ok') return { ok: false, error: 'This draft is not ready to approve.' }
  updateTag('db')
  return { ok: true }
}

export async function revokePaidRun(clientSlug: string, runId: string): Promise<Result> {
  const who = await approver()
  if (!who.canApprove) return { ok: false, error: 'forbidden' }
  const client = await getClientBySlug(clientSlug)
  if (!client) return { ok: false, error: 'client not found' }
  if (!(await revokeRun(client.id, runId))) return { ok: false, error: 'This draft is not approved.' }
  updateTag('db')
  return { ok: true }
}
