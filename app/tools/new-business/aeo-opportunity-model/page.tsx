import { randomUUID } from 'node:crypto'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { after } from 'next/server'
import { requireStaff } from '@/lib/auth/page-access'
import { outboundAccess } from '@/lib/aeo-outbound/access'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { NoAccess } from '@/components/aeo-outbound/no-access'
import { cleanSearch } from '@/components/aeo-outbound/search-text'
import { OPPORTUNITY_PATH, versionIdSchema } from '@/lib/aeo-opportunity-model/presentation'
import { HUB_TABS, getSavedVersion, listOpportunities, type HubTab } from '@/lib/aeo-opportunity-model/store'
import { createDraft, type DraftSource } from '@/lib/aeo-opportunity-model/drafts-store'
import { draftInputsOf } from '@/lib/aeo-opportunity-model/inputs'
import { readCurrentModel } from '@/lib/aeo-opportunity-model/sheet/current'
import { checkIfStale, checkModelSheet } from '@/lib/aeo-opportunity-model/sheet/run'
import { Hub } from '@/components/aeo-opportunity-model/hub'

export const metadata: Metadata = { title: 'AEO Opportunity Model Tool' }
// A live load has a 180 s deadline (lib/aeo-opportunity-model/load.ts). Server actions run under the page's limit.
export const maxDuration = 300

const OPEN_FAILED = 'Could not open the saved version. Reload to try again.'
// The list action's own copy (app/actions/aeo-opportunity-model.ts, LIST_MESSAGE).
const LIST_FAILED = 'Could not load the list. Try again.'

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

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const tabOf = (v: string | string[] | undefined): HubTab => {
  const t = first(v)
  return (HUB_TABS as readonly string[]).includes(t ?? '') ? t as HubTab : 'all'
}

/**
 * `?from=<versionId>` (spec 4): a draft made from that version (its run id, prospect, inputs and pitch), stored on
 * Evidence. A version whose opportunity already has a draft opens that one where it was, its step and inputs unchanged.
 * The redirect names no step, so each opens at its stored step.
 */
async function draftFromVersion(from: string | string[], staff: string) {
  const id = versionIdSchema.safeParse(from)
  if (!id.success) notFound()
  const version = await getSavedVersion(id.data).catch((error) => {
    console.error(`[aeo-opportunity-model] open for edit failed reason=${errorLabel(error)}`)
    return undefined
  })
  if (version === undefined) return <p role="status">{OPEN_FAILED}</p>
  if (!version) notFound()
  const { presentation } = version
  // A version keeps one source: a live version reopens on its own pitch, a sample one on the sample.
  const source: DraftSource = presentation.version === 2 ? { kind: 'pitch', pitchId: presentation.source.pitch.id } : { kind: 'sample' }
  const draft = await createDraft({
    id: randomUUID(), source, prospect: presentation.prospect, inputs: draftInputsOf(presentation.inputs), step: 'evidence', runId: version.runId, staff,
  })
    .catch((error) => {
      console.error(`[aeo-opportunity-model] draft from version failed reason=${errorLabel(error)} version=${version.id}`)
      return null
    })
  if (!draft) return <p role="status">{OPEN_FAILED}</p>
  redirect(`${OPPORTUNITY_PATH}/draft/${draft.id}`)
}

export default async function AeoOpportunityModelPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const session = await requireStaff()
  const access = await outboundAccess(session.user)
  if (!access.ok) return <NoAccess admins={access.admins} unavailable={access.reason === 'unavailable'} />

  const current = await readCurrentModel()
  checkAfterResponse(current.ok ? current.checkedAt : null)

  const params = await searchParams
  if (params.from !== undefined) return draftFromVersion(params.from, access.email)

  const tab = tabOf(params.tab)
  const q = cleanSearch(params.q) ?? undefined
  // Always the first page. Show older pages through listOpportunitiesAction. A failure is the list's own failure copy.
  const list = await listOpportunities({ tab, q })
    .catch((error) => {
      console.error(`[aeo-opportunity-model] hub list failed reason=${errorLabel(error)}`)
      return null
    })
  if (!list) return <p role="status">{LIST_FAILED}</p>
  return <Hub initial={list} tab={tab} q={q ?? ''} admin={access.admin} />
}
