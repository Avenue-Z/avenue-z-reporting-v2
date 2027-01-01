import { notFound } from 'next/navigation'
import { ClientSetup } from '@/components/creative-funnel/client-setup'
import { Back, NoSetup } from '@/components/creative-funnel/setup-shell'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { requireStaff } from '@/lib/auth/page-access'
import { setupAccess } from '@/lib/creative-funnel/access'
import { CLIENTS_PATH, isAccountId, setupJob } from '@/lib/creative-funnel/setup'
import { history, readSetup } from '@/lib/creative-funnel/setup-store'
import { limitReached } from '@/lib/creative-funnel/spend-cap'

export default async function ClientPage({ params }: { params: Promise<{ account: string }> }) {
  const { account } = await params
  const session = await requireStaff()
  if (!setupJob() || !isAccountId(account)) notFound()
  const back = <Back href={CLIENTS_PATH}>Clients</Back>
  const access = await setupAccess(session.user)
  if (!access.ok) return <>{back}<NoSetup access={access} /></>

  const owner = access.role === 'owner'
  let state: Awaited<ReturnType<typeof readSetup>>, past: Awaited<ReturnType<typeof history>>, limit: boolean
  try {
    [state, past, limit] = await Promise.all([readSetup(account), owner ? history(account) : [], limitReached()])
  } catch (e) {
    console.error(`[creative-funnel] client read failed reason=${errorLabel(e)}`)
    return <>{back}<p className="text-sm text-white">Can&apos;t load this client right now.</p></>
  }
  if (!state.client && !state.broken && !state.request) return <>{back}<p className="text-sm text-white">This client isn&apos;t here.</p></>
  return <>{back}<ClientSetup key={account} accountId={account} initial={state} owner={owner} history={past} limit={limit} /></>
}
