import type { Metadata } from 'next'
import { requireStaff } from '@/lib/auth/page-access'
import { outboundAccess } from '@/lib/aeo-outbound/access'
import { NoAccess } from '@/components/aeo-outbound/no-access'
import { NewOpportunityFlow } from '@/components/aeo-opportunity-model/flow'

export const metadata: Metadata = { title: 'AEO Opportunity Model Tool' }

/** Step 1 of a new opportunity, before any draft exists (spec 4, 5.2). Continue or the sample link makes the draft. */
export default async function NewOpportunityPage() {
  const session = await requireStaff()
  const access = await outboundAccess(session.user)
  if (!access.ok) return <NoAccess admins={access.admins} unavailable={access.reason === 'unavailable'} />
  return <NewOpportunityFlow />
}
