import { redirect } from 'next/navigation'
import { requireStaff } from '@/lib/auth/page-access'
import { opportunityAccess } from '@/lib/aeo-opportunity-model/access'
import { ModelNoAccess } from '@/components/aeo-opportunity-model/no-access'
import { OPPORTUNITY_PATH } from '@/lib/aeo-opportunity-model/presentation'

/**
 * The old saved list is the hub's Saved tab now (spec 4). An old `before` was a version id. The hub pages by its own
 * cursor, so the page reads no query and every link lands on the Saved tab's first page (spec review log item 2).
 */
export default async function AeoOpportunityHistoryPage() {
  const session = await requireStaff()
  const access = await opportunityAccess(session.user)
  if (!access.ok) return <ModelNoAccess />
  redirect(`${OPPORTUNITY_PATH}?tab=saved`)
}
