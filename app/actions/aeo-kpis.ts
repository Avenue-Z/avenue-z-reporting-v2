'use server'

// Its own file, not report-sections.ts: the Edit KPIs panel (a client component inside the part registry's import graph)
// imports this statically, and report-sections.ts imports the registries, which would be a cycle.

import { updateTag } from 'next/cache'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { clients } from '@/lib/db/schema'
import { auth } from '@/auth'
import { isInternalStaff } from '@/lib/dashboard/permissions'
import { parseKpiSelection } from '@/lib/report-sections/aeo-kpis'

type Result = { ok: true } | { ok: false; error: string }

/** Sets the AEO Snapshot KPIs for one client. Internal staff only (never CLIENT_ADMIN). */
export async function setAeoKpis(slug: string, kpis: unknown): Promise<Result> {
  const session = await auth()
  if (!session?.user) return { ok: false, error: 'unauthenticated' }
  if (!isInternalStaff(session.user.role)) return { ok: false, error: 'forbidden' }
  let parsed: ReturnType<typeof parseKpiSelection>
  try {
    parsed = parseKpiSelection(kpis)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  // One statement that sets only report_section_config['peec-ai'].kpis, from the row as it is in the database now.
  // Rebuilding the whole config from getClientBySlug (cached for up to 300 s, and not busted by a SQL edit) could write
  // back a stale copy and undo another change, and two saves at once could lose one (PR #583 review).
  // A config or a 'peec-ai' entry that is SQL NULL, JSON null or anything but an object starts from {}, so the result
  // is always an object (JSON null || {...} would be an array, and jsonb_set on a JSON null errors; PR #583 review).
  const cfg = sql`(case when jsonb_typeof(${clients.reportSectionConfig}) = 'object' then ${clients.reportSectionConfig} else '{}'::jsonb end)`
  const peec = sql`(case when jsonb_typeof(${clients.reportSectionConfig} -> 'peec-ai') = 'object' then ${clients.reportSectionConfig} -> 'peec-ai' else '{}'::jsonb end)`
  const updated = await db
    .update(clients)
    .set({
      reportSectionConfig: sql`jsonb_set(${cfg}, '{peec-ai}', ${peec} || jsonb_build_object('kpis', ${JSON.stringify(parsed)}::jsonb))`,
      updatedAt: new Date(),
    })
    .where(eq(clients.slug, slug))
    .returning({ slug: clients.slug })
  if (updated.length === 0) return { ok: false, error: 'client not found' }
  updateTag('db')
  return { ok: true }
}
