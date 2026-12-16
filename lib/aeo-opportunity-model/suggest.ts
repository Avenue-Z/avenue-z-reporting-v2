import { CheckFailed, OpenAiError, type chatJson } from '@/lib/openai/chat'
import { PAID_MODEL } from '@/lib/organic-social/paid-sentiment/model'
import { keywordKey } from './keyword-key'
import type { MarketCode } from './markets'
import { readPitchPrompts, type LoadDeps, type PitchPromptRow } from './load'
import { collapseTerms } from './overlap'
import { keepCurrentMatches, type Match, type SetupScope } from './setup'
import type { PitchSetup, saveSetup } from './setup-store'

// Auto matching (spec 6.1 to 6.3, H3, H4, H13, H15). Pure apart from the injected calls. Prompt text goes to OpenAI
// (H11, spec 6.5) and is never stored or logged here.

export const BATCH_SIZE = 50

/**
 * Paul's review fix 1: suggest sends prompt text to OpenAI, so it is gated on spec 6.5's Data controls check (passed
 * 2026-12-14). It runs only with AEO_OPPORTUNITY_SUGGEST set to 1 (trimmed). Read at call time, never at module load. Off, suggestMatches
 * sends nothing, and prompts with no stored term stay Needs a term.
 */
export function suggestEnabled(): boolean {
  return process.env.AEO_OPPORTUNITY_SUGGEST?.trim() === '1'
}
/** The tool's own OpenAI key, in a project of its own (2026-12-14). Never the shared OPENAI_API_KEY. */
export const OPENAI_KEY_ENV = 'AEO_OPPORTUNITY_OPENAI_API_KEY'
export const QUESTION_CHARS = 300
export const MAX_COMPLETION_TOKENS = 8_000
export const MAX_SUGGESTED_TERMS = 200

const SYSTEM = 'Map each question to a 1 to 3 word lowercase search head term. Reuse a term across questions about the same thing. Return every id once.'
const FAILED_MESSAGE = "Search terms couldn't be suggested right now. You can add them under Check matches."
// Retrying won't fix these two, and the person using the tool can't either, so they say who can (2026-12-14). Out of
// credit is openai-billing: the key's $20 hard limit, or the organization's spend or credit (chat.ts BILLING_CODES). A
// broken key is openai-auth: the key is missing, revoked or lacks the permission (chat.ts classify).
export const OUT_OF_CREDIT_MESSAGE = "Search terms couldn't be suggested: this tool's ChatGPT account is out of credit. Contact Thomas to turn it back on. Until then, you can add search terms yourself under Check matches."
export const KEY_BROKEN_MESSAGE = "Search terms couldn't be suggested: this tool's ChatGPT key isn't working. Contact Thomas to fix it. Until then, you can add search terms yourself under Check matches."
const TOO_MANY_MESSAGE = 'This pitch has too many different questions to suggest terms for. Add them under Check matches.'
const CONFLICT_MESSAGE = "Someone else is changing this pitch's search terms. Try again in a minute."

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['terms'],
  properties: {
    terms: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'term'],
        properties: { id: { type: 'string' }, term: { type: 'string' } },
      },
    },
  },
}

type Answer = { terms: { id: string; term: string }[] }

export type SuggestDeps = Pick<LoadDeps, 'peec' | 'readPeecPitch' | 'readPeecVisibility' | 'readSetup' | 'now' | 'log'> & {
  chat: typeof chatJson
  saveSetup: typeof saveSetup
}

/**
 * `observedMatched` is the observed prompts (visibility not null) that hold a term after suggest. Observed prompts are
 * `observedMatched + needsTerm`. A refusal's `reason` is a fixed code for the caller's log line, never text or a term.
 */
export type SuggestResult =
  | { ok: true; revision: number | null; suggested: number; checked: number; needsTerm: number; observedMatched: number; failed: string | null }
  | { ok: false; error: string; reason: string }

const cut = (text: string, limit: number) => Array.from(text).slice(0, limit).join('')

/** The `matchesSchema` term rule (setup.ts:40, :45): 1 to 200 characters after trim, and no comma. */
const goodTerm = (term: unknown) => typeof term === 'string' && term.trim().length >= 1 && term.trim().length <= 200 && !term.includes(',')

/** Whole answer: every term must pass, or chatJson retries and then throws CheckFailed (spec 6.2 step 3). */
function checkAnswer(value: Answer): boolean {
  return !!value && Array.isArray(value.terms) && value.terms.every((t) => !!t && typeof t.id === 'string' && goodTerm(t.term))
}

function failureReason(error: unknown): string {
  if (error instanceof OpenAiError) return error.code
  if (error instanceof CheckFailed) return 'check_failed'
  return 'unknown'
}

/** Steps 2, 4 and 5: stored matches stay as they are, every prompt without one takes its collapsed suggestion. */
function merge(setup: PitchSetup | null, rows: PitchPromptRow[], suggestions: ReadonlyMap<string, string>) {
  const { kept } = keepCurrentMatches(setup?.matches ?? [], new Set(rows.map((row) => row.promptId)))
  const stored = new Map(kept.map((match) => [match.promptId, match]))
  const fixed = kept.flatMap((match) => [match.profoundTerm, match.ahrefsKeyword].filter((t): t is string => t !== null))
  const fresh = rows.filter((row) => !stored.has(row.promptId) && suggestions.has(row.promptId))
  const collapsed = collapseTerms(fresh.map((row) => suggestions.get(row.promptId)!), fixed)
  const added: Match[] = fresh.map((row) => {
    const term = collapsed.get(keywordKey(suggestions.get(row.promptId)!))!
    return { promptId: row.promptId, profoundTerm: term, ahrefsKeyword: term, status: 'suggested', checkedBy: null }
  })
  const matches = [...kept, ...added]
  // The load refuses more than 200 Profound terms or 200 Ahrefs keywords (load.ts:98-99), so check both the same way.
  const profound = new Set(matches.flatMap((m) => (m.profoundTerm === null ? [] : [keywordKey(m.profoundTerm)])))
  const ahrefs = new Set(matches.flatMap((m) => (m.ahrefsKeyword === null ? [] : [keywordKey(m.ahrefsKeyword)])))
  const tooMany = profound.size > MAX_SUGGESTED_TERMS || ahrefs.size > MAX_SUGGESTED_TERMS
  return { matches, added: added.length, tooMany }
}

/** Same dates, Profound month and set of engines. */
function sameScope(a: SetupScope, b: SetupScope): boolean {
  const engines = new Set(a.channelIds)
  return a.startDate === b.startDate && a.endDate === b.endDate && a.profoundMonth === b.profoundMonth
    && engines.size === new Set(b.channelIds).size && b.channelIds.every((id) => engines.has(id))
}

function counts(rows: PitchPromptRow[], matches: Match[]) {
  const byPrompt = new Map(matches.map((match) => [match.promptId, match]))
  const hasTerm = (row: PitchPromptRow) => {
    const match = byPrompt.get(row.promptId)
    return !!match && (match.profoundTerm !== null || match.ahrefsKeyword !== null)
  }
  const observed = rows.filter((row) => row.visibility !== null)
  return {
    suggested: matches.filter((m) => m.status === 'suggested').length,
    checked: matches.filter((m) => m.status === 'checked').length,
    needsTerm: observed.filter((row) => !hasTerm(row)).length,
    observedMatched: observed.filter(hasTerm).length,
  }
}

export async function suggestMatches(input: { projectId: string; scope: SetupScope; staff: string; market: MarketCode }, deps: SuggestDeps): Promise<SuggestResult> {
  const prompts = await readPitchPrompts({ projectId: input.projectId, scope: input.scope, market: input.market }, deps)
  if (!prompts.ok) return { ok: false, error: prompts.error, reason: prompts.reason }
  const rows = prompts.rows

  let setup = await deps.readSetup(input.projectId)
  // The caller fixed input.scope before the Peec read above, so someone may have saved another scope since. The same
  // rule as the retry below (ruling R11): their change wins, before any chat call or save. It comes before the
  // nothing-to-send exit too (Paul's review of #751): rows were read under input.scope, so counts against their matches
  // would mix two scopes, and the action's no_prompts and no_terms refusals are worked out from those counts.
  if (setup && !sameScope(setup.scope, input.scope)) return { ok: false, error: CONFLICT_MESSAGE, reason: 'scope_changed' }
  const { kept } = keepCurrentMatches(setup?.matches ?? [], new Set(rows.map((row) => row.promptId)))
  const stored = new Set(kept.map((match) => match.promptId))
  // Only observed prompts with no stored match are sent (spec 6.1). Every stored match, suggested or checked, stays.
  // With the switch off nothing is sent: the branch below returns the stored revision and counts (Paul review fix 1).
  const needed = suggestEnabled() ? rows.filter((row) => row.visibility !== null && !stored.has(row.promptId)) : []
  if (needed.length === 0) return { ok: true, revision: setup?.revision ?? null, ...counts(rows, kept), failed: null }

  const calls: PitchPromptRow[][] = []
  for (let i = 0; i < needed.length; i += BATCH_SIZE) calls.push(needed.slice(i, i + BATCH_SIZE))
  const settled = await Promise.allSettled(calls.map((call) => deps.chat<Answer>({
    model: PAID_MODEL,
    keyEnv: OPENAI_KEY_ENV,
    name: 'search_terms',
    system: SYSTEM,
    user: { questions: call.map((row) => ({ id: row.promptId, topic: row.topic, text: cut(row.text, QUESTION_CHARS) })) },
    schema: SCHEMA,
    check: checkAnswer,
    maxCompletionTokens: MAX_COMPLETION_TOKENS,
  })))

  const suggestions = new Map<string, string>()
  const failures = new Set<string>()
  settled.forEach((outcome, i) => {
    const call = calls[i]
    if (outcome.status === 'rejected') {
      failures.add(failureReason(outcome.reason))
      deps.log(`[aeo-opportunity-model] suggest failed reason=${failureReason(outcome.reason)} project=${input.projectId} prompts=${call.length}`)
      return
    }
    // Ids the model invents, repeats or leaves out are dropped: only the first answer for an id sent in this call counts.
    const sent = new Set(call.map((row) => row.promptId))
    for (const { id, term } of outcome.value.value.terms) {
      if (sent.has(id) && !suggestions.has(id)) suggestions.set(id, term.trim())
    }
  })
  // The one the user can act on wins: out of credit, then a broken key, then the passing message.
  const failedMessage = failures.has('openai-billing') ? OUT_OF_CREDIT_MESSAGE
    : failures.has('openai-auth') ? KEY_BROKEN_MESSAGE
    : failures.size > 0 ? FAILED_MESSAGE : null

  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt === 1) {
      setup = await deps.readSetup(input.projectId)
      // The conflicting save changed the scope (ruling R11): saving ours would revert it and drop matches checked under
      // it, so their change wins and nothing is saved. The first read is checked the same way above.
      if (setup && !sameScope(setup.scope, input.scope)) return { ok: false, error: CONFLICT_MESSAGE, reason: 'scope_changed' }
    }
    const merged = merge(setup, rows, suggestions)
    // Nothing new to write (every call failed, or someone matched the rest meanwhile): no save, so no revision bump.
    if (merged.added === 0) return { ok: true, revision: setup?.revision ?? null, ...counts(rows, merged.matches), failed: failedMessage }
    if (merged.tooMany) return { ok: false, error: TOO_MANY_MESSAGE, reason: 'too_many_terms' }
    const saved = await deps.saveSetup({
      projectId: input.projectId, expectedRevision: setup?.revision ?? null, scope: input.scope, matches: merged.matches, staff: input.staff,
    })
    if (saved) return { ok: true, revision: saved.revision, ...counts(rows, merged.matches), failed: failedMessage }
  }
  return { ok: false, error: CONFLICT_MESSAGE, reason: 'setup_conflict' }
}
