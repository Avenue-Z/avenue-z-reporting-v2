import Link from 'next/link'
import { Refresh } from '@/components/creative-funnel/refresh'
import { Viewer } from '@/components/creative-funnel/viewer'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { requireStaff } from '@/lib/auth/page-access'
import { setupAccess } from '@/lib/creative-funnel/access'
import { pulledLine, rangeLine } from '@/lib/creative-funnel/dates'
import { pick } from '@/lib/creative-funnel/pick'
import { CLIENTS_PATH, setupJob } from '@/lib/creative-funnel/setup'
import { missingLine, refreshJob, SPENDING_LIMIT } from '@/lib/creative-funnel/refresh'
import { latestReport, readRefresh, shownLoadId } from '@/lib/creative-funnel/refresh-store'
import { limitReached, spendCap } from '@/lib/creative-funnel/spend-cap'
import { listReports, type Report } from '@/lib/creative-funnel/store'

async function readQueue(report: Report) {
  try {
    const [shown, latest] = await Promise.all([shownLoadId(report.id), latestReport(report.clientSlug)])
    if (shown && latest) return { shown, row: await readRefresh(report.clientSlug, latest) }
  } catch (e) {
    console.error(`[creative-funnel] refresh read failed reason=${errorLabel(e)}`)
  }
  return null
}

const line = (text: string) => <p role="status" className="mt-1 text-white">{text}</p>

/** The button with its line, and why today's numbers aren't here when they should be. */
async function refreshStatus(report: Report, button: boolean, late: boolean) {
  const [queue, limit] = await Promise.all([readQueue(report), late && limitReached()])
  if (limit) return line(SPENDING_LIMIT)
  if (!queue) return line("Can't check that right now. Try again.")
  const now = Date.now()
  const missing = late && missingLine(queue.row, now, button)
  return (
    <>
      {missing && line(missing)}
      {button && (
        <Refresh key={report.id} client={report.clientSlug} range={report.rangeKey}
          initial={queue.row} shownLoadId={queue.shown} initialNow={now} />
      )}
    </>
  )
}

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
  // With the spending limit set, our 5 AM refresh is on, so a day without new numbers is late even before there's a button.
  const daily = enabled || !!spendCap()
  const now = new Date()
  const pulled = pulledLine(report.pulledAt, now)
  // Keep the date of this range on screen. The daily warning is for the client's newest pull.
  const old = daily
    ? reports.filter((r) => r.clientSlug === report.clientSlug).every((r) => pulledLine(r.pulledAt, now, true).old)
    : pulled.old
  const control = (enabled || (daily && old)) && !report.paused ? await refreshStatus(report, enabled, old) : null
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
            {control}
            {note && <p className="mt-1 text-white">{note}</p>}
          </div>
        </header>
        <Viewer reports={options} current={report.id} {...(enabled && { refreshEnabled: true })} />
      </div>
    </div>
  )
}
