import Link from 'next/link'
import { Refresh } from '@/components/creative-funnel/refresh'
import { Viewer } from '@/components/creative-funnel/viewer'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { requireStaff } from '@/lib/auth/page-access'
import { setupAccess } from '@/lib/creative-funnel/access'
import { pulledLine, rangeLine } from '@/lib/creative-funnel/dates'
import { pick } from '@/lib/creative-funnel/pick'
import { CLIENTS_PATH, setupJob } from '@/lib/creative-funnel/setup'
import { landed, missingLine, refreshJob, SPENDING_LIMIT } from '@/lib/creative-funnel/refresh'
import { inMornings, latestReport, readRefresh, shownLoadId } from '@/lib/creative-funnel/refresh-store'
import { limitReached, morningsOn } from '@/lib/creative-funnel/spend-cap'
import { listReports, type Report } from '@/lib/creative-funnel/store'

async function readQueue(report: Report, late: boolean) {
  try {
    const [shown, latest, daily] = await Promise.all([
      shownLoadId(report.id), latestReport(report.clientSlug), late && inMornings(report.clientSlug),
    ])
    if (shown && latest) return { shown, daily, row: await readRefresh(report.clientSlug, latest) }
  } catch (e) {
    console.error(`[creative-funnel] refresh read failed reason=${errorLabel(e)}`)
  }
  return null
}

const line = (text: string) => <p role="status" className="mt-1 text-white">{text}</p>

export default async function CreativeFunnelPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string | string[]; range?: string | string[] }>
}) {
  const { client, range } = await searchParams
  const session = await requireStaff()
  const canSetUp = setupJob() ? (await setupAccess(session.user)).ok : false

  const title = <h1 className="text-2xl font-bold text-white">Creative Funnel</h1>
  const heading = canSetUp ? (
    <div className="flex flex-wrap items-baseline gap-x-4">
      {title}
      <Link href={CLIENTS_PATH} className="text-sm text-white underline underline-offset-4">Clients</Link>
    </div>
  ) : title
  let reports: Report[]
  try {
    reports = await listReports()
  } catch (e) {
    console.error(`[creative-funnel] list failed reason=${errorLabel(e)}`)
    return <>{heading}<p className="mt-3 text-sm text-text-muted">Can&apos;t load this right now.</p></>
  }

  const selected = pick(reports, client, range)
  if (!selected) {
    return <>{heading}<p className="mt-3 text-sm text-text-muted">No reports here yet.</p></>
  }

  const { report, note } = selected
  const enabled = !!refreshJob(process.env.CREATIVE_FUNNEL_REFRESH_JOB)
  const mornings = morningsOn()
  const now = new Date()
  const pulled = pulledLine(report.pulledAt, now)
  // Keep the date of this range on screen. The daily warning is for the client's newest pull.
  const late = (enabled || mornings)
    && reports.filter((r) => r.clientSlug === report.clientSlug).every((r) => pulledLine(r.pulledAt, now, true).old)
  const wanted = !report.paused && (enabled || (mornings && late))
  const queue = wanted ? await readQueue(report, mornings && late) : null
  // A client the mornings leave out isn't due every day. With no button either, it keeps the weekly warning.
  const old = enabled || (wanted && (!queue || queue.daily)) ? late : pulled.old
  const due = queue?.daily ? queue.row : null
  // Google lets a pull that's under way finish, and one that just landed is there to show. Those have their own line.
  const limit = due !== null && due.status !== 'running' && !landed(due, queue!.shown) && await limitReached()
  const missing = queue ? missingLine(due, queue.shown, now.getTime(), enabled) : ''

  function status() {
    if (!wanted) return null
    if (limit) return line(SPENDING_LIMIT)
    if (!queue) return line(`Can't check that right now. ${enabled ? 'Try again.' : 'Reload the page.'}`)
    if (!enabled) return missing && line(missing)
    return (
      <Refresh key={report.id} client={report.clientSlug} range={report.rangeKey}
        initial={queue.row} shownLoadId={queue.shown} initialNow={now.getTime()} missing={missing} />
    )
  }
  const options = reports.map(({ id, clientSlug, clientName, rangeKey, label }) => ({
    id, clientSlug, clientName, rangeKey, label,
  }))

  return (
    <div className="@container">
      {/* The shared Tools layout pads the page by 2rem on each side. Let the grid
          reserve exactly the height of the header and menus, even when they wrap. */}
      <div className="group grid h-[calc(100dvh-4rem)] grid-cols-1 grid-rows-[auto_auto_minmax(8rem,1fr)] gap-4 @min-[54rem]:grid-cols-[1fr_56%] @min-[54rem]:grid-rows-[auto_minmax(8rem,1fr)]">
        <header className="min-w-0 self-center text-sm [overflow-wrap:anywhere]">
          {heading}
          {/* Reserve the space but hide the old dates while a new selection is pending. */}
          <div className="mt-1 group-has-[[data-pending]]:invisible">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <p className="font-medium text-white">{rangeLine(report.since, report.until)}</p>
              <p className="text-text-muted">{pulled.text}</p>
              {old && <p style={{ color: '#FFFC60' }}>These numbers may be out of date.</p>}
            </div>
            {report.paused && <p className="mt-1 text-white">This client is paused. These are its last numbers.</p>}
            {status()}
            {note && <p className="mt-1 text-white">{note}</p>}
          </div>
        </header>
        <Viewer reports={options} current={report.id} {...(enabled && { refreshEnabled: true })} />
      </div>
    </div>
  )
}
