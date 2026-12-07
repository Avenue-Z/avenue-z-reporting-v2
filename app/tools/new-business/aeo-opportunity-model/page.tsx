import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireStaff } from '@/lib/auth/page-access'
import { outboundAccess } from '@/lib/aeo-outbound/access'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { NoAccess } from '@/components/aeo-outbound/no-access'
import { PREVIEW_EXAMPLE } from '@/lib/aeo-opportunity-model/preview-example'
import { versionIdSchema } from '@/lib/aeo-opportunity-model/presentation'
import { getSavedVersion } from '@/lib/aeo-opportunity-model/store'
import { OpportunityModelPreview } from '@/components/aeo-opportunity-model/preview'

export const metadata: Metadata = { title: 'AEO Opportunity Model Tool' }

export default async function AeoOpportunityModelPage({ searchParams }: {
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const session = await requireStaff()
  const access = await outboundAccess(session.user)
  if (!access.ok) return <NoAccess admins={access.admins} unavailable={access.reason === 'unavailable'} />

  const { from } = await searchParams
  if (from === undefined) return <OpportunityModelPreview example={PREVIEW_EXAMPLE} />
  const id = versionIdSchema.safeParse(from)
  if (!id.success) notFound()
  const previous = await getSavedVersion(id.data).catch((error) => {
    console.error(`[aeo-opportunity-model] open for edit failed reason=${errorLabel(error)}`)
    return undefined
  })
  if (previous === undefined) return <p role="status">Could not open the saved version. Reload to try again.</p>
  if (!previous) notFound()
  const { prospect, inputs } = previous.presentation
  return <OpportunityModelPreview key={previous.id} example={PREVIEW_EXAMPLE} previous={{ id: previous.id, prospect, inputs }} />
}
