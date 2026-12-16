import { BUILTIN_CONFIG, BUILTIN_MODEL_ID, modelConfigSchema, type ModelConfig } from './config'
import { shortDate } from './messages'
import { modelId } from './model-id'
import { isOpenProblem, type SheetProblem } from './problems'
import { readSheetState } from './state-store'

/** Server only. The model the tool computes with now: the accepted config, or the built-in one (spec section 9). */

export type CurrentModel =
  | { ok: true; config: ModelConfig; id: string; notice: string | null; checkedAt: Date | null }
  | { ok: false }

// The problems the tool cannot follow: the values stay frozen until a developer or the sheet fixes them.
// An unreadable sheet counts only from the third failed check in a row, the same rule as the Slack post.
const NOTICE_KINDS: ReadonlySet<SheetProblem['kind']> = new Set(['structure', 'range', 'unreadable'])

const keptModel = (acceptedAt: Date | null) => acceptedAt ? `the model checked on ${shortDate(acceptedAt)}` : 'the built-in model'

function noticeFor(problems: SheetProblem[], failures: number, acceptedAt: Date | null): string | null {
  if (process.env.AEO_MODEL_SHEET_SYNC?.trim().toLowerCase() === 'off') {
    return `Model sync is switched off. Results use ${keptModel(acceptedAt)}.`
  }
  const counted = problems.filter((p) => NOTICE_KINDS.has(p.kind) && isOpenProblem(p, failures))
  if (counted.length === 0) return null
  // Clarity round 4: only a structure or range problem means the sheet changed. An unreadable sheet (no access, no
  // sheet id, a failed request) says the tool couldn't read it. When both are open the change is named, since it
  // needs the sheet or a re-pin, not just a working read. I approved the unreadable line's wording on 2026-12-09.
  const changes = counted.filter((p) => p.kind !== 'unreadable')
  const kept = `Results still use ${keptModel(acceptedAt)}.`
  if (changes.length === 0) {
    const since = earliest(counted)
    return `The tool hasn't been able to read the model sheet${since ? ` since ${since}` : ''}. ${kept}`
  }
  const changed = earliest(changes)
  return `The model sheet changed${changed ? ` on ${changed}` : ''} in a way the tool can't follow yet. ${kept}`
}

/** Dated from the earliest problem given, never from the last check (which moves every hour). Null when none is dated. */
function earliest(problems: SheetProblem[]): string | null {
  const times = problems.map((p) => (p.since ? Date.parse(p.since) : Number.NaN)).filter((t) => !Number.isNaN(t))
  return times.length > 0 ? shortDate(new Date(Math.min(...times))) : null
}

/**
 * Never throws. A failed read (the table missing, the database down, a stored config that fails the schema) is
 * `{ ok: false }` with one fixed log line, never the error text, which can carry SQL and params. The id is computed
 * from the rates here, never read from the row, so the id and the rates the math uses cannot disagree.
 */
export async function readCurrentModel(): Promise<CurrentModel> {
  const failed = () => {
    console.error('[aeo-model-sheet] current model read failed')
    return { ok: false } as const
  }
  let state
  try {
    state = await readSheetState()
  } catch {
    return failed()
  }
  // The store parses too. Checked again here because a config that fails the schema must never reach the math.
  const parsed = modelConfigSchema.nullable().safeParse(state?.config ?? null)
  if (!parsed.success) return failed()
  const config = parsed.data
  const acceptedAt = config ? state?.acceptedAt ?? null : null
  const checkedAt = state?.checkedAt ?? null
  return {
    ok: true,
    config: config ?? BUILTIN_CONFIG,
    id: config ? modelId(config.rates) : BUILTIN_MODEL_ID,
    notice: noticeFor(state?.problems ?? [], state?.consecutiveFailures ?? 0, acceptedAt),
    checkedAt,
  }
}
