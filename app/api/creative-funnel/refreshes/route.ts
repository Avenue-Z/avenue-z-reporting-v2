import { auth } from '@/auth'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { isStaff } from '@/lib/auth/route-access'
import { refreshJob } from '@/lib/creative-funnel/refresh'
import { latestReport, readRefresh } from '@/lib/creative-funnel/refresh-store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'no-store' }
const missing = () => new Response("This client isn't here.", { status: 404, headers })

export async function GET(request: Request) {
  try {
    const session = await auth()
    if (!session?.user || !isStaff(session.user)) {
      return new Response("You don't have access to this.", { status: 403, headers })
    }
    const slug = new URL(request.url).searchParams.get('client')
    if (!refreshJob(process.env.CREATIVE_FUNNEL_REFRESH_JOB) || !slug) return missing()
    const report = await latestReport(slug)
    if (!report) return missing()
    const row = await readRefresh(slug, report)
    return Response.json({ row }, { headers })
  } catch (e) {
    console.error(`[creative-funnel] refresh read failed reason=${errorLabel(e)}`)
    return new Response("Can't check that right now.", { status: 503, headers })
  }
}
