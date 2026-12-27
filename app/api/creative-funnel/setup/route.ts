import { auth } from '@/auth'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { setupAccess } from '@/lib/creative-funnel/access'
import { isAccountId, setupJob } from '@/lib/creative-funnel/setup'
import { readSetup } from '@/lib/creative-funnel/setup-store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'no-store' }
const missing = () => new Response("This client isn't here.", { status: 404, headers })

/** The same state the client's page was built from, so an open page can catch up. */
export async function GET(request: Request) {
  try {
    if (!setupJob()) return missing()
    const access = await setupAccess((await auth())?.user)
    if (!access.ok) {
      return access.reason === 'unavailable'
        ? new Response("Can't check that right now.", { status: 503, headers })
        : new Response("You don't have access to this.", { status: 403, headers })
    }
    const account = new URL(request.url).searchParams.get('account')
    if (!isAccountId(account)) return missing()
    return Response.json(await readSetup(account), { headers })
  } catch (e) {
    console.error(`[creative-funnel] setup read failed reason=${errorLabel(e)}`)
    return new Response("Can't check that right now.", { status: 503, headers })
  }
}
