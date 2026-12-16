import { Viewer } from '@/components/creative-funnel/viewer'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { requireStaff } from '@/lib/auth/page-access'
import { pulledLine, rangeLine } from '@/lib/creative-funnel/dates'
import { pick } from '@/lib/creative-funnel/pick'
import { listReports, type Report } from '@/lib/creative-funnel/store'

export default async function CreativeFunnelPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string | string[]; range?: string | string[] }>
}) {
  const { client, range } = await searchParams
  await requireStaff()

  const heading = <h1 className="text-2xl font-bold text-white">Creative Funnel</h1>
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
  const pulled = pulledLine(report.pulledAt, new Date())
  const options = reports.map(({ id, clientSlug, clientName, rangeKey, label }) => ({
    id, clientSlug, clientName, rangeKey, label,
  }))

  return (
    <>
      {heading}
      {note && <p className="mt-2 text-sm text-white">{note}</p>}
      <div className="mt-2 mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
        <p className="font-medium text-white">{rangeLine(report.since, report.until)}</p>
        <p className="text-text-muted">{pulled.text}</p>
        {pulled.old && <p style={{ color: '#FFFC60' }}>These numbers may be out of date.</p>}
      </div>
      <Viewer reports={options} current={report.id} />
    </>
  )
}
