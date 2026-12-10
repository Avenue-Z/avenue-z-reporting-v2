import { createHash } from 'node:crypto'
import type { ModelConfig } from './config'
import { changesMessage, problemsMessage, resolvedMessage } from './messages'
import { modelId } from './model-id'
import { parseInputs } from './parse-inputs'
import { FAILURES_TO_POST, isOpenProblem, type SheetProblem } from './problems'
import { SheetReadError, type readModelSheet, type SheetReadReason } from './read'
import type { postSlack, SlackResult } from './slack'
import type { CheckWrite, markPosted, readSheetState, releaseLease, SheetState, takeLease, writeCheck } from './state-store'
import { diffStructure, fingerprint, structureHash, type Structure } from './structure'

/**
 * Server only. One check of the model sheet (spec section 7): take the lease, read the sheet, decide, write the
 * state, then post to Slack once per change. Log lines carry codes and counts, never values, text or errors.
 */

export type CheckOutcome =
  | 'skipped-off' | 'skipped-lease' | 'state-read-failed' | 'unchanged' | 'accepted' | 'refused' | 'frozen' | 'range' | 'unreadable'

export type CheckReport = { outcome: CheckOutcome; problems: number; posted: SlackResult | 'none' }

export type SheetStore = {
  readSheetState: typeof readSheetState
  takeLease: typeof takeLease
  releaseLease: typeof releaseLease
  writeCheck: typeof writeCheck
  markPosted: typeof markPosted
}

export type CheckDeps = {
  env: { AEO_MODEL_SHEET_SYNC?: string; AEO_MODEL_SHEET_ID?: string }
  read: typeof readModelSheet
  /** The committed pin. Null until a developer runs the pin script: an open structure problem. */
  pinned: Structure | null
  store: SheetStore
  post: typeof postSlack
  log: (line: string) => void
}

const TAG = '[aeo-model-sheet]'
const READ_DEADLINE_MS = 60_000

export const PIN_PROBLEM: SheetProblem = {
  kind: 'structure',
  key: 'pin',
  message: "The tool has no pinned copy of the sheet's structure yet. A developer needs to run the pin script.",
}

type ReadReason = SheetReadReason | 'no-sheet-id'

const REASON_WORDS: Record<Exclude<ReadReason, 'range'>, string> = {
  '403': 'no access',
  '404': 'sheet not found',
  auth: 'sign-in failed',
  'no-key': 'sign-in failed',
  'bad-key': 'sign-in failed',
  rate: 'rate limited',
  server: 'Google error',
  timeout: 'timed out',
  network: 'network error',
  malformed: 'unexpected answer',
  'no-sheet-id': 'no sheet id set',
}

const RANGE_PROBLEM: SheetProblem = {
  kind: 'range',
  key: 'read',
  message: 'the sheet is missing a tab or range the tool reads, such as the Inputs tab.',
}

/**
 * SHA-256 of the sorted `kind|key|message` lines. `detail` never counts, so the hash moves only with the message.
 * An unreadable problem counts as `kind|key` only (#732): its message names the failure reason, which changes from hour
 * to hour in one outage, so hashing it posted the same outage again on every new reason. The post still names the
 * reason, and the check's log line carries `reason=` every hour.
 */
export function problemsHash(problems: SheetProblem[]): string {
  const lines = problems.map((p) => (p.kind === 'unreadable' ? `${p.kind}|${p.key}` : `${p.kind}|${p.key}|${p.message}`)).sort()
  return createHash('sha256').update(lines.join('\n')).digest('hex')
}
export const EMPTY_PROBLEMS_HASH = problemsHash([])

/** An unreadable sheet is posted only on the third failed check in a row. Everything else at once. */
function postable(problems: SheetProblem[], failures: number): SheetProblem[] {
  return problems.filter((p) => isOpenProblem(p, failures))
}

/**
 * Stamps `since` on every problem. One whose `kind|key` was already open keeps its date (a row written before
 * `since` existed has none, so it is dated now the first time it is carried). A new one is dated now.
 */
function stamp(problems: SheetProblem[], prev: SheetProblem[], now: Date): SheetProblem[] {
  const iso = now.toISOString()
  const opened = new Map(prev.map((p) => [`${p.kind}|${p.key}`, p.since]))
  return problems.map((p) => ({ ...p, since: opened.get(`${p.kind}|${p.key}`) ?? iso }))
}

/** JSON with every object's keys sorted, so key order never matters and no field can be left out. */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(',')}}`
  }
  return JSON.stringify(v) ?? 'null'
}

/** True when every field of the two configs is equal, whatever fields ModelConfig gains later. */
export function sameConfig(a: ModelConfig, b: ModelConfig): boolean {
  return stableJson(a) === stableJson(b)
}

class NoSheetId extends Error {}

async function underDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SheetReadError('timeout')), ms)
  })
  try {
    return await Promise.race([work, deadline])
  } finally {
    clearTimeout(timer)
  }
}

type Decision = { next: CheckWrite; outcome: CheckOutcome; reason?: ReadReason }

/** Reads the sheet and decides the next state. Never throws: any read or parse failure is a failed read. */
async function decide(deps: CheckDeps, prev: SheetState | null, sheetId: string | undefined, now: Date): Promise<Decision> {
  let sheet: { hash: string; structureProblems: SheetProblem[]; parsed: ReturnType<typeof parseInputs> } | null = null
  let reason: ReadReason = 'malformed'
  try {
    if (!sheetId) throw new NoSheetId()
    const { inputs, grid } = await underDeadline(Promise.resolve().then(() => deps.read(sheetId)), READ_DEADLINE_MS)
    const current = fingerprint(grid)
    const structureProblems = deps.pinned === null ? [PIN_PROBLEM] : diffStructure(deps.pinned, current).problems
    sheet = { hash: structureHash(current), structureProblems, parsed: parseInputs(inputs) }
  } catch (e) {
    reason = e instanceof NoSheetId ? 'no-sheet-id' : e instanceof SheetReadError ? e.reason : 'malformed'
  }

  const kept = {
    config: prev?.config ?? null,
    modelId: prev?.modelId ?? null,
    acceptedAt: prev?.acceptedAt ?? null,
  }

  if (!sheet) {
    // Both reads must succeed. Keep what was accepted and every problem that could not be re-checked. A range
    // error replaces the old read problem (Google answered, so the sheet is reachable). Any other failure keeps
    // an open range problem, so a transient error never reads as "resolved".
    const isRange = reason === 'range'
    const stillOpen = (prev?.problems ?? []).filter((p) => (isRange ? p.kind === 'value' || p.kind === 'structure' : p.kind !== 'unreadable'))
    const readProblem: SheetProblem = reason === 'range'
      ? RANGE_PROBLEM
      : { kind: 'unreadable', key: 'read', message: `the tool couldn't read the sheet in the last ${FAILURES_TO_POST} checks (${REASON_WORDS[reason]}).` }
    return {
      next: {
        ...kept,
        checkedAt: now,
        okAt: prev?.okAt ?? null,
        // A 400 means Google answered, so the sheet is reachable: it resets the count of failed reads in a row.
        consecutiveFailures: isRange ? 0 : (prev?.consecutiveFailures ?? 0) + 1,
        structureHash: prev?.structureHash ?? null,
        problems: stamp([...stillOpen, readProblem], prev?.problems ?? [], now),
      },
      outcome: isRange ? 'range' : 'unreadable',
      reason,
    }
  }

  const { parsed, structureProblems } = sheet
  const problems = [...structureProblems, ...(parsed.ok ? [] : parsed.problems)]
  let next = { ...kept }
  let outcome: CheckOutcome
  if (structureProblems.length > 0) outcome = 'frozen'
  else if (!parsed.ok) outcome = 'refused'
  else if (kept.config && sameConfig(kept.config, parsed.config)) outcome = 'unchanged'
  else {
    // A revert to earlier rates is a new acceptance too: the old id, accepted now (spec section 10).
    next = { config: parsed.config, modelId: modelId(parsed.config.rates), acceptedAt: now }
    outcome = 'accepted'
  }
  return {
    next: { ...next, checkedAt: now, okAt: now, consecutiveFailures: 0, structureHash: sheet.hash, problems: stamp(problems, prev?.problems ?? [], now) },
    outcome,
  }
}

/** Posts what changed since the markers. A marker advances only when Slack confirms. */
async function announce(deps: CheckDeps, prev: SheetState | null, next: CheckWrite, sheetId: string | undefined): Promise<SlackResult[]> {
  const results: SlackResult[] = []
  const send = async (text: string): Promise<SlackResult> => {
    let result: SlackResult
    try {
      result = await deps.post(text)
    } catch {
      deps.log(`${TAG} slack post failed reason=slack-throw`)
      result = 'failed'
    }
    results.push(result)
    return result
  }

  const open = postable(next.problems, next.consecutiveFailures)
  const hash = problemsHash(open)
  const postedHash = prev?.postedProblemsHash ?? null
  if (hash !== postedHash) {
    if (open.length > 0) {
      if (await send(problemsMessage(open, { since: next.acceptedAt, config: next.config }, sheetId)) === 'ok') await deps.store.markPosted({ postedProblemsHash: hash })
    } else if (postedHash !== null && postedHash !== EMPTY_PROBLEMS_HASH) {
      if (await send(resolvedMessage()) === 'ok') await deps.store.markPosted({ postedProblemsHash: hash })
    } else {
      // Nothing was ever posted and nothing is open: record that silently.
      await deps.store.markPosted({ postedProblemsHash: hash })
    }
  }

  const postedConfig = prev?.postedConfig ?? null
  if (next.config && !(postedConfig && sameConfig(postedConfig, next.config))) {
    if (!postedConfig) {
      // The first accepted config is recorded without a post (spec section 8).
      await deps.store.markPosted({ postedConfig: next.config })
    } else if (await send(changesMessage(postedConfig, next.config)) === 'ok') {
      await deps.store.markPosted({ postedConfig: next.config })
    }
  }
  return results
}

function summarize(results: SlackResult[]): SlackResult | 'none' {
  if (results.includes('failed')) return 'failed'
  if (results.includes('off')) return 'off'
  return results.length > 0 ? 'ok' : 'none'
}

export async function runSheetCheck(deps: CheckDeps, now: Date): Promise<CheckReport> {
  const { log, store } = deps
  if (deps.env.AEO_MODEL_SHEET_SYNC?.trim().toLowerCase() === 'off') {
    log(`${TAG} sync off`)
    return { outcome: 'skipped-off', problems: 0, posted: 'none' }
  }

  let lease: Date | null
  try {
    lease = await store.takeLease(now)
  } catch {
    log(`${TAG} check stopped reason=state-read`)
    return { outcome: 'state-read-failed', problems: 0, posted: 'none' }
  }
  if (!lease) {
    log(`${TAG} check outcome=skipped-lease problems=0 posted=none`)
    return { outcome: 'skipped-lease', problems: 0, posted: 'none' }
  }

  try {
    let prev: SheetState | null
    try {
      prev = await store.readSheetState()
    } catch {
      log(`${TAG} check stopped reason=state-read`)
      return { outcome: 'state-read-failed', problems: 0, posted: 'none' }
    }

    const sheetId = deps.env.AEO_MODEL_SHEET_ID?.trim() || undefined
    const { next, outcome, reason } = await decide(deps, prev, sheetId, now)

    let results: SlackResult[]
    try {
      await store.writeCheck(next)
      results = await announce(deps, prev, next, sheetId)
    } catch (e) {
      log(`${TAG} check stopped reason=state-write`)
      throw e
    }

    const posted = summarize(results)
    log(`${TAG} check outcome=${outcome} problems=${next.problems.length} posted=${posted}${reason ? ` reason=${reason}` : ''}`)
    return { outcome, problems: next.problems.length, posted }
  } finally {
    try {
      await store.releaseLease(lease)
    } catch {
      log(`${TAG} lease release failed`)
    }
  }
}
