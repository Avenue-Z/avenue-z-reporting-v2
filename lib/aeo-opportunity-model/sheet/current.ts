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
  // Dated from the earliest problem that counts, never from the last check (which moves every hour).
  const times = counted.map((p) => (p.since ? Date.parse(p.since) : Number.NaN)).filter((t) => !Number.isNaN(t))
  const changed = times.length > 0 ? ` on ${shortDate(new Date(Math.min(...times)))}` : ''
  return `The model sheet changed${changed} in a way the tool can't follow yet. Results still use ${keptModel(acceptedAt)}.`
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
