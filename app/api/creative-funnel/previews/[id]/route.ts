import { auth } from '@/auth'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { isReportId } from '@/lib/aeo-outbound/store'
import { refusalLine } from '@/lib/auth/log-id'
import { setupAccess } from '@/lib/creative-funnel/access'
import { reply } from '@/lib/creative-funnel/page-reply'
import { setupJob } from '@/lib/creative-funnel/setup'
import { getPreviewPage } from '@/lib/creative-funnel/setup-store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const missing = () => reply(404, "This preview isn't here. Go back and open it again.")

/** One page of a preview, for people who can set up clients, in the same locked frame as a report. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!setupJob()) return missing()
    const user = (await auth())?.user
    const access = await setupAccess(user)
    if (!access.ok) {
      if (access.reason === 'unavailable') return reply(503, "Can't check that right now. Try again.")
      console.warn(await refusalLine('creative-funnel preview refused', user))
      return reply(403, "You don't have access to this.")
    }
    const { id } = await params
    if (!isReportId(id)) return missing()
    const page = await getPreviewPage(id)
    if (!page) return missing()
    return page.opens ? reply(200, page.html) : reply(403, "Type in Ads Manager's numbers first.")
  } catch (e) {
    console.error(`[creative-funnel] preview read failed reason=${errorLabel(e)}`)
    return reply(503, "Can't load this right now.")
  }
}
