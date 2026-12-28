// Asks Google to start one of our jobs. It sends nothing but "start": the job reads what to do from the database.
import { errorLabel } from '@/lib/aeo-outbound/log'
import { googleToken } from '@/lib/technical-audit/google'

/** `job` is a setting already checked by setupJob. True only when Google accepted it, within 10 seconds. Anything else is one
 *  line in the log. `request` says which request in that line, so it holds checked ids only, nothing a person typed. */
export async function startJob(job: string, request: string): Promise<boolean> {
  const failed = (why: string) => {
    console.error(`[creative-funnel] start failed ${request} ${why}`)
    return false
  }
  const signal = AbortSignal.timeout(10_000)
  const expired = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  try {
    const run = async () => {
      const token = await googleToken(['https://www.googleapis.com/auth/cloud-platform'])
      if (!token || signal.aborted) return null
      return fetch(`https://run.googleapis.com/v2/${job}:run`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal, redirect: 'error',
      })
    }
    const response = await Promise.race([run(), expired])
    if (!response) return failed('reason=no_token')
    return response.ok || failed(`status=${response.status}`)
  } catch (e) {
    return failed(`reason=${signal.aborted ? 'timeout' : errorLabel(e)}`)
  }
}
