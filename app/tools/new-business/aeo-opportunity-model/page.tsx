import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { after } from 'next/server'
import { requireStaff } from '@/lib/auth/page-access'
import { outboundAccess } from '@/lib/aeo-outbound/access'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { NoAccess } from '@/components/aeo-outbound/no-access'
import { versionIdSchema } from '@/lib/aeo-opportunity-model/presentation'
import { getSavedVersion } from '@/lib/aeo-opportunity-model/store'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID } from '@/lib/aeo-opportunity-model/sheet/config'
import { readCurrentModel } from '@/lib/aeo-opportunity-model/sheet/current'
import { checkIfStale, checkModelSheet } from '@/lib/aeo-opportunity-model/sheet/run'
import { OpportunityModelPreview, type ToolModel } from '@/components/aeo-opportunity-model/preview'

export const metadata: Metadata = { title: 'AEO Opportunity Model Tool' }
// A live load has a 180 s deadline (lib/aeo-opportunity-model/load.ts). Server actions run under the page's limit.
export const maxDuration = 300

/**
 * After the response, checks the sheet when the last check is over an hour old (or unknown, as after a failed read).
 * The check's own lease stops two at once. A failure logs one fixed line and never reaches the page.
 */
function checkAfterResponse(checkedAt: Date | null) {
  after(async () => {
    try {
      if (checkIfStale(checkedAt, new Date())) await checkModelSheet()
    } catch {
      console.error('[aeo-model-sheet] page check failed')
    }
  })
}

export default async function AeoOpportunityModelPage({ searchParams }: {
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const session = await requireStaff()
  const access = await outboundAccess(session.user)
  if (!access.ok) return <NoAccess admins={access.admins} unavailable={access.reason === 'unavailable'} />

  const current = await readCurrentModel()
  const model: ToolModel = current.ok
    ? { config: current.config, id: current.id, notice: current.notice, fallback: false }
    : { config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, fallback: true }
  checkAfterResponse(current.ok ? current.checkedAt : null)

  const { from } = await searchParams
  if (from === undefined) return <OpportunityModelPreview model={model} />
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
  // A version without recorded rates was built on the built-in ones.
  const modelId = presentation.modelRates?.id ?? BUILTIN_MODEL_ID
  return <OpportunityModelPreview key={previous.id} model={model} previous={{ id: previous.id, prospect: presentation.prospect, inputs: presentation.inputs, source, modelId }} />
}
