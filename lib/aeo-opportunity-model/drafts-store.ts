import { and, eq, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/lib/db/client'
import { aeoOpportunityDrafts as drafts } from '@/lib/db/schema'
import { evidenceSchema, type Evidence } from './evidence'
import { horizonSchema } from './horizon'
import { marketSchema } from './markets'
import { SCENARIOS, type Horizon, type Scenario } from './model'
import { projectIdSchema } from './setup'

export type DraftSource = { kind: 'sample' } | { kind: 'pitch'; pitchId: string }
export type DraftProspect = z.infer<typeof draftProspectSchema>
export type DraftStep = 'prospect' | 'evidence' | 'assumptions' | 'results'
/**
 * The typed strings of the assumptions step, kept as typed so a half-filled form resumes as it was left. The forecast
 * length is picked, not typed, and none stored means 12 (horizon.ts).
 */
export type DraftInputs = { lifts: Record<Scenario, string>; lifetimeRevenue: string; costPerClick: string; scenario: Scenario; horizonMonths?: Horizon }
export type Draft = {
  id: string; runId: string | null; source: DraftSource; prospect: DraftProspect; step: DraftStep; inputs: DraftInputs
  evidence: Evidence | null; token: string | null; revision: number; updatedAt: string; updatedBy: string
}

const typed = z.string().max(200)
/** One rule for write and read, also the action's request rule: a pitch draft's id is a Peec project id. */
export const draftSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('sample') }),
  z.object({ kind: z.literal('pitch'), pitchId: projectIdSchema }),
])
export const inputsSchema = z.object({
  lifts: z.object({ Low: typed, Base: typed, High: typed }),
  lifetimeRevenue: typed,
  costPerClick: typed,
  scenario: z.enum(SCENARIOS),
  horizonMonths: horizonSchema,
})
/** A prospect still being typed: every field a string, empty allowed, no domain rule. The full prospectSchema applies when the flow leaves step 1. */
export const draftProspectSchema = z.object({
  project: z.string().max(120), brand: z.string().max(120), domain: z.string().max(253), market: marketSchema,
})
export const stepSchema = z.enum(['prospect', 'evidence', 'assumptions', 'results'])

export const EMPTY_INPUTS: DraftInputs = { lifts: { Low: '', Base: '', High: '' }, lifetimeRevenue: '', costPerClick: '', scenario: 'Base' }

/**
 * A new draft starts at the step given (a new version of a saved opportunity starts on Evidence) or the prospect step,
 * with the inputs given (that version's) or empty ones. A runId that already has a draft returns that draft and changes
 * nothing, its step and inputs included.
 */
export async function createDraft(input: {
  id: string; source: DraftSource; prospect: DraftProspect; runId: string | null; staff: string; inputs?: DraftInputs; step?: DraftStep
}): Promise<{ id: string; revision: number }> {
  const { id, runId, staff } = input
  const source = draftSourceSchema.parse(input.source)
  const prospect = draftProspectSchema.parse(input.prospect)
  const inputs = input.inputs === undefined ? EMPTY_INPUTS : inputsSchema.parse(input.inputs)
  const step = input.step === undefined ? 'prospect' : stepSchema.parse(input.step)
  const now = new Date()
  const inserted = await db.insert(drafts)
    .values({ id, runId, source, prospect, step, inputs, revision: 1, createdBy: staff, updatedBy: staff, createdAt: now, updatedAt: now })
    .onConflictDoNothing()
    .returning({ id: drafts.id, revision: drafts.revision })
  if (inserted[0]) return inserted[0]
  // Nothing inserted: either this id or this runId already has a draft. Return the one that holds the slot.
  const [existing] = await db.select({ id: drafts.id, revision: drafts.revision }).from(drafts)
    .where(or(eq(drafts.id, id), runId === null ? undefined : eq(drafts.runId, runId)))
    .orderBy(sql`(${drafts.id} = ${id}) desc`).limit(1)
  if (!existing) throw new Error('draft insert conflicted but no row found')
  return existing
}

/** Compare and swap on `revision`. Writes only the fields given. */
export async function updateDraft(input: {
  id: string; revision: number; step?: DraftStep; prospect?: DraftProspect; inputs?: DraftInputs; staff: string
}): Promise<{ revision: number } | 'conflict'> {
  const { id, revision, staff } = input
  const step = input.step === undefined ? undefined : stepSchema.parse(input.step)
  const prospect = input.prospect === undefined ? undefined : draftProspectSchema.parse(input.prospect)
  const inputs = input.inputs === undefined ? undefined : inputsSchema.parse(input.inputs)
  const updated = await db.update(drafts)
    .set({
      ...(step === undefined ? {} : { step }),
      ...(prospect === undefined ? {} : { prospect }),
      ...(inputs === undefined ? {} : { inputs }),
      revision: revision + 1, updatedBy: staff, updatedAt: new Date(),
    })
    .where(and(eq(drafts.id, id), eq(drafts.revision, revision)))
    .returning({ revision: drafts.revision })
  return updated[0] ?? 'conflict'
}

/** Evidence and its token are written together, never one without the other. */
export async function setDraftEvidence(input: {
  id: string; revision: number; evidence: Evidence; token: string; staff: string
}): Promise<{ revision: number } | 'conflict'> {
  const { id, revision, token, staff } = input
  const evidence = evidenceSchema.parse(input.evidence)
  const updated = await db.update(drafts)
    .set({ evidence, evidenceToken: token, revision: revision + 1, updatedBy: staff, updatedAt: new Date() })
    .where(and(eq(drafts.id, id), eq(drafts.revision, revision)))
    .returning({ revision: drafts.revision })
  return updated[0] ?? 'conflict'
}

/** Null only when no row exists. A stored row that fails to parse logs the id and a code, then throws, so resume can tell corrupt from missing. */
export async function getDraft(id: string): Promise<Draft | null> {
  const [row] = await db.select().from(drafts).where(eq(drafts.id, id)).limit(1)
  if (!row) return null
  const parsed = z.object({
    source: draftSourceSchema, prospect: draftProspectSchema, step: stepSchema, inputs: inputsSchema, evidence: evidenceSchema.nullable(),
  }).safeParse({ source: row.source, prospect: row.prospect, step: row.step, inputs: row.inputs, evidence: row.evidence })
  if (!parsed.success) {
    console.error(`[aeo-opportunity-model] draft read failed draft=${row.id} reason=draft-parse`)
    throw new Error('draft-parse')
  }
  return {
    id: row.id, runId: row.runId, ...parsed.data, token: row.evidenceToken, revision: row.revision,
    updatedAt: row.updatedAt.toISOString(), updatedBy: row.updatedBy,
  }
}

/**
 * The delete behind deleteDraft (the hub's Delete draft). A save does not use it: saveVersion builds its own delete,
 * scoped to the opportunity being saved, in its batch (store.ts:22-23).
 */
export const deleteDraftQuery = (id: string) => db.delete(drafts).where(eq(drafts.id, id))

export async function deleteDraft(id: string): Promise<void> {
  await deleteDraftQuery(id)
}
