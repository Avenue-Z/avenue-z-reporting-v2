import { and, eq, or } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/lib/db/client'
import { aeoOpportunityDrafts as drafts } from '@/lib/db/schema'
import { evidenceSchema, type Evidence } from './evidence'
import { SCENARIOS, type Scenario } from './model'
import { prospectSchema, type Prospect } from './presentation'

export type DraftSource = { kind: 'sample' } | { kind: 'pitch'; pitchId: string }
export type DraftStep = 'prospect' | 'evidence' | 'assumptions' | 'results'
/** The typed strings of the assumptions step, kept as typed so a half-filled form resumes as it was left. */
export type DraftInputs = { lifts: Record<Scenario, string>; lifetimeRevenue: string; costPerClick: string; scenario: Scenario }
export type Draft = {
  id: string; runId: string | null; source: DraftSource; prospect: Prospect; step: DraftStep; inputs: DraftInputs
  evidence: Evidence | null; token: string | null; revision: number; updatedAt: string; updatedBy: string
}

const typed = z.string().max(40)
const sourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('sample') }),
  z.object({ kind: z.literal('pitch'), pitchId: z.string().min(1).max(200) }),
])
const inputsSchema = z.object({
  lifts: z.object({ Low: typed, Base: typed, High: typed }),
  lifetimeRevenue: typed,
  costPerClick: typed,
  scenario: z.enum(SCENARIOS),
})
const stepSchema = z.enum(['prospect', 'evidence', 'assumptions', 'results'])

export const EMPTY_INPUTS: DraftInputs = { lifts: { Low: '', Base: '', High: '' }, lifetimeRevenue: '', costPerClick: '', scenario: 'Base' }

/** A new draft starts at the prospect step. A runId that already has a draft returns that draft and changes nothing. */
export async function createDraft(input: {
  id: string; source: DraftSource; prospect: Prospect; runId: string | null; staff: string
}): Promise<{ id: string; revision: number }> {
  const { id, source, prospect, runId, staff } = input
  const now = new Date()
  const inserted = await db.insert(drafts)
    .values({ id, runId, source, prospect, step: 'prospect', inputs: EMPTY_INPUTS, revision: 1, createdBy: staff, updatedBy: staff, createdAt: now, updatedAt: now })
    .onConflictDoNothing()
    .returning({ id: drafts.id, revision: drafts.revision })
  if (inserted[0]) return inserted[0]
  // Nothing inserted: either this id or this runId already has a draft. Return the one that holds the slot.
  const [existing] = await db.select({ id: drafts.id, revision: drafts.revision }).from(drafts)
    .where(or(eq(drafts.id, id), runId === null ? undefined : eq(drafts.runId, runId))).limit(1)
  if (!existing) throw new Error('draft insert conflicted but no row found')
  return existing
}

/** Compare and swap on `revision`. Writes only the fields given. */
export async function updateDraft(input: {
  id: string; revision: number; step?: DraftStep; prospect?: Prospect; inputs?: DraftInputs; staff: string
}): Promise<{ revision: number } | 'conflict'> {
  const { id, revision, step, prospect, inputs, staff } = input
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
  const { id, revision, evidence, token, staff } = input
  const updated = await db.update(drafts)
    .set({ evidence, evidenceToken: token, revision: revision + 1, updatedBy: staff, updatedAt: new Date() })
    .where(and(eq(drafts.id, id), eq(drafts.revision, revision)))
    .returning({ revision: drafts.revision })
  return updated[0] ?? 'conflict'
}

/** Null for an unknown id and for a stored draft that no longer parses. The log line carries the id and a code only. */
export async function getDraft(id: string): Promise<Draft | null> {
  const [row] = await db.select().from(drafts).where(eq(drafts.id, id)).limit(1)
  if (!row) return null
  const parsed = z.object({
    source: sourceSchema, prospect: prospectSchema, step: stepSchema, inputs: inputsSchema, evidence: evidenceSchema.nullable(),
  }).safeParse({ source: row.source, prospect: row.prospect, step: row.step, inputs: row.inputs, evidence: row.evidence })
  if (!parsed.success) {
    console.error(`[aeo-opportunity-model] draft read failed draft=${row.id} reason=draft-parse`)
    return null
  }
  return {
    id: row.id, runId: row.runId, ...parsed.data, token: row.evidenceToken, revision: row.revision,
    updatedAt: row.updatedAt.toISOString(), updatedBy: row.updatedBy,
  }
}

/** A query for `db.batch`, so a save can delete its draft in the same transaction as the version insert. */
export const deleteDraftQuery = (id: string) => db.delete(drafts).where(eq(drafts.id, id))

export async function deleteDraft(id: string): Promise<void> {
  await deleteDraftQuery(id)
}
