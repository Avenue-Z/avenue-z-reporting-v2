// Google pauses our jobs for the rest of the month when their spending limit is reached. A paused job can't say that itself, so we ask Google.
import { errorLabel } from '@/lib/aeo-outbound/log'
import { googleToken } from '@/lib/technical-audit/google'

const setting = () => process.env.CREATIVE_FUNNEL_SPEND_CAP?.trim()

/** The setting goes in with our 5 AM refresh, so numbers are due every day. One that's mistyped still counts: then the page speaks up
 *  and the log says what's wrong, instead of the whole check going quiet. */
export const morningsOn = () => !!setting()

/** `<project>/<billing account>/<budget>`: the project our jobs run in, and the budget that holds its spend cap. */
export function spendCap(value = setting()) {
  const parts = value?.match(/^([a-z][a-z0-9-]{4,28}[a-z0-9])\/((?:[0-9A-F]{6}-){2}[0-9A-F]{6})\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/)
  return parts ? { project: parts[1], url: `https://billingbudgets.googleapis.com/v1/billingAccounts/${parts[2]}/budgets/${parts[3]}` } : null
}

/** True only when Google says the limit is reached. When we can't tell, that's false and one line in the log. Gives up after 3 seconds. */
export async function limitReached(): Promise<boolean> {
  const unread = (why: string) => {
    console.error(`[creative-funnel] spending limit not read ${why}`)
    return false
  }
  const cap = spendCap()
  if (!cap) return morningsOn() ? unread('reason=setting') : false
  const signal = AbortSignal.timeout(3_000)
  const expired = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  try {
    const read = async () => {
      const token = await googleToken(['https://www.googleapis.com/auth/cloud-platform'])
      const response = await fetch(cap.url, {
        headers: { Authorization: `Bearer ${token}`, 'x-goog-user-project': cap.project }, cache: 'no-store', redirect: 'error', signal,
      })
      if (!response.ok) return unread(`status=${response.status}`)
      const state = (await response.json())?.spendCap?.outputState
      if (state === 'ENFORCED') return true
      return state === 'CONFIGURED' || state === 'AWAITING_NEXT_PERIOD' ? false : unread('reason=no_state')
    }
    return await Promise.race([read(), expired])
  } catch (e) {
    return unread(`reason=${signal.aborted ? 'timeout' : errorLabel(e)}`)
  }
}
