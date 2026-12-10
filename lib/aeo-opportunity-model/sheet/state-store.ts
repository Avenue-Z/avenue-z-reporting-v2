import { and, eq, isNull, lt, or } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/lib/db/client'
import { aeoModelSheetState as state } from '@/lib/db/schema'
import { modelConfigSchema, type ModelConfig } from './config'
import type { SheetProblem } from './problems'

/** Server only. The one row the sheet check keeps (spec section 10). */

export type SheetState = {
  config: ModelConfig | null
  modelId: string | null
  acceptedAt: Date | null
  checkedAt: Date | null
  okAt: Date | null
  consecutiveFailures: number
  leaseUntil: Date | null
  structureHash: string | null
  problems: SheetProblem[]
  postedProblemsHash: string | null
  postedConfig: ModelConfig | null
}

export type CheckWrite = Omit<SheetState, 'leaseUntil' | 'postedProblemsHash' | 'postedConfig'>

const ROW_ID = 1
const LEASE_MS = 2 * 60 * 1000

// Every SheetProblem kind, checked by the compiler both ways: a kind added to or removed from the type fails to
// compile here instead of making every stored row unreadable at runtime.
const PROBLEM_KINDS = {
  value: 'value',
  structure: 'structure',
  range: 'range',
  unreadable: 'unreadable',
} as const satisfies { [K in SheetProblem['kind']]: K }

const problemSchema = z.object({
  kind: z.enum(PROBLEM_KINDS),
  key: z.string(),
  message: z.string(),
  detail: z.string().optional(),
  since: z.string().optional(),
}) satisfies z.ZodType<SheetProblem>
const problemsSchema = z.array(problemSchema)

/** Null before the first check. Throws when the table is missing or a stored jsonb value is malformed. */
export async function readSheetState(): Promise<SheetState | null> {
  const [row] = await db.select().from(state).where(eq(state.id, ROW_ID)).limit(1)
  if (!row) return null
  return {
    config: modelConfigSchema.nullable().parse(row.config),
    modelId: row.modelId,
    acceptedAt: row.acceptedAt,
    checkedAt: row.checkedAt,
    okAt: row.okAt,
    consecutiveFailures: row.consecutiveFailures,
    leaseUntil: row.leaseUntil,
    structureHash: row.structureHash,
    problems: problemsSchema.parse(row.problems),
    postedProblemsHash: row.postedProblemsHash,
    postedConfig: modelConfigSchema.nullable().parse(row.postedConfig),
  }
}

/**
 * One statement: creates the row on the first check, or takes the lease only when nobody holds it
 * (`lease_until` empty or before `now`). Returns the new `lease_until`, or null when another check holds it.
 */
export async function takeLease(now: Date): Promise<Date | null> {
  const leaseUntil = new Date(now.getTime() + LEASE_MS)
  const rows = await db.insert(state)
    .values({ id: ROW_ID, leaseUntil })
    .onConflictDoUpdate({
      target: state.id,
      set: { leaseUntil },
      setWhere: or(isNull(state.leaseUntil), lt(state.leaseUntil, now)),
    })
    .returning({ leaseUntil: state.leaseUntil })
  return rows[0]?.leaseUntil ?? null
}

/** Frees the lease only if it is still ours, so a late release never clears a newer check's lease. */
export async function releaseLease(own: Date): Promise<void> {
  await db.update(state).set({ leaseUntil: null }).where(and(eq(state.id, ROW_ID), eq(state.leaseUntil, own)))
}

/** Records a check. Leaves the lease and the posted markers alone. */
export async function writeCheck(next: CheckWrite): Promise<void> {
  await db.update(state).set({
    config: next.config,
    modelId: next.modelId,
    acceptedAt: next.acceptedAt,
    checkedAt: next.checkedAt,
    okAt: next.okAt,
    consecutiveFailures: next.consecutiveFailures,
    structureHash: next.structureHash,
    problems: next.problems,
  }).where(eq(state.id, ROW_ID))
}

/** Advances only the markers given. Called after Slack confirms a post, or to fill an empty marker silently. */
export async function markPosted(fields: { postedProblemsHash?: string; postedConfig?: ModelConfig }): Promise<void> {
  const set: { postedProblemsHash?: string; postedConfig?: ModelConfig } = {}
  if (fields.postedProblemsHash !== undefined) set.postedProblemsHash = fields.postedProblemsHash
  if (fields.postedConfig !== undefined) set.postedConfig = fields.postedConfig
  if (Object.keys(set).length === 0) return
  await db.update(state).set(set).where(eq(state.id, ROW_ID))
}
