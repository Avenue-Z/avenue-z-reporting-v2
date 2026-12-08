import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireStaff } from '@/lib/auth/page-access'
import { outboundAccess } from '@/lib/aeo-outbound/access'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { NoAccess } from '@/components/aeo-outbound/no-access'
import { versionIdSchema } from '@/lib/aeo-opportunity-model/presentation'
import { getSavedVersion } from '@/lib/aeo-opportunity-model/store'
import { OpportunityModelPreview } from '@/components/aeo-opportunity-model/preview'

export const metadata: Metadata = { title: 'AEO Opportunity Model Tool' }
// A live load has a 180 s deadline (lib/aeo-opportunity-model/load.ts). Server actions run under the page's limit.
export const maxDuration = 300

export default async function AeoOpportunityModelPage({ searchParams }: {
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const session = await requireStaff()
  const access = await outboundAccess(session.user)
  if (!access.ok) return <NoAccess admins={access.admins} unavailable={access.reason === 'unavailable'} />

  const { from } = await searchParams
  if (from === undefined) return <OpportunityModelPreview admin={access.admin} />
  const id = versionIdSchema.safeParse(from)
  if (!id.success) notFound()
  const previous = await getSavedVersion(id.data).catch((error) => {
    console.error(`[aeo-opportunity-model] open for edit failed reason=${errorLabel(error)}`)
    return undefined
  })
  if (previous === undefined) return <p role="status">Could not open the saved version. Reload to try again.</p>
  if (!previous) notFound()
  const { presentation } = previous
  // A version keeps one source: a live version reopens on its own pitch, with evidence empty until a new load.
  const source = presentation.version === 2 ? { pitchId: presentation.source.pitch.id } : 'sample' as const
  return <OpportunityModelPreview key={previous.id} admin={access.admin} previous={{ id: previous.id, prospect: presentation.prospect, inputs: presentation.inputs, source }} />
}
