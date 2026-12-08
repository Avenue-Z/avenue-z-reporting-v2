'use server'

import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { auth } from '@/auth'
import { outboundAccess } from '@/lib/aeo-outbound/access'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { originAllowed } from '@/lib/aeo-outbound/permissions'
import { evidenceSourceKey, liveReportSource } from '@/lib/aeo-opportunity-model/evidence'
import { EvidenceSigningError, signEvidence, verifyEvidence } from '@/lib/aeo-opportunity-model/evidence-token'
import { evidenceMessage, loadEvidence, readPitchPrompts, type LoadDeps } from '@/lib/aeo-opportunity-model/load'
import { keepCurrentMatches, matchesSchema, scopeSchema, stampChecks } from '@/lib/aeo-opportunity-model/setup'
import { readSetup, saveSetup } from '@/lib/aeo-opportunity-model/setup-store'
import { readMappedDemand } from '@/lib/aeo-opportunity-model/vendors/demand'
import { listPeecPitches, peecEvidenceClient, readPeecPitch, readPeecVisibility } from '@/lib/aeo-opportunity-model/vendors/peec'
import { buildReport, makePresentation, OPPORTUNITY_PATH, presentationFingerprint, presentationSourceKey, saveVersionSchema, savedSource, versionIdSchema } from '@/lib/aeo-opportunity-model/presentation'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { readCurrentModel } from '@/lib/aeo-opportunity-model/sheet/current'
import { checkModelSheet } from '@/lib/aeo-opportunity-model/sheet/run'
import { getSavedVersion, recordPresented, saveVersion } from '@/lib/aeo-opportunity-model/store'

const EVIDENCE_MAX_AGE_MS = 24 * 3_600_000
const MALFORMED_MESSAGE = "That Peec scope isn't valid for this pitch. Check the dates, engines and terms."
const SIGNING_MESSAGE = "Evidence signing isn't set up on this server. Tell engineering."
const SETUP_READ_MESSAGE = 'Could not read the saved matches. Try again.'
const SETUP_WRITE_MESSAGE = 'Could not save the matches. Try again.'
const SETUP_CONFLICT_MESSAGE = 'Someone else changed these matches. Reload them before saving.'
const GENERIC_LOAD_MESSAGE = 'Could not load the evidence. Try again.'
const MODEL_READ_MESSAGE = "Couldn't read the model settings. Try again."
const MODEL_CHANGED_MESSAGE = 'The model was updated from the sheet while this page was open. Reload to see the new numbers.'

// Letters, digits, _ and - only, so nothing can break the load log line that carries it.
const projectIdSchema = z.string().trim().min(1).max(200).regex(/^[\w-]+$/)
const revisionSchema = z.number().int().min(1).max(2_147_483_647)
const malformed = { ok: false, error: MALFORMED_MESSAGE } as const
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

async function authorizeWrite() {
  const h = await headers()
  if (!originAllowed(h.get('origin'), h.get('host'))) return { ok: false, error: 'Access denied.' } as const
  const access = await outboundAccess((await auth())?.user)
  if (!access.ok) return { ok: false, error: access.reason === 'unavailable' ? 'Could not verify access. Try again.' : 'Access denied.' } as const
  return { ok: true, email: access.email, admin: access.admin } as const
}

export async function saveOpportunityVersionAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = saveVersionSchema.safeParse(request)
  if (!parsed.success) return { ok: false, error: 'Check the prospect details and assumptions before saving.' } as const
  const { requestId, previousVersionId, prospect, inputs, reviewed, modelId, evidence, token } = parsed.data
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
      if (!Number.isFinite(loadedAt) || Date.now() - loadedAt > EVIDENCE_MAX_AGE_MS) return { ok: false, error: 'This evidence is more than a day old. Load it again.' } as const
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
    const id = await saveVersion({ id: requestId, runId: previous?.runId ?? null, presentation, fingerprint, staff: access.email, draftId: null })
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

export async function listPitchesAction() {
  const access = await authorizeWrite()
  if (!access.ok) return access
  try {
    const pitches = (await listPeecPitches(peecEvidenceClient()))
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    return { ok: true, pitches } as const
  } catch (error) {
    failed('list pitches', error)
    return { ok: false, error: evidenceMessage(error) } as const
  }
}

export async function openPitchAction(projectId: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const id = projectIdSchema.safeParse(projectId)
  if (!id.success) return malformed
  let pitch
  try {
    const found = await readPeecPitch(peecEvidenceClient(), id.data)
    pitch = {
      id: found.id,
      name: found.name,
      brand: { name: found.ownBrand.name, domains: found.ownBrand.domains },
      channels: found.channels.map(({ id: channelId, description }) => ({ id: channelId, description })),
    }
  } catch (error) {
    failed('open pitch', error)
    return { ok: false, error: evidenceMessage(error) } as const
  }
  try {
    return { ok: true, pitch, setup: await readSetup(id.data) } as const
  } catch (error) {
    failed('open pitch setup', error)
    return { ok: false, error: SETUP_READ_MESSAGE } as const
  }
}

const promptsRequestSchema = z.object({ projectId: projectIdSchema, scope: z.unknown() })

export async function readPromptsAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = promptsRequestSchema.safeParse(request)
  if (!parsed.success) return malformed
  const scope = scopeSchema().safeParse(parsed.data.scope)
  if (!scope.success) return malformed
  try {
    const result = await readPitchPrompts({ projectId: parsed.data.projectId, scope: scope.data }, peecDeps)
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
  if (!scope.success) return malformed
  const matches = matchesSchema.safeParse(parsed.data.matches)
  if (!matches.success) return malformed
  const { projectId, expectedRevision, confirmedPromptIds } = parsed.data
  try {
    const prompts = await readPitchPrompts({ projectId, scope: scope.data }, peecDeps)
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

const loadRequestSchema = z.object({ projectId: projectIdSchema, revision: revisionSchema })

export async function loadOpportunityEvidenceAction(request: unknown) {
  const access = await authorizeWrite()
  if (!access.ok) return access
  const parsed = loadRequestSchema.safeParse(request)
  if (!parsed.success) return malformed
  if (!process.env.AUTH_SECRET) {
    refused('load evidence', 'signing')
    return { ok: false, error: SIGNING_MESSAGE } as const
  }
  try {
    const loaded = await loadEvidence(parsed.data, loadDeps)
    if (!loaded.ok) return loaded
    const token = await signEvidence(loaded.evidence)
    return { ok: true, evidence: loaded.evidence, token, promptText: loaded.promptText, droppedMatches: loaded.droppedMatches } as const
  } catch (error) {
    if (error instanceof EvidenceSigningError) {
      refused('load evidence', 'signing')
      return { ok: false, error: SIGNING_MESSAGE } as const
    }
    failed('load evidence', error)
    return { ok: false, error: GENERIC_LOAD_MESSAGE } as const
  }
}

const SETTINGS_PATH = '/tools/new-business/settings'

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
