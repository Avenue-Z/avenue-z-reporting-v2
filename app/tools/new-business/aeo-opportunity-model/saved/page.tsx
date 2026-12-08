import Link from 'next/link'
import { requireStaff } from '@/lib/auth/page-access'
import { outboundAccess } from '@/lib/aeo-outbound/access'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { NoAccess } from '@/components/aeo-outbound/no-access'
import { OPPORTUNITY_PATH } from '@/lib/aeo-opportunity-model/presentation'
import { listSavedVersions } from '@/lib/aeo-opportunity-model/store'

const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'America/New_York' })

export default async function AeoOpportunityHistoryPage({ searchParams }: {
  searchParams: Promise<{ before?: string | string[] }>
}) {
  const session = await requireStaff()
  const access = await outboundAccess(session.user)
  if (!access.ok) return <NoAccess admins={access.admins} unavailable={access.reason === 'unavailable'} />

  const { before } = await searchParams
  const history = await listSavedVersions(before).catch((error) => {
    console.error(`[aeo-opportunity-model] history failed reason=${errorLabel(error)}`)
    return null
  })
  return (
    <div className="space-y-5 text-white">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-extrabold sm:text-3xl">Saved Opportunity Model versions</h1>
        <Link className="text-sm font-bold text-brand-cyan hover:underline" href={OPPORTUNITY_PATH}>Start an opportunity</Link>
      </header>
      {!history ? <p role="status">Could not load saved versions. Reload to try again.</p> : history.rows.length ? (
        <div className="overflow-x-auto rounded-xl border border-white/10 bg-bg-surface">
          <table className="w-full min-w-[43rem] text-left text-sm">
            <thead className="bg-bg-subtle text-white/70"><tr>
              <th scope="col" className="px-4 py-3">Project</th><th scope="col" className="px-4 py-3">Saved result</th>
              <th scope="col" className="px-4 py-3">Version saved (ET)</th>
              <th scope="col" className="px-4 py-3">Presented (ET)</th>
            </tr></thead>
            <tbody>{history.rows.map((row) => (
              <tr key={row.id} className="border-t border-white/10">
                <th scope="row" className="px-4 py-3 font-semibold">
                  <Link className="text-brand-cyan hover:underline" href={`${OPPORTUNITY_PATH}/saved/${row.id}`}>{row.project}</Link>
                  <p className="text-xs font-normal text-white/70">{row.brand}</p>
                </th>
                <td className="px-4 py-3">
                  {row.scenario ?? '—'}
                  {row.resultLabel && row.resultValue && <p className="text-xs text-white/70">{row.resultLabel} {row.resultValue}</p>}
                </td>
                <td className="px-4 py-3"><time dateTime={row.savedAt.toISOString()}>{date.format(row.savedAt)}</time><p className="text-xs text-white/70">{row.savedBy}</p></td>
                <td className="px-4 py-3">{row.presentedAt ? (
                  <><time dateTime={row.presentedAt.toISOString()}>{date.format(row.presentedAt)}</time><p className="text-xs text-white/70">{row.presentedBy}</p></>
                ) : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="text-sm text-white/75">No versions saved yet.</p>}
      {history?.next && <Link className="text-sm font-bold text-brand-cyan hover:underline" href={`${OPPORTUNITY_PATH}/saved?before=${history.next}`}>Older versions</Link>}
    </div>
  )
}
