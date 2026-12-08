import { and, desc, eq, isNull, lt, or, sql } from 'drizzle-orm'
import { isConstraintViolation } from '@/lib/aeo-outbound/store'
import { db } from '@/lib/db/client'
import { aeoOpportunityRuns as runs, aeoOpportunityVersions as versions } from '@/lib/db/schema'
import { presentationSchema, versionIdSchema, type Presentation } from './presentation'

const PAGE_SIZE = 20

export async function saveVersion({ id, runId, presentation, fingerprint, staff }: {
  id: string; runId: string | null; presentation: Presentation; fingerprint: string; staff: string
}): Promise<string | null> {
  const opportunityId = runId ?? id
  const { project, brand, domain } = presentation.prospect
  const savedAt = new Date()
  const write = db.insert(versions).values({ id, runId: opportunityId, payload: presentation, fingerprint, savedAt, savedBy: staff })
  try {
    if (runId === null) {
      // Neon HTTP executes the batch in one transaction, including on a duplicate version ID.
      await db.batch([db.insert(runs).values({ id, project, brand, domain, createdAt: savedAt, createdBy: staff }), write])
    } else {
      await write
    }
    return id
  } catch (error) {
    if (!isConstraintViolation(error, 'aeo_opportunity_versions_pkey') && !isConstraintViolation(error, 'aeo_opportunity_runs_pkey')) throw error
    const [previous] = await db.select({ runId: versions.runId, fingerprint: versions.fingerprint, savedBy: versions.savedBy })
      .from(versions).where(eq(versions.id, id)).limit(1)
    return previous?.runId === opportunityId && previous.fingerprint === fingerprint && previous.savedBy === staff ? id : null
  }
}

export async function getSavedVersion(id: string) {
  const [row] = await db.select().from(versions).where(eq(versions.id, id)).limit(1)
  if (!row) return null
  const { payload, ...metadata } = row
  return { ...metadata, presentation: presentationSchema.parse(payload) }
}

export async function recordPresented(id: string, staff: string) {
  const [updated] = await db.update(versions).set({ presentedAt: new Date(), presentedBy: staff })
    .where(and(eq(versions.id, id), isNull(versions.presentedAt))).returning({ id: versions.id })
  if (updated) return true
  const [alreadyPresented] = await db.select({ id: versions.id }).from(versions).where(eq(versions.id, id)).limit(1)
  return Boolean(alreadyPresented)
}

export async function listSavedVersions(before: string | string[] | undefined) {
  const cursorId = versionIdSchema.safeParse(before)
  const [cursor] = cursorId.success
    ? await db.select({ id: versions.id, savedAt: versions.savedAt }).from(versions).where(eq(versions.id, cursorId.data)).limit(1)
    : []
  // Keep history reads small. Extract the frozen headline for the scenario that was shown.
  const scenario = sql<string | null>`${versions.payload} #>> '{inputs,scenario}'`
  const headline = sql`${versions.payload} #> array['report', 'results', (${scenario}), 'headline']`
  const rows = await db.select({
    id: versions.id, project: runs.project, brand: runs.brand,
    savedBy: versions.savedBy, savedAt: versions.savedAt, presentedAt: versions.presentedAt, presentedBy: versions.presentedBy,
    scenario,
    resultLabel: sql<string | null>`${headline} ->> 'label'`,
    resultValue: sql<string | null>`${headline} ->> 'value'`,
  }).from(versions).innerJoin(runs, eq(versions.runId, runs.id))
    .where(cursor ? or(lt(versions.savedAt, cursor.savedAt), and(eq(versions.savedAt, cursor.savedAt), lt(versions.id, cursor.id))) : undefined)
    .orderBy(desc(versions.savedAt), desc(versions.id)).limit(PAGE_SIZE + 1)
  const page = rows.slice(0, PAGE_SIZE)
  return { rows: page, next: rows.length > PAGE_SIZE ? page.at(-1)?.id : undefined }
}
