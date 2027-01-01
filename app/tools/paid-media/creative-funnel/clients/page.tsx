import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cardCls, primaryBtnCls } from '@/components/aeo-outbound/ui'
import { PeopleForm } from '@/components/creative-funnel/people-form'
import { Back, NoSetup } from '@/components/creative-funnel/setup-shell'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { requireStaff } from '@/lib/auth/page-access'
import { owners, setupAccess } from '@/lib/creative-funnel/access'
import { pulledLine, rangeLine } from '@/lib/creative-funnel/dates'
import { readPeople, recentPeopleChanges } from '@/lib/creative-funnel/people-store'
import { SPENDING_LIMIT } from '@/lib/creative-funnel/refresh'
import { CLIENTS_PATH, doing, goalName, needs, setupJob, STATE_NAMES } from '@/lib/creative-funnel/setup'
import { listClients } from '@/lib/creative-funnel/setup-store'
import { limitReached } from '@/lib/creative-funnel/spend-cap'
import { listReports, type Report } from '@/lib/creative-funnel/store'

const REPORT_PATH = '/tools/paid-media/creative-funnel'

function dates(reports: Report[], slug: string | undefined, now: Date) {
  const mine = reports.filter((r) => r.clientSlug === slug)
  if (!mine.length) return ''
  const since = mine.map((r) => r.since).sort()[0], until = mine.map((r) => r.until).sort().at(-1)!
  const pulled = mine.map((r) => r.pulledAt).sort((a, b) => b.getTime() - a.getTime())[0]
  return `${rangeLine(since, until)}. ${pulledLine(pulled, now).text}`
}

async function people() {
  try {
    const [list, changes] = await Promise.all([readPeople(), recentPeopleChanges()])
    return <PeopleForm adders={list.adders} updatedAt={list.updatedAt} owners={owners()} changes={changes} />
  } catch (e) {
    console.error(`[creative-funnel] people read failed reason=${errorLabel(e)}`)
    return <p className="mt-8 text-sm text-white">Can&apos;t load the people list right now.</p>
  }
}

export default async function ClientsPage() {
  const session = await requireStaff()
  if (!setupJob()) notFound()
  const access = await setupAccess(session.user)
  if (!access.ok) return <><Back href={REPORT_PATH}>Creative Funnel</Back><NoSetup access={access} /></>

  const heading = (
    <>
      <Back href={REPORT_PATH}>Creative Funnel</Back>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <h1 className="text-2xl font-bold text-white">Clients</h1>
        <Link href={`${CLIENTS_PATH}/new`} className={primaryBtnCls}>Add a client</Link>
      </div>
    </>
  )
  let list: Awaited<ReturnType<typeof listClients>>, reports: Report[], limit: boolean
  try {
    [list, reports, limit] = await Promise.all([listClients(), listReports(), limitReached()])
  } catch (e) {
    console.error(`[creative-funnel] clients read failed reason=${errorLabel(e)}`)
    return <>{heading}<p className="text-sm text-white">Can&apos;t load this right now.</p></>
  }
  const now = new Date()
  const owner = access.role === 'owner'
  // Only owners can bring a removed client back, so only they see it here.
  const clients = list.clients.filter((c) => owner || c.client?.state !== 'removed')
  const rows = [
    ...clients.map(({ accountId, name, client, request }) => ({
      accountId, name, state: client ? STATE_NAMES[client.state] : 'Unknown', goal: client ? goalName(client) ?? 'Not picked yet' : '',
      dates: dates(reports, client?.slug, now), needs: client ? needs(client, request, now.getTime(), limit) : "Can't load this client right now.",
    })),
    ...list.starting.filter((r) => r.name !== null).map((r) => ({
      accountId: r.accountId, name: r.name!, state: 'Being checked', goal: '', dates: '', needs: doing(r, now.getTime(), limit).text || "The first check didn't finish",
    })),
  ]
  return (
    <>
      {heading}
      {limit && <p role="status" className="mb-4 text-sm text-white">{SPENDING_LIMIT}</p>}
      {rows.length === 0 ? <p className="text-sm text-text-muted">No clients here yet.</p> : (
        <div className={`${cardCls} overflow-x-auto`}>
          <table className="w-full min-w-[44rem] text-left text-sm text-white">
            <thead className="text-xs text-text-muted"><tr>{['Client', 'Goal', 'State', 'Dates', 'What it needs'].map((h) => <th key={h} scope="col" className="pb-2 pr-4 font-semibold">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.accountId} className="border-t border-white/[0.06] align-top">
                  <th scope="row" className="py-3 pr-4 font-semibold"><Link href={`${CLIENTS_PATH}/${r.accountId}`} className="underline underline-offset-4 [overflow-wrap:anywhere]">{r.name}</Link></th>
                  <td className="py-3 pr-4">{r.goal}</td><td className="py-3 pr-4">{r.state}</td><td className="py-3 pr-4">{r.dates}</td><td className="py-3">{r.needs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {owner && await people()}
    </>
  )
}
