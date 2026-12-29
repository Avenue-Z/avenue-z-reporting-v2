import { auth } from '@/auth'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { isReportId } from '@/lib/aeo-outbound/store'
import { refusalLine } from '@/lib/auth/log-id'
import { isStaff } from '@/lib/auth/route-access'
import { reply } from '@/lib/creative-funnel/page-reply'
import { getPage } from '@/lib/creative-funnel/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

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
