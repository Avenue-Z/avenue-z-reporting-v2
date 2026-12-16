import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireStaff } from '@/lib/auth/page-access'
import { opportunityAccess } from '@/lib/aeo-opportunity-model/access'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { ModelNoAccess } from '@/components/aeo-opportunity-model/no-access'
import { versionIdSchema } from '@/lib/aeo-opportunity-model/presentation'
import { getSavedVersion } from '@/lib/aeo-opportunity-model/store'
import { SavedOpportunityPresentation } from '@/components/aeo-opportunity-model/preview'
import { OPEN_FAILED } from '@/components/aeo-opportunity-model/messages'

export const metadata: Metadata = { title: 'AEO Opportunity Model Tool' }

export default async function AeoOpportunitySavedPage({ params }: {
  params: Promise<{ versionId: string }>
}) {
  const session = await requireStaff()
  const access = await opportunityAccess(session.user)
  if (!access.ok) return <ModelNoAccess />

  const { versionId } = await params
  const id = versionIdSchema.safeParse(versionId)
  if (!id.success) notFound()
  const saved = await getSavedVersion(id.data).catch((error) => {
    console.error(`[aeo-opportunity-model] version read failed reason=${errorLabel(error)}`)
    return undefined
  })
  if (saved === undefined) return <p role="status">{OPEN_FAILED}</p>
  if (!saved) notFound()
  const { reviewedBy, reviewedAt } = saved
  const review = reviewedBy && reviewedAt ? { by: reviewedBy, at: reviewedAt.toISOString() } : null
  return <SavedOpportunityPresentation key={saved.id} id={saved.id} presentation={saved.presentation} isPresented={saved.presentedAt !== null} review={review} />
}
