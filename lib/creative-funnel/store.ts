import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { creativeFunnelClients as clients, creativeFunnelPages as pages } from '@/lib/db/schema'
import { setupJob } from './setup'

export type NewPage = typeof pages.$inferInsert
export type Report = Pick<typeof pages.$inferSelect,
  'id' | 'clientSlug' | 'clientName' | 'rangeKey' | 'label' | 'since' | 'until' | 'pulledAt'> & { paused?: boolean }

// With client setup on, only clients in use are in the menu or open by address. Without it nothing reads the clients table.
export const inUse = and(eq(pages.clientSlug, clients.clientSlug), inArray(clients.state, ['live', 'paused']))

// Pick one whole load per client. A missing range must never fall back to a previous load.
function newestLoads(slug?: string) {
  return db.selectDistinctOn([pages.clientSlug], { clientSlug: pages.clientSlug, loadId: pages.loadId })
    .from(pages)
    .where(slug === undefined ? undefined : eq(pages.clientSlug, slug))
    .orderBy(pages.clientSlug, desc(pages.savedAt), desc(pages.loadId))
    .as('latest')
}

export function listQuery() {
  const latest = newestLoads()
  return db.select({
    id: pages.id,
    clientSlug: pages.clientSlug,
    clientName: pages.clientName,
    rangeKey: pages.rangeKey,
    label: pages.label,
    since: pages.since,
    until: pages.until,
    pulledAt: pages.pulledAt,
  }).from(pages)
    .innerJoin(latest, and(eq(pages.clientSlug, latest.clientSlug), eq(pages.loadId, latest.loadId)))
    .orderBy(asc(pages.clientName), asc(pages.clientSlug), asc(pages.position))
}

async function listInUse(): Promise<Report[]> {
  const latest = newestLoads()
  const rows = await db.select({
    id: pages.id, clientSlug: pages.clientSlug, clientName: clients.displayName, rangeKey: pages.rangeKey, label: pages.label,
    since: pages.since, until: pages.until, pulledAt: pages.pulledAt, state: clients.state,
  }).from(pages)
    .innerJoin(latest, and(eq(pages.clientSlug, latest.clientSlug), eq(pages.loadId, latest.loadId)))
    .innerJoin(clients, inUse)
    .orderBy(asc(clients.displayName), asc(pages.clientSlug), asc(pages.position))
  return rows.map(({ state, ...report }) => ({ ...report, paused: state === 'paused' }))
}

export async function listReports(): Promise<Report[]> {
  return setupJob() ? listInUse() : listQuery()
}

export async function getPage(id: string): Promise<string | null> {
  const page = db.select({ html: pages.html }).from(pages)
  const [row] = await (setupJob() ? page.innerJoin(clients, inUse) : page).where(eq(pages.id, id)).limit(1)
  return row?.html ?? null
}

export async function currentLoad(slug: string) {
  const latest = newestLoads(slug)
  return db.select({ rangeKey: pages.rangeKey, sha256: pages.sha256, pulledAt: pages.pulledAt })
    .from(pages)
    .innerJoin(latest, and(eq(pages.clientSlug, latest.clientSlug), eq(pages.loadId, latest.loadId)))
    .orderBy(asc(pages.position))
}

export async function saveLoad(rows: NewPage[]): Promise<void> {
  // One statement so every page gets the same database timestamp and a failure saves nothing.
  await db.insert(pages).values(rows)
}
