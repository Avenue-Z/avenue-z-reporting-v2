'use server'

import { randomUUID } from 'node:crypto'
import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { auth } from '@/auth'
import { opportunityAccess } from '@/lib/aeo-opportunity-model/access'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { originAllowed } from '@/lib/aeo-outbound/permissions'
import { evidenceSourceKey, liveReportSource } from '@/lib/aeo-opportunity-model/evidence'
import { EvidenceSigningError, signEvidence, verifyEvidence } from '@/lib/aeo-opportunity-model/evidence-token'
import { marketSchema } from '@/lib/aeo-opportunity-model/markets'
import { evidenceMessage, loadEvidence, NO_PROMPTS_MESSAGE, PROMPTS_DEADLINE_MS, readPitchPrompts, type LoadDeps } from '@/lib/aeo-opportunity-model/load'
import { defaultScope, keepCurrentMatches, matchesSchema, MAX_CHANNELS, projectIdSchema, scopeSchema, stampChecks, type SetupScope } from '@/lib/aeo-opportunity-model/setup'
import { readSetup, saveSetup } from '@/lib/aeo-opportunity-model/setup-store'
import { createDraft, deleteDraft, draftProspectSchema, draftSourceSchema, getDraft, inputsSchema, setDraftEvidence, stepSchema, updateDraft, type Draft } from '@/lib/aeo-opportunity-model/drafts-store'
import { KEY_BROKEN_MESSAGE, OUT_OF_CREDIT_MESSAGE, suggestMatches, type SuggestDeps } from '@/lib/aeo-opportunity-model/suggest'
import { chatJson } from '@/lib/openai/chat'
import { readMappedDemand } from '@/lib/aeo-opportunity-model/vendors/demand'
import { listPeecPitches, peecEvidenceClient, readPeecDataWindow, readPeecEnginesWithData, readPeecPitch, readPeecVisibility } from '@/lib/aeo-opportunity-model/vendors/peec'
import { buildReport, draftIdSchema, makePresentation, OPPORTUNITY_PATH, presentationFingerprint, presentationSourceKey, prospectSchema, saveVersionSchema, savedSource, versionIdSchema } from '@/lib/aeo-opportunity-model/presentation'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { readCurrentModel } from '@/lib/aeo-opportunity-model/sheet/current'
import { checkModelSheet } from '@/lib/aeo-opportunity-model/sheet/run'
import { pdfBlock } from '@/lib/aeo-opportunity-model/pdf'
import { getSavedVersion, HUB_TABS, hubCursorSchema, listOpportunities, recordPresented, recordReviewed, saveVersion } from '@/lib/aeo-opportunity-model/store'
import {
  DAY_OLD, DRAFT_CORRUPT, DRAFT_DELETED, DRAFT_INPUTS_INVALID, EVIDENCE_MAX_AGE_MS, gateMissing, GET_EVIDENCE_FIRST, LIST_FAILED, PICK_ENGINES,
  PDF_NOT_CHECKED, PROSPECT_INVALID, RESULTS_CAVEAT, REVIEW_FAILED, SAVE_FAILED, SETTINGS_PATH, TERMS_CHANGED,
} from '@/components/aeo-opportunity-model/messages'
import { panelEntries } from '@/components/aeo-opportunity-model/sources-panel'
import { resultGateInput, runGate } from '@/lib/aeo-opportunity-model/gate'

const MALFORMED_MESSAGE = "That Peec scope isn't valid for this pitch. Check the dates, engines and terms."
const SIGNING_MESSAGE = "Evidence signing isn't set up on this server. Tell engineering."
const SETUP_READ_MESSAGE = 'Could not read the saved matches. Try again.'
const SETUP_WRITE_MESSAGE = 'Could not save the matches. Try again.'
const SETUP_CONFLICT_MESSAGE = 'Someone else changed these matches. Reload them before saving.'
const GENERIC_LOAD_MESSAGE = 'Could not load the evidence. Try again.'
const MODEL_READ_MESSAGE = "Couldn't read the model settings. Try again."
const MODEL_CHANGED_MESSAGE = 'The model was updated from the sheet while this page was open. Reload to see the new numbers.'
const INPUTS_MESSAGE = 'Check the prospect details and assumptions before saving.'
// Spec 5.3 and 6.3.
const TERMS_CHANGED_MESSAGE = TERMS_CHANGED
const NO_TERMS_MESSAGE = 'No search terms yet. Add some under Check matches, then Get evidence.'
const PICK_ENGINES_MESSAGE = PICK_ENGINES
const DRAFT_WRITE_MESSAGE = 'Could not save the draft. Try again.'
const DRAFT_DELETE_MESSAGE = 'Could not delete the draft. Try again.'
/** Spec 9's answer to a stale draft write. The page shows "Someone else changed this draft. Reload it." */
const conflict = { ok: false, error: 'conflict' } as const
/** Round A (C1): the answer when the draft no longer exists. The page shows the copy as it is. */
const deleted = { ok: false, error: DRAFT_DELETED } as const

const revisionSchema = z.number().int().min(1).max(2_147_483_647)
const malformed = { ok: false, error: MALFORMED_MESSAGE } as const
/** The Profound month picker has no limit, so the month in progress (or a later or blank one) reaches the server. */
const PROFOUND_MONTH_MESSAGE = 'Pick a Profound month that has already ended.'

/**
 * The refusal for a scope that failed scopeSchema. When the Profound month is its only problem, the answer names Profound:
 * the Peec message would send staff to the dates and engines (staging, 2026-12-14). It checks by swapping in last month,
 * which always passes, rather than by reading zod's issue paths: zod 4 can skip the object's date checks once a field
 * has failed, so the paths alone would hide a Peec problem behind the month.
 */
function scopeRefusal(raw: unknown) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return malformed
  const lastMonth = defaultScope([]).profoundMonth
  if (scopeSchema().safeParse({ ...raw, profoundMonth: lastMonth }).success) return { ok: false, error: PROFOUND_MONTH_MESSAGE } as const
  // More than MAX_CHANNELS engines asks for engines, as the page does for none (staging, 2026-12-14). Same swap test: the
  // first MAX_CHANNELS and last month must pass, so a date problem or a duplicate engine still gets the Peec message. It
  // comes before the Profound month, which staff can only fix once the engines are.
  const ids = (raw as { channelIds?: unknown }).channelIds
  if (Array.isArray(ids) && ids.length > MAX_CHANNELS && new Set(ids).size === ids.length
    && scopeSchema().safeParse({ ...raw, channelIds: ids.slice(0, MAX_CHANNELS), profoundMonth: lastMonth }).success) {
    return { ok: false, error: PICK_ENGINES_MESSAGE } as const
  }
  return malformed
}
/** One log line per failure. `reason` is a fixed code, never prompt text, a secret or a raw error message. */
const refused = (action: string, reason: string) => console.error(`[aeo-opportunity-model] ${action} failed reason=${reason}`)
const failed = (action: string, error: unknown) => refused(action, errorLabel(error))

const peecDeps = {
  peec: (deadline: number) => peecEvidenceClient({ deadline }),
  readPeecPitch,
  readPeecVisibility,
  now: Date.now,
}
const loadDeps: LoadDeps = {
  readSetup,
  ...peecDeps,
  readMappedDemand,
  log: (line) => (line.includes('result=ok') ? console.info(line) : console.error(line)),
}
// Suggest only logs failures (suggest.ts:141), each a fixed code with the project id and a count.
const suggestDeps: SuggestDeps = { ...peecDeps, readSetup, saveSetup, chat: chatJson, log: (line) => console.error(line) }

/** The hub lists drafts and saved opportunities, and the saved list lists versions: a write that changes either refreshes both (spec 9). */
function revalidateHub() {
  revalidatePath(OPPORTUNITY_PATH)
  revalidatePath(`${OPPORTUNITY_PATH}/saved`)
}

const isDraftParse = (error: unknown) => error instanceof Error && error.message === 'draft-parse'

/**
 * Round A (C1). A compare and swap that wrote nothing (updateDraft, setDraftEvidence in drafts-store.ts) can't tell a
 * stale revision from a draft that is gone, so one read tells them apart: no row is deleted, a row is a stale revision.
 * A read that fails answers conflict (nothing was written either way, and a reload shows what is there) and logs a code.
 */
async function missedWrite(action: string, id: string): Promise<typeof conflict | typeof deleted> {
  try {
    return (await getDraft(id)) === null ? deleted : conflict
  } catch (error) {
    refused(action, `draft-recheck code=${isDraftParse(error) ? 'draft-parse' : errorLabel(error)}`)
    return conflict
  }
}

/**
 * A missing draft answers deleted (Round A, C1: getDraft is null only when no row exists, drafts-store.ts). A stored
 * draft that fails to parse answers the corrupt copy. Anything else throws.
 */
async function readDraft(action: string, id: string): Promise<{ ok: true; draft: Draft } | { ok: false; error: string }> {
  try {
    const draft = await getDraft(id)
    return draft ? { ok: true, draft } : deleted
  } catch (error) {
    if (!isDraftParse(error)) throw error
    refused(action, 'draft-parse')
    return { ok: false, error: DRAFT_CORRUPT }
  }
}

/**
 * The draft id a save may clear (ruling R15): only a draft that exists and belongs to the opportunity being saved, a
 * new opportunity's draft has no run. Any other draft is left alone and the version still saves, so it is never lost.
 */
async function ownDraft(draftId: string | undefined, runId: string | null): Promise<string | null> {
  if (draftId === undefined) return null
  let reason = 'draft-mismatch'
  try {
    const draft = await getDraft(draftId)
    if (draft && draft.runId === runId) return draftId
  } catch (error) {
    reason = isDraftParse(error) ? 'draft-parse' : errorLabel(error)
  }
  console.error(`[aeo-opportunity-model] save kept its draft reason=${reason} draft=${draftId} run=${runId ?? 'none'}`)
  return null
}

async function authorizeWrite() {
  const h = await headers()
  if (!originAllowed(h.get('origin'), h.get('host'))) return { ok: false, error: 'Access denied.' } as const
  // Any Avenue Z staff member (no list); admin from AEO_OUTBOUND_USERS and the Settings admins (lib/aeo-opportunity-model/access.ts).
  const access = await opportunityAccess((await auth())?.user)
  if (!access.ok) return { ok: false, error: 'Access denied.' } as const
  return { ok: true, email: access.email, admin: access.admin } as const
}

export async function saveOpportunityVersionAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = saveVersionSchema.safeParse(request)
  if (!parsed.success) return { ok: false, error: INPUTS_MESSAGE } as const
  const { requestId, previousVersionId, prospect, inputs, reviewed, modelId, evidence, token, draftId, draftRevision } = parsed.data
  try {
    // One read of the model for the whole save: the rates it builds with are the rates it records. Only the rates'
    // id is compared, so a lift or guidance edit in the sheet never refuses a save (spec sections 9 and 11).
    const current = await readCurrentModel()
    if (!current.ok) {
      refused('save', 'model-read')
      return { ok: false, error: MODEL_READ_MESSAGE } as const
    }
    if (current.id !== modelId) {
      refused('save', 'model-changed')
      return { ok: false, error: MODEL_CHANGED_MESSAGE } as const
    }
    const { rates } = current.config
    const previous = previousVersionId ? await getSavedVersion(previousVersionId) : null
    if (previousVersionId && !previous) return { ok: false, error: 'The earlier version is unavailable.' } as const
    // A pitch draft that sends no evidence would otherwise save as the sample and clear the draft (spec 5.5, Task 16).
    // A draft that can't be read here fails closed: the save is refused with a code in the log, and the draft is kept.
    // Round A (C1): a draft that is gone answers deleted, since its kind can't be read. C3: a pitch draft is told to get evidence.
    if (draftId !== undefined && !evidence) {
      let draft: Draft | null
      try {
        draft = await getDraft(draftId)
      } catch (error) {
        refused('save', `draft-read code=${isDraftParse(error) ? 'draft-parse' : errorLabel(error)}`)
        return { ok: false, error: DRAFT_WRITE_MESSAGE } as const
      }
      // A save clears its draft, so a retry after a lost answer finds none. When this request id is already a version, it
      // goes on to saveVersion, which answers it only as the same save by the same person (store.ts).
      if (!draft && !(await getSavedVersion(requestId))) {
        refused('save', 'draft-deleted')
        return deleted
      }
      if (draft?.source.kind === 'pitch') {
        refused('save', 'draft-no-evidence')
        return { ok: false, error: GET_EVIDENCE_FIRST } as const
      }
    }
    if (evidence && token) {
      let genuine: boolean
      try {
        genuine = await verifyEvidence(evidence, token)
      } catch (error) {
        if (error instanceof EvidenceSigningError) {
          refused('save', 'signing')
          return { ok: false, error: SIGNING_MESSAGE } as const
        }
        throw error
      }
      if (!genuine) return { ok: false, error: 'The reviewed result has changed. Reload and review it again before saving.' } as const
      const loadedAt = Date.parse(evidence.loadedAt)
      if (!Number.isFinite(loadedAt) || Date.now() - loadedAt > EVIDENCE_MAX_AGE_MS) return { ok: false, error: DAY_OLD } as const
      // Spec 5.3: matches changed since this evidence was loaded (or the setup is gone) make it out of date.
      if ((await readSetup(evidence.pitch.id))?.revision !== evidence.setupRevision) {
        refused('save', 'setup-changed')
        return { ok: false, error: TERMS_CHANGED_MESSAGE } as const
      }
    }
    if (previous && presentationSourceKey(previous.presentation) !== evidenceSourceKey(evidence ?? null)) {
      return { ok: false, error: 'This version was built on a different pitch. Start a new opportunity instead.' } as const
    }
    const source = evidence ? liveReportSource(evidence) : SAMPLE_SOURCE
    const presentation = makePresentation(
      previous?.presentation.prospect ?? prospect, inputs, buildReport(source, inputs, rates),
      evidence ? savedSource(evidence, rates) : undefined, { id: current.id, rates },
    )
    const fingerprint = await presentationFingerprint(presentation)
    if (reviewed !== fingerprint) return { ok: false, error: 'The reviewed result has changed. Reload and review it again before saving.' } as const
    // The runtime gate (spec 10) on a server recomputation of this save: the same evidence, inputs and rates the stored
    // presentation was built from, recomputed through projectScenario and reportTopics, with the panel and caveat Results
    // shows. Errors refuse with the rule codes and nothing is inserted. Only codes reach the log. Warnings never block.
    const gate = runGate(resultGateInput({
      prospect: presentation.prospect, evidence: evidence ?? 'sample', inputs, rates,
      panel: panelEntries(source, inputs, rates), caveat: RESULTS_CAVEAT,
    }))
    const codes = [...new Set(gate.filter((v) => v.severity === 'error').map((v) => v.code))]
    if (codes.length) {
      refused('save', `gate codes=${codes.join(',')}`)
      return { ok: false, error: gateMissing(codes.join(', ')) } as const
    }
    const runId = previous?.runId ?? null
    const own = await ownDraft(draftId, runId)
    // The schema makes draftRevision present whenever draftId is, so `own` always has its revision here.
    const draft = own === null || draftRevision === undefined ? null : { id: own, revision: draftRevision }
    const id = await saveVersion({ id: requestId, runId, presentation, fingerprint, staff: access.email, draft })
    if (!id) return { ok: false, error: 'This save could not be confirmed. Open All opportunities or reload before trying again.' } as const
    revalidateHub()
    return { ok: true, id } as const
  } catch (error) {
    console.error(`[aeo-opportunity-model] save failed reason=${errorLabel(error)}`)
    return { ok: false, error: SAVE_FAILED } as const
  }
}

export async function markOpportunityPresentedAction(id: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = versionIdSchema.safeParse(id)
  if (!parsed.success) return { ok: false, error: 'The saved version is unavailable.' } as const
  try {
    if (!await recordPresented(parsed.data, access.email)) return { ok: false, error: 'The saved version is unavailable.' } as const
    revalidateHub()
    revalidatePath(`${OPPORTUNITY_PATH}/saved/${parsed.data}`)
    return { ok: true } as const
  } catch (error) {
    console.error(`[aeo-opportunity-model] mark presented failed reason=${errorLabel(error)}`)
    return { ok: false, error: 'Could not record the presentation. Try again.' } as const
  }
}

/** The review a PDF needs (pdfBlock). It records the signed in person, never anyone the request names. */
export async function reviewOpportunityVersionAction(id: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = versionIdSchema.safeParse(id)
  if (!parsed.success) return { ok: false, error: 'The saved version is unavailable.' } as const
  try {
    const saved = await getSavedVersion(parsed.data)
    if (!saved) return { ok: false, error: 'The saved version is unavailable.' } as const
    if (saved.presentation.version === 1) return { ok: false, error: "This version can't be reviewed." } as const
    if (pdfBlock(saved) === 'not-checked') return { ok: false, error: PDF_NOT_CHECKED } as const
    const review = await recordReviewed(parsed.data, access.email)
    if (!review) return { ok: false, error: 'The saved version is unavailable.' } as const
    revalidatePath(`${OPPORTUNITY_PATH}/saved/${parsed.data}`)
    return { ok: true, reviewedBy: review.reviewedBy, reviewedAt: review.reviewedAt.toISOString() } as const
  } catch (error) {
    console.error(`[aeo-opportunity-model] mark reviewed failed version=${parsed.data} reason=${errorLabel(error)}`)
    return { ok: false, error: REVIEW_FAILED } as const
  }
}

export async function listPitchesAction() {
  const access = await authorizeWrite()
  if (!access.ok) return access
  try {
    const { pitches: found, leftOut } = await listPeecPitches(peecEvidenceClient())
    // An ended pitch in a country the tool doesn't cover isn't listed. Country codes and counts only, never a name.
    const missed = Object.entries(leftOut)
    if (missed.length > 0) console.info(`[aeo-opportunity-model] list pitches left out countries=${missed.map(([code, count]) => `${code}:${count}`).join(',')}`)
    const pitches = found
      .map(({ id, name, market }) => ({ id, name, market }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    return { ok: true, pitches } as const
  } catch (error) {
    failed('list pitches', error)
    return { ok: false, error: evidenceMessage(error) } as const
  }
}

type PeecPitchRead = Awaited<ReturnType<typeof readPeecPitch>>

/**
 * A pitch's scope before anyone saves one: the days Peec has data for it (readPeecDataWindow), so a pitch run months ago
 * is found (click-through 2026-12-10). When that read fails the scope falls back to the last 30 days, with one log line.
 * With a window it also reads which engines have answers there and starts on those (spec 3.2). That read failing keeps
 * today's engine rule, with one log line carrying the pitch id, and `enginesWithData` is null. It is null too without a window.
 */
async function pitchDefaultScope(client: ReturnType<typeof peecEvidenceClient>, pitch: PeecPitchRead): Promise<{ scope: SetupScope; enginesWithData: string[] | null }> {
  let window: Awaited<ReturnType<typeof readPeecDataWindow>> = null
  try {
    window = await readPeecDataWindow(client, pitch)
  } catch (error) {
    failed('data window', error)
  }
  let enginesWithData: string[] | null = null
  if (window) {
    try {
      enginesWithData = await readPeecEnginesWithData(client, pitch, window)
    } catch (error) {
      refused('engines with data', `${errorLabel(error)} project=${pitch.id}`)
    }
  }
  return { scope: defaultScope(pitch.channels.map((channel) => channel.id), new Date(), window, enginesWithData), enginesWithData }
}

/**
 * `defaultScope` is the scope the page starts from when the pitch has no saved one, and null when it has.
 * `pitch.enginesWithData` is the list read for that default, or null when none was read (saved scope, no window, failed read).
 */
export async function openPitchAction(projectId: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const id = projectIdSchema.safeParse(projectId)
  if (!id.success) return malformed
  let client
  let found
  try {
    client = peecEvidenceClient()
    found = await readPeecPitch(client, id.data)
  } catch (error) {
    failed('open pitch', error)
    return { ok: false, error: evidenceMessage(error) } as const
  }
  const basePitch = {
    id: found.id,
    name: found.name,
    market: found.market,
    brand: { name: found.ownBrand.name, domains: found.ownBrand.domains },
    channels: found.channels.map(({ id: channelId, description }) => ({ id: channelId, description })),
  }
  let setup
  try {
    setup = await readSetup(id.data)
  } catch (error) {
    failed('open pitch setup', error)
    return { ok: false, error: SETUP_READ_MESSAGE } as const
  }
  // A saved scope is used as it is, so its pitch's data window and engines are never read.
  const initial = setup ? null : await pitchDefaultScope(client, found)
  const pitch = { ...basePitch, enginesWithData: initial?.enginesWithData ?? null }
  return { ok: true, pitch, setup, defaultScope: initial?.scope ?? null } as const
}

// `market` is the draft's country. A pitch now in another one is refused here too, so nobody checks matches that Get evidence
// would then refuse. A tab from before it was sent sends none and reads the pitch as it is, as it did.
const promptsRequestSchema = z.object({ projectId: projectIdSchema, market: marketSchema.optional(), scope: z.unknown() })

export async function readPromptsAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = promptsRequestSchema.safeParse(request)
  if (!parsed.success) return malformed
  const scope = scopeSchema().safeParse(parsed.data.scope)
  if (!scope.success) return scopeRefusal(parsed.data.scope)
  try {
    const result = await readPitchPrompts({ projectId: parsed.data.projectId, scope: scope.data, market: parsed.data.market }, peecDeps)
    if (!result.ok) {
      refused('read prompts', result.reason)
      return { ok: false, error: result.error } as const
    }
    return { ok: true, rows: result.rows } as const
  } catch (error) {
    failed('read prompts', error)
    return { ok: false, error: GENERIC_LOAD_MESSAGE } as const
  }
}

const saveMatchesRequestSchema = z.object({
  projectId: projectIdSchema,
  market: marketSchema.optional(),
  expectedRevision: revisionSchema.nullable(),
  scope: z.unknown(),
  matches: z.unknown(),
  confirmedPromptIds: z.array(z.string().trim().min(1)).max(500).default([]),
})

export async function saveMatchesAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = saveMatchesRequestSchema.safeParse(request)
  if (!parsed.success) return malformed
  const scope = scopeSchema().safeParse(parsed.data.scope)
  if (!scope.success) return scopeRefusal(parsed.data.scope)
  const matches = matchesSchema.safeParse(parsed.data.matches)
  if (!matches.success) return malformed
  const { projectId, market, expectedRevision, confirmedPromptIds } = parsed.data
  try {
    const prompts = await readPitchPrompts({ projectId, scope: scope.data, market }, peecDeps)
    if (!prompts.ok) {
      refused('save matches', prompts.reason)
      return { ok: false, error: prompts.error } as const
    }
    const { kept, dropped } = keepCurrentMatches(matches.data, new Set(prompts.rows.map((row) => row.promptId)))
    // Status is set here, never taken from the browser: the stored rows decide what an untouched row keeps.
    const stamped = stampChecks((await readSetup(projectId))?.matches ?? [], kept, confirmedPromptIds, access.email)
    const saved = await saveSetup({ projectId, expectedRevision, scope: scope.data, matches: stamped, staff: access.email })
    if (!saved) return { ok: false, error: SETUP_CONFLICT_MESSAGE } as const
    // The stored matches go back to the screen: its rows can differ from this fresh Peec read (Paul, #701).
    return { ok: true, revision: saved.revision, dropped, matches: stamped } as const
  } catch (error) {
    failed('save matches', error)
    return { ok: false, error: SETUP_WRITE_MESSAGE } as const
  }
}

// `revision` is the pitch setup's. `draftRevision` is the newest draft revision the tab knows, the one the evidence is
// written at (Paul review fix 3). Two revisions, never mixed.
const loadRequestSchema = z.object({ projectId: projectIdSchema, revision: revisionSchema, draftId: draftIdSchema, draftRevision: revisionSchema })

/** A draft runs suggest and load only for its own pitch. A sample draft makes no Peec, OpenAI or load call (spec 11). */
const ownPitch = (draft: Draft, projectId: string) => draft.source.kind === 'pitch' && draft.source.pitchId === projectId

export async function loadOpportunityEvidenceAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = loadRequestSchema.safeParse(request)
  if (!parsed.success) return malformed
  if (!process.env.AUTH_SECRET) {
    refused('load evidence', 'signing')
    return { ok: false, error: SIGNING_MESSAGE } as const
  }
  const { projectId, revision, draftId, draftRevision } = parsed.data
  try {
    const read = await readDraft('load evidence', draftId)
    if (!read.ok) return read
    if (!ownPitch(read.draft, projectId)) return malformed
    // #728: a tab already behind the draft is refused here, before any Peec, Profound or Ahrefs read. Revisions only go
    // up (drafts-store.ts, every write sets revision + 1), so this refuses nothing the write below would accept. The
    // write still compares too, for a draft that moves during the load.
    if (read.draft.revision !== draftRevision) {
      refused('load evidence', `draft-behind draft=${draftId}`)
      return conflict
    }
    const loaded = await loadEvidence({ projectId, revision, market: read.draft.prospect.market }, loadDeps)
    if (!loaded.ok) return loaded
    // The competitor report failed alone: the load stands with competitors unavailable (H16). A code and the project only.
    if (loaded.competitorFailure !== null) refused('load competitors', `${loaded.competitorFailure} project=${projectId}`)
    const token = await signEvidence(loaded.evidence)
    // Evidence and token go to the draft in this call (spec 9), at the draft revision the tab sent: a draft another tab
    // or write moved on answers conflict and keeps what it had (Paul review fix 3).
    const written = await setDraftEvidence({ id: draftId, revision: draftRevision, evidence: loaded.evidence, token, staff: access.email })
    if (written === 'conflict') {
      // Vendor units were spent on this load, so the refusal is logged, with the draft id only. One read tells a draft
      // deleted during the load from one changed meanwhile (Round A, C1).
      const missed = await missedWrite('load evidence', draftId)
      refused('load evidence', `${missed === deleted ? 'draft-deleted' : 'draft-conflict'} draft=${draftId}`)
      return missed
    }
    revalidateHub()
    return { ok: true, evidence: loaded.evidence, token, promptText: loaded.promptText, droppedMatches: loaded.droppedMatches, revision: written.revision } as const
  } catch (error) {
    if (error instanceof EvidenceSigningError) {
      refused('load evidence', 'signing')
      return { ok: false, error: SIGNING_MESSAGE } as const
    }
    failed('load evidence', error)
    return { ok: false, error: GENERIC_LOAD_MESSAGE } as const
  }
}

const suggestRequestSchema = z.object({ draftId: draftIdSchema, pitchId: projectIdSchema })

/**
 * Fills a search term for every observed prompt without one (spec 6), on the pitch's saved scope or, with none,
 * `defaultScope` (spec 5.3). Answers counts only. `revision` is the pitch setup's, and feeds the load.
 */
export async function suggestMatchesAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = suggestRequestSchema.safeParse(request)
  if (!parsed.success) return malformed
  const { draftId, pitchId } = parsed.data
  try {
    const read = await readDraft('suggest', draftId)
    if (!read.ok) return read
    if (!ownPitch(read.draft, pitchId)) return malformed
    // One Peec deadline for the whole call: the pitch read below and the prompt read inside suggest share it, so Peec
    // stays inside the 60 s of spec 5.3's budget.
    const deadline = Date.now() + PROMPTS_DEADLINE_MS
    const peec = (want: number) => peecEvidenceClient({ deadline: Math.min(want, deadline) })
    let scope = (await readSetup(pitchId))?.scope
    if (!scope) {
      const client = peec(deadline)
      scope = (await pitchDefaultScope(client, await readPeecPitch(client, pitchId))).scope
    }
    // defaultScope picks no engine for a pitch with more than 20 (setup.ts:62-67).
    if (scope.channelIds.length === 0) return { ok: false, error: PICK_ENGINES_MESSAGE } as const
    const result = await suggestMatches({ projectId: pitchId, scope, staff: access.email, market: read.draft.prospect.market }, { ...suggestDeps, peec })
    if (!result.ok) {
      refused('suggest', result.reason)
      return { ok: false, error: result.error } as const
    }
    const { revision, suggested, checked, needsTerm, observedMatched, failed: suggestFailed } = result
    // No observed prompt: the load would refuse with this same copy (load.ts:85), so it is answered here.
    if (observedMatched + needsTerm === 0) {
      refused('suggest', 'no_prompts')
      return { ok: false, error: NO_PROMPTS_MESSAGE } as const
    }
    // Spec 6.3 (ruling R16): when every observed prompt ends Needs a term no load is made, so this answers as a refusal.
    // When that is because the ChatGPT key is out of credit or broken, say so: only Thomas can fix it (2026-12-14).
    if (observedMatched === 0) {
      refused('suggest', 'no_terms')
      const ownerFix = suggestFailed === OUT_OF_CREDIT_MESSAGE || suggestFailed === KEY_BROKEN_MESSAGE
      return { ok: false, error: ownerFix ? suggestFailed : NO_TERMS_MESSAGE } as const
    }
    return { ok: true, revision, suggested, checked, needsTerm, failed: suggestFailed } as const
  } catch (error) {
    // readSetup and saveSetup errors escape suggestMatches. evidenceMessage gives a Peec error its own copy and anything
    // else the plain load copy.
    failed('suggest', error)
    return { ok: false, error: evidenceMessage(error) } as const
  }
}

const createDraftSchema = z.object({ source: draftSourceSchema, prospect: draftProspectSchema, runId: versionIdSchema.optional() })

/** A new draft at step 1. With a `runId` that already has a draft, that draft's id and revision (spec 9). */
export async function createDraftAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = createDraftSchema.safeParse(request)
  if (!parsed.success) return { ok: false, error: INPUTS_MESSAGE } as const
  const { source, prospect, runId } = parsed.data
  try {
    const draft = await createDraft({ id: randomUUID(), source, prospect, runId: runId ?? null, staff: access.email })
    revalidateHub()
    return { ok: true, draftId: draft.id, revision: draft.revision } as const
  } catch (error) {
    failed('create draft', error)
    return { ok: false, error: DRAFT_WRITE_MESSAGE } as const
  }
}

const updateDraftSchema = z.object({
  draftId: draftIdSchema, revision: revisionSchema,
  step: stepSchema.optional(), prospect: draftProspectSchema.optional(), inputs: inputsSchema.optional(),
})

/** Compare and swap on the revision the page last saw. Writes only the fields sent. */
export async function updateDraftAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = updateDraftSchema.safeParse(request)
  // Round A (C2): the autosave's own words. Create and save keep INPUTS_MESSAGE.
  if (!parsed.success) return { ok: false, error: DRAFT_INPUTS_INVALID } as const
  const { draftId, revision, step, inputs } = parsed.data
  let { prospect } = parsed.data
  try {
    // A half-typed prospect is fine on step 1. Past it (leaving step 1, or a prospect write on a later step) the whole
    // prospect must pass prospectSchema, the Continue rule (spec 5.2), and is stored as it parses: trimmed.
    if ((step !== undefined && step !== 'prospect') || (step === undefined && prospect !== undefined)) {
      const read = await readDraft('update draft', draftId)
      if (!read.ok) return read
      if ((step ?? read.draft.step) !== 'prospect') {
        const whole = prospectSchema.safeParse(prospect ?? read.draft.prospect)
        if (!whole.success) return { ok: false, error: PROSPECT_INVALID } as const
        prospect = whole.data
      }
      // Spec 5.3 (ruling R22): moving past Evidence needs the draft's stored evidence to be on the pitch's current
      // matches. readSetup reads the database only, so this makes no Peec call. A sample draft, or one with no evidence
      // yet, has nothing to compare and moves on.
      const { source, evidence } = read.draft
      if ((step === 'assumptions' || step === 'results') && source.kind === 'pitch' && evidence) {
        if ((await readSetup(source.pitchId))?.revision !== evidence.setupRevision) {
          refused('update draft', 'setup-changed')
          return { ok: false, error: TERMS_CHANGED_MESSAGE } as const
        }
      }
    }
    const updated = await updateDraft({ id: draftId, revision, step, prospect, inputs, staff: access.email })
    if (updated === 'conflict') return await missedWrite('update draft', draftId)
    revalidateHub()
    return { ok: true, revision: updated.revision } as const
  } catch (error) {
    failed('update draft', error)
    return { ok: false, error: DRAFT_WRITE_MESSAGE } as const
  }
}

/** Any staff member with access may delete a draft, as any may save (spec 9). Deleting one already gone is fine. */
export async function deleteDraftAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = z.object({ draftId: draftIdSchema }).safeParse(request)
  if (!parsed.success) return { ok: false, error: DRAFT_DELETE_MESSAGE } as const
  try {
    await deleteDraft(parsed.data.draftId)
    revalidateHub()
    return { ok: true } as const
  } catch (error) {
    failed('delete draft', error)
    return { ok: false, error: DRAFT_DELETE_MESSAGE } as const
  }
}

// The store's own cursor rule, checked here so a bad cursor is an answer, never a throw.
const listRequestSchema = z.object({
  tab: z.enum(HUB_TABS),
  q: z.string().max(1000).optional(),
  before: hubCursorSchema.optional(),
})

/** The hub list: drafts and saved opportunities together, 50 a page (spec 9). */
export async function listOpportunitiesAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = listRequestSchema.safeParse(request)
  if (!parsed.success) return { ok: false, error: LIST_FAILED } as const
  try {
    return { ok: true, ...await listOpportunities(parsed.data) } as const
  } catch (error) {
    failed('list opportunities', error)
    return { ok: false, error: LIST_FAILED } as const
  }
}

/** Admin only. Runs one sheet check now. The outcome is a fixed code: no detail or error text reaches the page. */
export async function checkModelSheetNowAction() {
  const access = await authorizeWrite()
  if (!access.ok) return access
  if (!access.admin) return { ok: false, error: 'Access denied.' } as const
  try {
    const report = await checkModelSheet(new Date())
    revalidatePath(SETTINGS_PATH)
    if (report.outcome === 'skipped-lease') return { ok: false, error: 'A check is already running.' } as const
    return { ok: true, outcome: report.outcome } as const
  } catch {
    // Fixed line only: a store error carries SQL and params.
    console.error('[aeo-model-sheet] manual check failed')
    return { ok: false, error: "Couldn't check the sheet. Try again." } as const
  }
}
