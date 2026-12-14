import type { PeecClient } from '../aeo-outbound/peec'
import { buildEvidence, type Evidence } from './evidence'
import { keywordKey } from './keyword-key'
import { readSetup } from './setup-store'
import type { SetupScope } from './setup'
import { batches } from './vendors/ahrefs'
import type { readMappedDemand } from './vendors/demand'
import type { readPeecPitch, readPeecVisibility } from './vendors/peec'
import { EvidenceError, type EvidenceSource } from './vendors/request'

const MAX_ROWS = 500
const MAX_TERMS = 200
const MAX_AHREFS_REQUESTS = 8
const LOAD_DEADLINE_MS = 180_000
export const PROMPTS_DEADLINE_MS = 60_000
const PROMPT_TEXT_LIMIT = 2_000
const UNKNOWN_MESSAGE = 'Could not load the evidence. Try again.'
const STALE_MESSAGE = 'These matches changed. Reload them.'
export const NO_PROMPTS_MESSAGE = 'This pitch has no observed prompts for that scope.'
const OVER_ROWS_MESSAGE = 'This pitch has more than 500 prompts for that scope, which is more than this build can load.'
const OVER_AHREFS_REQUESTS_MESSAGE = 'These Ahrefs keywords need too many requests. Shorten or remove some, then load again.'

export type LoadDeps = {
  readSetup: typeof readSetup
  peec: (deadline: number) => PeecClient
  readPeecPitch: typeof readPeecPitch
  readPeecVisibility: typeof readPeecVisibility
  readMappedDemand: typeof readMappedDemand
  now: () => number
  log: (line: string) => void
}

const cut = (text: string, limit: number) => Array.from(text).slice(0, limit).join('')
const overTerms = (what: string) => `This pitch has more than ${MAX_TERMS} ${what}. Narrow it before loading.`

/** Maps an evidence error to the Messages table. Anything else is the generic message. */
export function evidenceMessage(error: unknown): string {
  if (!(error instanceof EvidenceError)) return UNKNOWN_MESSAGE
  const source: EvidenceSource = error.source
  switch (error.code) {
    case 'configuration': return `${source} isn't set up on this server. Tell engineering.`
    case 'rate_limited': {
      const wait = error.retryAfter && /^\d{1,9}$/.test(error.retryAfter) ? error.retryAfter : null
      return wait === null ? `${source} is busy. Try again in a minute.` : `${source} is busy. Try again in ${wait} seconds.`
    }
    case 'timeout': return `${source} took too long. Try again.`
    case 'invalid_scope': return `That ${source} scope isn't valid for this pitch. Check the dates, engines and terms.`
    default: return `${source} returned something we can't use. Try again, then tell engineering.`
  }
}

/** Used for a refusal made by this module itself, so the log line has a result. */
class Refusal extends Error {
  constructor(message: string, readonly result: string) { super(message) }
}

/** The pitch and the client its reads share. Each caller then asks readPeecVisibility for what it reads (H16). */
async function readPeecScope(deps: Pick<LoadDeps, 'peec' | 'readPeecPitch'>, projectId: string, scope: SetupScope, deadline: number) {
  const client = deps.peec(deadline)
  const pitch = await deps.readPeecPitch(client, projectId)
  return { client, pitch, selection: { startDate: scope.startDate, endDate: scope.endDate, channelIds: scope.channelIds } }
}

/**
 * competitorFailure: the code of a failed competitor report (its evidence reads unavailable and the load stands), for the
 * caller's log line. Null when that report answered or was not needed.
 */
export type LoadResult =
  | { ok: true; evidence: Evidence; promptText: Record<string, string>; droppedMatches: number; competitorFailure: string | null }
  | { ok: false; error: string }

export async function loadEvidence(input: { projectId: string; revision: number }, deps: LoadDeps): Promise<LoadResult> {
  const started = deps.now()
  const stats = { prompts: 0, profoundTerms: 0, ahrefsRequests: 0, ahrefsUnits: 'unknown' as number | 'unknown', profoundKept: 0, profoundAsked: 0 }
  const finish = (result: string) => deps.log(
    `[aeo-opportunity-model] load project=${input.projectId} revision=${input.revision} prompts=${stats.prompts} ` +
    `profound_terms=${stats.profoundTerms} ahrefs_requests=${stats.ahrefsRequests} ahrefs_units=${stats.ahrefsUnits} ` +
    `profound_kept=${stats.profoundKept} profound_asked=${stats.profoundAsked} ms=${deps.now() - started} result=${result}`)
  try {
    const setup = await deps.readSetup(input.projectId)
    if (!setup || setup.revision !== input.revision) throw new Refusal(STALE_MESSAGE, 'stale_setup')

    const deadline = started + LOAD_DEADLINE_MS
    const { client, pitch, selection } = await readPeecScope(deps, input.projectId, setup.scope, deadline)
    // The evidence load is the only reader of competitors (H16).
    const visibility = await deps.readPeecVisibility(client, pitch, selection)
    stats.prompts = visibility.rows.length
    if (visibility.rows.length > MAX_ROWS) throw new Refusal(OVER_ROWS_MESSAGE, 'over_rows')
    if (visibility.observedCount === 0) throw new Refusal(NO_PROMPTS_MESSAGE, 'no_prompts')

    const rowIds = new Set(visibility.rows.map((row) => row.promptId))
    const kept = setup.matches.filter((match) => rowIds.has(match.promptId))
    const droppedMatches = setup.matches.length - kept.length

    const profoundTerms = new Set<string>()
    const ahrefsKeywords = new Map<string, string>()
    for (const match of kept) {
      if (match.profoundTerm) profoundTerms.add(keywordKey(match.profoundTerm))
      if (match.ahrefsKeyword) ahrefsKeywords.set(keywordKey(match.ahrefsKeyword), match.ahrefsKeyword)
    }
    stats.profoundTerms = profoundTerms.size
    if (profoundTerms.size > MAX_TERMS) throw new Refusal(overTerms('Profound terms'), 'over_profound_terms')
    if (ahrefsKeywords.size > MAX_TERMS) throw new Refusal(overTerms('Ahrefs keywords'), 'over_ahrefs_keywords')
    if (batches([...ahrefsKeywords.values()]).length > MAX_AHREFS_REQUESTS) {
      throw new Refusal(OVER_AHREFS_REQUESTS_MESSAGE, 'over_ahrefs_requests')
    }

    const demand = await deps.readMappedDemand(kept, { month: setup.scope.profoundMonth }, undefined, {
      deadline, now: deps.now, log: (line: string) => deps.log(`${line} project=${input.projectId}`),
    })
    stats.profoundKept = demand.profoundStats.kept
    stats.profoundAsked = demand.profoundStats.asked
    stats.ahrefsRequests = demand.ahrefs?.usage?.requests.length ?? 0
    stats.ahrefsUnits = demand.ahrefs ? demand.ahrefs.usage?.units ?? 'unknown' : 0

    const { evidence, promptText } = buildEvidence({
      pitch, visibility, demand, matches: kept,
      setupRevision: setup.revision,
      loadedAt: new Date(deps.now()).toISOString(),
      profoundMonth: setup.scope.profoundMonth,
    })
    finish('ok')
    const competitorFailure = visibility.competitors.status === 'unavailable' ? visibility.competitors.code : null
    return { ok: true, evidence, promptText, droppedMatches, competitorFailure }
  } catch (error) {
    if (error instanceof Refusal) {
      finish(error.result)
      return { ok: false, error: error.message }
    }
    if (error instanceof EvidenceError && error.profoundStats) {
      stats.profoundKept = error.profoundStats.kept
      stats.profoundAsked = error.profoundStats.asked
    }
    if (error instanceof EvidenceError && error.usage) {
      stats.ahrefsRequests = error.usage.requests.length
      stats.ahrefsUnits = error.usage.units ?? 'unknown'
    }
    finish(error instanceof EvidenceError ? `${error.source}:${error.code}` : 'unknown')
    return { ok: false, error: evidenceMessage(error) }
  }
}

export type PitchPromptRow = { promptId: string; topic: string | null; text: string; visibility: number | null }
/** `reason` is a fixed code for the caller's log line (the Peec error code, `over_rows` or `unknown`), never a message. */
export type PitchPromptsResult =
  | { ok: true; rows: PitchPromptRow[] }
  | { ok: false; error: string; reason: string }

/** The Peec rows for the Edit matches screen. Peec calls only. Logs nothing. */
export async function readPitchPrompts(
  input: { projectId: string; scope: SetupScope },
  deps: Pick<LoadDeps, 'peec' | 'readPeecPitch' | 'readPeecVisibility' | 'now'>,
): Promise<PitchPromptsResult> {
  try {
    const { client, pitch, selection } = await readPeecScope(deps, input.projectId, input.scope, deps.now() + PROMPTS_DEADLINE_MS)
    // Edit matches and suggest read the own rows only, so no competitor request is made (H16).
    const visibility = await deps.readPeecVisibility(client, pitch, selection, { competitors: false })
    if (visibility.rows.length > MAX_ROWS) return { ok: false, error: OVER_ROWS_MESSAGE, reason: 'over_rows' }
    return {
      ok: true,
      rows: visibility.rows.map((row) => ({
        promptId: row.promptId,
        topic: row.topic === null ? null : cut(row.topic, 200),
        text: cut(row.text, PROMPT_TEXT_LIMIT),
        visibility: row.visibility,
      })),
    }
  } catch (error) {
    return { ok: false, error: evidenceMessage(error), reason: error instanceof EvidenceError ? error.code : 'unknown' }
  }
}
