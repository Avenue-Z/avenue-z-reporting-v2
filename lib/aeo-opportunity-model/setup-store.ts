import { and, eq } from 'drizzle-orm'
import { isConstraintViolation } from '@/lib/aeo-outbound/store'
import { db } from '@/lib/db/client'
import { aeoOpportunityPitchSetups as setups } from '@/lib/db/schema'
import { storedMatchesSchema, type Match, type SetupScope } from './setup'
import { z } from 'zod'

export type PitchSetup = {
  projectId: string
  scope: SetupScope
  matches: Match[]
  revision: number
  updatedBy: string
  updatedAt: string
}

// Read-side shape check only. The date rules depend on today, so they run where the scope is saved or loaded.
const storedScope = z.object({
  startDate: z.string(),
  endDate: z.string(),
  channelIds: z.array(z.string()),
  profoundMonth: z.string(),
})

export async function readSetup(projectId: string): Promise<PitchSetup | null> {
  const [row] = await db.select().from(setups).where(eq(setups.peecProjectId, projectId)).limit(1)
  if (!row) return null
  return {
    projectId: row.peecProjectId,
    scope: storedScope.parse(row.scope),
    matches: storedMatchesSchema.parse(row.matches),
    revision: row.revision,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** Compare and swap on `revision`. Null means a conflict: another save won, or the first save raced. */
export async function saveSetup(input: {
  projectId: string
  expectedRevision: number | null
  scope: SetupScope
  matches: Match[]
  staff: string
}): Promise<{ revision: number } | null> {
  const { projectId, expectedRevision, scope, matches, staff } = input
  const updatedAt = new Date()
  if (expectedRevision === null) {
    try {
      await db.insert(setups).values({ peecProjectId: projectId, scope, matches, revision: 1, updatedBy: staff, updatedAt })
      return { revision: 1 }
    } catch (error) {
      if (isConstraintViolation(error, 'aeo_opportunity_pitch_setups_pkey')) return null
      throw error
    }
  }
  const updated = await db.update(setups)
    .set({ scope, matches, revision: expectedRevision + 1, updatedBy: staff, updatedAt })
    .where(and(eq(setups.peecProjectId, projectId), eq(setups.revision, expectedRevision)))
    .returning({ revision: setups.revision })
  return updated[0] ? { revision: updated[0].revision } : null
}
