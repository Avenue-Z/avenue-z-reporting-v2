// Asks Google to start one of our jobs. It sends nothing but "start": the job reads what to do from the database.
import { errorLabel } from '@/lib/aeo-outbound/log'
import { googleToken } from '@/lib/technical-audit/google'

/** `job` is a setting already checked by setupJob. True only when Google accepted it, within 10 seconds. */
export async function startJob(job: string): Promise<boolean> {
  const signal = AbortSignal.timeout(10_000)
  const expired = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  try {
    const run = async () => {
      const token = await googleToken(['https://www.googleapis.com/auth/cloud-platform'])
      if (!token || signal.aborted) return false
      const response = await fetch(`https://run.googleapis.com/v2/${job}:run`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal, redirect: 'error',
      })
      return response.ok
    }
    return await Promise.race([run(), expired])
  } catch (e) {
    console.error(`[creative-funnel] start failed reason=${errorLabel(e)}`)
    return false
  }
}
