import { and, desc, eq, gt, inArray, ne, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { creativeFunnelClients as clients, creativeFunnelPages as pages, creativeFunnelRefreshes as jobs } from '@/lib/db/schema'
import { FIVE_MINUTES, HOUR, hasWorkAhead, isDead, pressLimit, safeCode, stoppedAt, type RefreshRow } from './refresh'
import { setupJob } from './setup'
import { inUse } from './store'

type LatestReport = { loadId: string; savedAt: Date; paused?: boolean }

/** The client's newest load. With client setup on, nothing for a client that isn't in the menu. */
export async function latestReport(slug: string): Promise<LatestReport | undefined> {
  const load = { loadId: pages.loadId, savedAt: pages.savedAt }
  if (!setupJob()) {
    const [latest] = await db.select(load).from(pages)
      .where(eq(pages.clientSlug, slug)).orderBy(desc(pages.savedAt), desc(pages.loadId)).limit(1)
    return latest
  }
  const [latest] = await db.select({ ...load, state: clients.state }).from(pages).innerJoin(clients, inUse)
    .where(eq(pages.clientSlug, slug)).orderBy(desc(pages.savedAt), desc(pages.loadId)).limit(1)
  return latest && { loadId: latest.loadId, savedAt: latest.savedAt, paused: latest.state === 'paused' }
}

export async function shownLoadId(pageId: string) {
  const [page] = await db.select({ loadId: pages.loadId }).from(pages).where(eq(pages.id, pageId)).limit(1)
  return page?.loadId
}

const timing = {
  status: jobs.status, requestedAt: jobs.requestedAt, startedAt: jobs.startedAt, beatAt: jobs.beatAt,
}
const open = inArray(jobs.status, ['waiting', 'running'])
const client = (slug: string) => eq(jobs.clientSlug, slug)
const cutoff = (ms: number) => sql`now() - ${ms} * interval '1 millisecond'`

function timestamps(r: { requestedAt: Date; startedAt: Date | null; beatAt: Date | null }) {
  return {
    requestedAt: r.requestedAt.getTime(),
    startedAt: r.startedAt?.getTime() ?? null,
    beatAt: r.beatAt?.getTime() ?? null,
  }
}

// Keep the latest request, the last successful load and the rolling hour in one snapshot.
// The worker's private columns are never part of the projection.
export async function readRefresh(slug: string, report: LatestReport): Promise<RefreshRow | null> {
  const latest = db.select({ id: jobs.id }).from(jobs).where(client(slug))
    .orderBy(desc(jobs.requestedAt), desc(jobs.id)).limit(1)
  const newestDone = db.select({ id: jobs.id }).from(jobs).where(and(client(slug), eq(jobs.status, 'done')))
    .orderBy(sql`${jobs.finishedAt} desc nulls last`, desc(jobs.requestedAt), desc(jobs.id)).limit(1)
  const history = await db.select({
    ...timing, id: jobs.id, kind: jobs.kind, step: jobs.step, steps: jobs.steps, requestedBy: jobs.requestedBy,
    finishedAt: jobs.finishedAt, error: jobs.error, loadId: jobs.loadId, now: sql`now()`.mapWith(jobs.requestedAt),
  }).from(jobs).where(and(client(slug), or(
    open, eq(jobs.id, latest), eq(jobs.id, newestDone), gt(jobs.requestedAt, cutoff(HOUR)),
  ))).orderBy(desc(jobs.requestedAt), desc(jobs.id))
  if (!history.length) return null

  const now = history[0].now.getTime()
  const rows = history.map((r) => ({
    id: r.id, kind: r.kind, status: r.status, step: r.step, steps: r.steps, requestedBy: r.requestedBy,
    ...timestamps(r), finishedAt: r.finishedAt?.getTime() ?? null, error: safeCode(r.error), loadId: r.loadId,
  }))
  const row = rows.find((r) => r.status === 'running' || r.status === 'waiting') ?? rows[0]
  const dead = isDead(row, now)
  const done = rows.filter((r) => r.status === 'done').sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))[0]
  // A fast job can save and finish between the initial page lookup and the history snapshot.
  // Confirm a mismatch before suppressing a ready notice for a superseded load.
  // A client removed in between keeps the report this read began with.
  if (done?.loadId && done.loadId !== report.loadId) report = await latestReport(slug) ?? report
  let behind = false
  if (row.status === 'waiting' && !dead) {
    const others = await db.select(timing).from(jobs).where(and(ne(jobs.clientSlug, slug), open))
    behind = hasWorkAhead(row, others.map((r) => ({ ...r, ...timestamps(r) })), now)
  }
  return {
    ...row, behind, limit: pressLimit(rows, now), latestSavedAt: report.savedAt.getTime(),
    readyLoadId: done?.loadId === report.loadId ? done.loadId : null,
    ...(dead && { status: 'failed', error: 'stopped', stoppedAt: stoppedAt(row) }),
  }
}

/** Has the morning refresh ever asked for this client? A press leaves rows too, also for a client the mornings leave out. */
export async function inMornings(slug: string) {
  const [row] = await db.select({ id: jobs.id }).from(jobs).where(and(client(slug), eq(jobs.requestedBy, 'schedule'))).limit(1)
  return !!row
}

// Not the only way out for a stalled run: the job closes dead rows itself when it starts and before each request it takes,
// so mornings don't wait for a press. It beats every 30 seconds on its own thread, and a run closed here can't save.
export async function closeDead(slug: string) {
  // Recheck liveness in the write itself, including a beat that arrived while waiting for the row lock.
  await db.update(jobs).set({ status: 'failed', error: 'stopped', finishedAt: sql`now()` }).where(or(
    and(eq(jobs.status, 'waiting'), client(slug), sql`${jobs.requestedAt} < ${cutoff(3 * HOUR)}`),
    and(eq(jobs.status, 'running'),
      sql`coalesce(${jobs.beatAt}, ${jobs.startedAt}, ${jobs.requestedAt}) <= ${cutoff(FIVE_MINUTES)}`),
  ))
}

export async function enqueue(slug: string, email: string) {
  const result = await db.execute<{ id: string }>(sql`
    insert into ${jobs} (client_slug, kind, status, requested_by)
    values (${slug}, 'numbers', 'waiting', ${email})
    on conflict (client_slug) where status in ('waiting', 'running') do nothing
    returning id`)
  return result.rows[0]?.id
}

export async function failStart(id: string) {
  const failed = await db.update(jobs).set({ status: 'failed', error: 'start_failed', finishedAt: sql`now()` })
    .where(and(eq(jobs.id, id), eq(jobs.status, 'waiting'))).returning({ id: jobs.id })
  return failed.length > 0
}
