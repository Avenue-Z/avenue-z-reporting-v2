import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireStaff } from '@/lib/auth/page-access'
import { opportunityAccess } from '@/lib/aeo-opportunity-model/access'
import { ModelNoAccess } from '@/components/aeo-opportunity-model/no-access'
import { draftIdSchema } from '@/lib/aeo-opportunity-model/presentation'
import { getDraft, stepSchema, type Draft } from '@/lib/aeo-opportunity-model/drafts-store'
import { blankDollars } from '@/lib/aeo-opportunity-model/inputs'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID } from '@/lib/aeo-opportunity-model/sheet/config'
import { readCurrentModel } from '@/lib/aeo-opportunity-model/sheet/current'
import { latestRunModelId } from '@/lib/aeo-opportunity-model/store'
import { suggestEnabled } from '@/lib/aeo-opportunity-model/suggest'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { DraftCannotOpen, Flow, type ToolModel } from '@/components/aeo-opportunity-model/flow'
import { DRAFT_GONE } from '@/components/aeo-opportunity-model/messages'

export const metadata: Metadata = { title: 'AEO Opportunity Model Tool' }
// Suggest and load run as server actions under this page's limit (spec 4, 5.3).
export const maxDuration = 300

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

/**
 * Any step of a draft (spec 4). The step comes from `?step=`, so Back works; a missing or unknown step opens the
 * draft's stored step. A pitch draft with no evidence never opens past Evidence. An id that is not a draft id is not
 * found. A draft id with no draft (deleted, or cleared by a save) and a stored draft that fails to parse (getDraft logs
 * its id and throws `draft-parse`) each get one line and a link to the hub. Any other read failure throws to the error
 * page.
 */
export default async function AeoOpportunityDraftPage({ params, searchParams }: {
  params: Promise<{ draftId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const session = await requireStaff()
  const access = await opportunityAccess(session.user)
  if (!access.ok) return <ModelNoAccess />

  const id = draftIdSchema.safeParse((await params).draftId)
  if (!id.success) notFound()
  let draft: Draft | null
  try {
    draft = await getDraft(id.data)
  } catch (error) {
    if (error instanceof Error && error.message === 'draft-parse') return <DraftCannotOpen />
    throw error
  }
  if (!draft) return <DraftCannotOpen line={DRAFT_GONE} />

  const search = await searchParams
  const asked = stepSchema.safeParse(first(search.step))
  const wanted = asked.success ? asked.data : draft.step
  // A pitch draft with no evidence opens on Evidence when Assumptions or Results is asked for, by URL or as stored: the
  // header ticks steps by position, so it would tick Evidence, and Results would have no numbers (staging 2026-12-14). A
  // sample draft computes on the sample and has no evidence to get (step-results.tsx, step-assumptions.tsx), so it is left.
  const noEvidence = draft.source.kind === 'pitch' && draft.evidence === null
  // Audit finding 4: LTV and CPC are required. A draft saved before that with either blank opens at Assumptions, which
  // names the blank field, never at Results with the blank (brief p.5: a blank is never shown as 0).
  const blank = blankDollars(draft.inputs)
  const step = noEvidence && (wanted === 'assumptions' || wanted === 'results') ? 'evidence'
    : wanted === 'results' && (blank.ltv || blank.cpc) ? 'assumptions' : wanted
  // The model the steps compute with: the accepted sheet config, or the built-in one when it can't be read.
  const current = await readCurrentModel()
  const model: ToolModel = current.ok
    ? { config: current.config, id: current.id, notice: current.notice, fallback: false }
    : { config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, fallback: true }
  // A draft made from a saved version says when its run was saved on other rates (sheet-sync spec :237, ruling R25). A
  // failed read hides the line and logs a code: it is a notice, never a reason to refuse the page.
  const { runId } = draft
  const saved = runId === null ? null : await latestRunModelId(runId).catch((error) => {
    console.error(`[aeo-opportunity-model] run model read failed reason=${errorLabel(error)} run=${runId}`)
    return null
  })
  const modelChanged = saved !== null && saved !== model.id
  // Results' Check matches link (issue map finding 12): `?matches=1` on Evidence opens the matches table. Only that exact
  // value, and only on Evidence; anything else is ignored.
  const openMatches = step === 'evidence' && first(search.matches) === '1'
  return <Flow key={draft.id} draft={draft} step={step} model={model} admin={access.admin} modelChanged={modelChanged} fromResults={wanted === 'results' && step === 'assumptions'} suggestOn={suggestEnabled()} openMatches={openMatches} />
}
