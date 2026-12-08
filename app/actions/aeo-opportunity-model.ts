'use server'

import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { auth } from '@/auth'
import { outboundAccess } from '@/lib/aeo-outbound/access'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { originAllowed } from '@/lib/aeo-outbound/permissions'
import { buildReport, makePresentation, OPPORTUNITY_PATH, presentationFingerprint, saveVersionSchema, versionIdSchema } from '@/lib/aeo-opportunity-model/presentation'
import { PREVIEW_EXAMPLE } from '@/lib/aeo-opportunity-model/preview-example'
import { getSavedVersion, recordPresented, saveVersion } from '@/lib/aeo-opportunity-model/store'

async function authorizeWrite() {
  const h = await headers()
  if (!originAllowed(h.get('origin'), h.get('host'))) return { ok: false, error: 'Access denied.' } as const
  const access = await outboundAccess((await auth())?.user)
  if (!access.ok) return { ok: false, error: access.reason === 'unavailable' ? 'Could not verify access. Try again.' : 'Access denied.' } as const
  return { ok: true, email: access.email } as const
}

export async function saveOpportunityVersionAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = saveVersionSchema.safeParse(request)
  if (!parsed.success) return { ok: false, error: 'Check the prospect details and assumptions before saving.' } as const
  const { requestId, previousVersionId, prospect, inputs, reviewed } = parsed.data
  try {
    const previous = previousVersionId ? await getSavedVersion(previousVersionId) : null
    if (previousVersionId && !previous) return { ok: false, error: 'The earlier version is unavailable.' } as const
    const presentation = makePresentation(previous?.presentation.prospect ?? prospect, inputs, buildReport(PREVIEW_EXAMPLE, inputs))
    const fingerprint = await presentationFingerprint(presentation)
    if (reviewed !== fingerprint) return { ok: false, error: 'The reviewed result has changed. Reload and review it again before saving.' } as const
    const id = await saveVersion({ id: requestId, runId: previous?.runId ?? null, presentation, fingerprint, staff: access.email })
    if (!id) return { ok: false, error: 'This save could not be confirmed. Open Saved versions or reload before trying again.' } as const
    revalidatePath(`${OPPORTUNITY_PATH}/saved`)
    return { ok: true, id } as const
  } catch (error) {
    console.error(`[aeo-opportunity-model] save failed reason=${errorLabel(error)}`)
    return { ok: false, error: 'Could not save the version. Try again.' } as const
  }
}

export async function markOpportunityPresentedAction(id: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = versionIdSchema.safeParse(id)
  if (!parsed.success) return { ok: false, error: 'The saved version is unavailable.' } as const
  try {
    if (!await recordPresented(parsed.data, access.email)) return { ok: false, error: 'The saved version is unavailable.' } as const
    revalidatePath(`${OPPORTUNITY_PATH}/saved`)
    revalidatePath(`${OPPORTUNITY_PATH}/saved/${parsed.data}`)
    return { ok: true } as const
  } catch (error) {
    console.error(`[aeo-opportunity-model] mark presented failed reason=${errorLabel(error)}`)
    return { ok: false, error: 'Could not record the presentation. Try again.' } as const
  }
}
