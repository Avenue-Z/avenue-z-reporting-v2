import { auth } from '@/auth'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { REPORT_CSP } from '@/lib/aeo-outbound/sandbox'
import { isReportId } from '@/lib/aeo-outbound/store'
import { refusalLine } from '@/lib/auth/log-id'
import { isStaff } from '@/lib/auth/route-access'
import { getPage } from '@/lib/creative-funnel/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function reply(status: number, body: string) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': status === 200 ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': REPORT_CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  })
}

const missing = () => reply(404, "This report isn't here. Pick it again.")

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user || !isStaff(session.user)) {
    console.warn(await refusalLine('creative-funnel refused', session?.user))
    return reply(403, "You don't have access to this.")
  }

  const { id } = await params
  if (!isReportId(id)) return missing()
  let html: string | null
  try {
    html = await getPage(id)
  } catch (e) {
    console.error(`[creative-funnel] page read failed id=${id} reason=${errorLabel(e)}`)
    return reply(503, "Can't load this right now.")
  }
  return html === null ? missing() : reply(200, html)
}
