'use server'
// What a person can ask for when they add or set up a client. Each request becomes one row that our job reads. Nothing here
// changes a client, a report or a number.
import { headers } from 'next/headers'
import { refresh } from 'next/cache'
import { auth } from '@/auth'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { originAllowed } from '@/lib/aeo-outbound/permissions'
import { isAvenueZEmail } from '@/lib/commentary/permissions'
import { mayAsk, setupAccess } from '@/lib/creative-funnel/access'
import { readPeople, savePeople } from '@/lib/creative-funnel/people-store'
import { allowed, DEAD_RUNNING, isAccountId, KINDS, readPayload, setupJob, type SetupKind, type SetupState } from '@/lib/creative-funnel/setup'
import { addRequest, closeDead, failStart, getClient, openRequest, readSetup } from '@/lib/creative-funnel/setup-store'
import { limitReached } from '@/lib/creative-funnel/spend-cap'
import { startJob } from '@/lib/creative-funnel/start-job'
import { OPTIONS_VERSION, validateView, type View, type ViewErrors } from '@/lib/creative-funnel/view'

export type SetupResult =
  /** `joined` is true when another request was already open for this account, so this one wasn't saved. */
  | { ok: true; state: SetupState; joined: boolean }
  | { ok: false; reason: 'refused' | 'unavailable' | 'invalid' | 'moved_on' | 'exists' | 'removed' | 'options_changed' | 'spending_limit' | 'start_failed'
      state?: SetupState; viewErrors?: ViewErrors }

async function who() {
  const h = await headers()
  if (!originAllowed(h.get('origin'), h.get('host'))) return null
  return (await auth())?.user ?? null
}

export async function requestSetup(kind: SetupKind, accountId: string, revision: number | null, payload: unknown): Promise<SetupResult> {
  try {
    const job = setupJob()
    if (!job || !KINDS.includes(kind)) return { ok: false, reason: 'refused' }
    const access = await setupAccess(await who())
    if (!access.ok) return { ok: false, reason: access.reason === 'unavailable' ? 'unavailable' : 'refused' }
    if (!mayAsk(access.role, kind)) return { ok: false, reason: 'refused' }

    const data = isAccountId(accountId) ? readPayload(kind, payload) : null
    if (!data) return { ok: false, reason: 'invalid' }
    if (kind === 'view') {
      if (data.options_version !== OPTIONS_VERSION) return { ok: false, reason: 'options_changed' }
      const viewErrors = validateView(data.view as View)
      if (Object.keys(viewErrors).length) return { ok: false, reason: 'invalid', viewErrors }
    }

    const { client, broken } = await getClient(accountId)
    if (broken) return { ok: false, reason: 'unavailable' }
    if (kind === 'add') {
      if (client) return { ok: false, reason: client.state === 'removed' ? 'removed' : 'exists' }
    } else if (!client || client.revision !== revision || !allowed(kind, client)) {
      return { ok: false, reason: 'moved_on', state: await readSetup(accountId) }
    }

    // Our job does all of these, and Google has paused it.
    if (await limitReached()) return { ok: false, reason: 'spending_limit' }

    await closeDead(accountId)
    const open = await openRequest(accountId)
    const created = open ? undefined : await addRequest(kind, accountId, kind === 'add' ? null : revision, data, access.email)
    // A row that has waited over 5 minutes may be one whose job never came up, so starting again is worth it. Before that its
    // own start may still be coming, and the page says it's working on it. Two people at once on a new one: only the one whose
    // row went in starts it. On an old one both do, and the spare job finds nothing left and stops.
    const start = !!created || (open?.status === 'waiting' && Date.now() - open.requestedAt > DEAD_RUNNING)
    const started = !start || await startJob(job, `account=${accountId} request=${created ?? open?.id} kind=${created ? kind : open?.kind}`)
    if (!started && created) await failStart(created)
    const state = await readSetup(accountId)
    // The job may have started even though Google's answer never came back. Then its row says so, not us.
    if (!started && state.request?.status !== 'running' && state.request?.status !== 'done') return { ok: false, reason: 'start_failed', state }
    return { ok: true, state, joined: !created }
  } catch (e) {
    // `kind` was checked before anything could throw. The account may not have been yet.
    const account = isAccountId(accountId) ? accountId : 'unchecked'
    console.error(`[creative-funnel] setup request failed account=${account} kind=${kind} reason=${errorLabel(e)}`)
    return { ok: false, reason: 'unavailable' }
  }
}

export type PeopleResult = { ok: true; adders: string[]; updatedAt: string | null } | { ok: false; error: string }
const MAX_ADDERS = 50

/** Owners only. `text` is one email per line, or split by commas. */
export async function savePeopleAction(text: string, expected: string | null): Promise<PeopleResult> {
  const failed = { ok: false, error: "Couldn't save that. Try again." } as const
  try {
    const refused = { ok: false, error: 'Only an owner can change this list.' } as const
    if (!setupJob()) return refused
    const access = await setupAccess(await who())
    if (!access.ok || access.role !== 'owner') return refused
    if (typeof text !== 'string' || !(expected === null || typeof expected === 'string')) return failed

    const adders = [...new Set(text.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))].sort()
    if (adders.length > MAX_ADDERS) return { ok: false, error: `At most ${MAX_ADDERS} people.` }
    if (!adders.every((a) => isAvenueZEmail(a) && /^[^@\s]{1,64}@[^@\s]+$/.test(a))) return { ok: false, error: 'Use full @avenuez.com emails, one per line.' }
    const conflict = { ok: false, error: 'Someone else just changed this list. Reload to see it.' } as const
    const now = await readPeople()
    if (now.updatedAt !== expected) return conflict
    if (JSON.stringify(now.adders) === JSON.stringify(adders)) return { ok: true, ...now }
    const at = new Date()
    if (!await savePeople(adders, now.adders, access.email, at, expected)) return conflict
    refresh()
    return { ok: true, adders, updatedAt: at.toISOString() }
  } catch (e) {
    console.error(`[creative-funnel] people save failed reason=${errorLabel(e)}`)
    return failed
  }
}
