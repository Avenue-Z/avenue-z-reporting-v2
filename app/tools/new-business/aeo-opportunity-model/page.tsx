import type { Metadata } from 'next'
import { requireStaff } from '@/lib/auth/page-access'
import { PREVIEW_EXAMPLE } from '@/lib/aeo-opportunity-model/preview-example'
import { OpportunityModelPreview } from '@/components/aeo-opportunity-model/preview'

export const metadata: Metadata = { title: 'AEO Opportunity Model Tool' }

export default async function AeoOpportunityModelPage() {
  await requireStaff()
  return <OpportunityModelPreview example={PREVIEW_EXAMPLE} />
}
