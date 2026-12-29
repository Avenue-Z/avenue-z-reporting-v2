import { notFound } from 'next/navigation'
import { AddClient } from '@/components/creative-funnel/add-client'
import { Back, NoSetup } from '@/components/creative-funnel/setup-shell'
import { requireStaff } from '@/lib/auth/page-access'
import { setupAccess } from '@/lib/creative-funnel/access'
import { CLIENTS_PATH, setupJob } from '@/lib/creative-funnel/setup'

export default async function AddClientPage() {
  const session = await requireStaff()
  if (!setupJob()) notFound()
  const access = await setupAccess(session.user)
  return (
    <>
      <Back href={CLIENTS_PATH}>Clients</Back>
      <h1 className="mb-6 text-2xl font-bold text-white">Add a client</h1>
      {access.ok ? <AddClient /> : <NoSetup access={access} />}
    </>
  )
}
