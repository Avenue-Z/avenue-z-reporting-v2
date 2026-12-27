// Reads and writes for client setup. This file adds and closes rows in creative_funnel_setup and nothing else: only our job
// writes clients, previews and pages. No query here names a record's `signature` or a preview's `totals`
// (setup-store.test.ts checks every statement).
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { creativeFunnelClients as clients, creativeFunnelPreviews as previews, creativeFunnelSetup as setup } from '@/lib/db/schema'
import { DEAD_RUNNING, DEAD_WAITING, isDead, previewOpens, readClient, readFound, type Client, type Preview, type SetupKind, type SetupRequest, type SetupState } from './setup'

const clientColumns = {
  accountId: clients.accountId, clientSlug: clients.clientSlug, displayName: clients.displayName,
  state: clients.state, revision: clients.revision, record: clients.record,
}
const requestColumns = {
  id: setup.id, accountId: setup.accountId, kind: setup.kind, status: setup.status, code: setup.code, requestedBy: setup.requestedBy,
  requestedAt: setup.requestedAt, startedAt: setup.startedAt, beatAt: setup.beatAt, name: sql<string | null>`${setup.payload} ->> 'display_name'`,
  now: sql`now()`.mapWith(setup.requestedAt),
}
const OPEN = ['waiting', 'running'] as const

type RequestRow = {
  id: string; kind: SetupKind; status: SetupRequest['status']; code: string | null; requestedBy: string
  requestedAt: Date; startedAt: Date | null; beatAt: Date | null; name: string | null; now: Date
}
function toRequest(r: RequestRow): SetupRequest {
  const dead = isDead(r, r.now.getTime())
  return {
    id: r.id, kind: r.kind, status: dead ? 'failed' : r.status, code: dead ? 'stopped' : r.code,
    requestedBy: r.requestedBy, requestedAt: r.requestedAt.getTime(), name: r.name,
  }
}

/** The client's own row, parsed. `broken` when it's there and can't be read. */
export async function getClient(accountId: string): Promise<{ client: Client | null; broken: boolean }> {
  const [row] = await db.select(clientColumns).from(clients).where(eq(clients.accountId, accountId)).limit(1)
  const client = row ? readClient(row) : null
  return { client, broken: !!row && !client }
}

export async function openRequest(accountId: string): Promise<SetupRequest | null> {
  const [row] = await db.select(requestColumns).from(setup)
    .where(and(eq(setup.accountId, accountId), inArray(setup.status, [...OPEN]))).limit(1)
  return row ? toRequest(row) : null
}

async function getPreview(client: Client, now: number): Promise<Preview | null> {
  if (!client.draft) return null
  const rows = await db.select({
    id: previews.id, loadId: previews.loadId, key: previews.rangeKey, label: previews.label, since: previews.since, until: previews.until,
    position: previews.position,
  }).from(previews).where(and(eq(previews.clientSlug, client.slug), eq(previews.viewRevision, client.draft.revision)))
    .orderBy(desc(previews.savedAt), desc(previews.loadId))
  if (!rows.length) return null
  const loadId = rows[0].loadId
  return {
    loadId, opens: previewOpens(client, now),
    ranges: rows.filter((r) => r.loadId === loadId).sort((a, b) => a.position - b.position).map(({ id, key, label, since, until }) => ({ id, key, label, since, until })),
  }
}

/** Everything one client's page shows. The page and the route that refreshes it both call this. */
export async function readSetup(accountId: string): Promise<SetupState> {
  const [{ client, broken }, [latest], [checked], clock] = await Promise.all([
    getClient(accountId),
    db.select(requestColumns).from(setup).where(eq(setup.accountId, accountId)).orderBy(desc(setup.requestedAt), desc(setup.id)).limit(1),
    db.select({ result: setup.result }).from(setup)
      .where(and(eq(setup.accountId, accountId), eq(setup.status, 'done'), inArray(setup.kind, ['add', 'check'])))
      .orderBy(desc(setup.requestedAt), desc(setup.id)).limit(1),
    db.execute<{ now: string }>(sql`select (extract(epoch from now()) * 1000)::bigint::text as now`),
  ])
  const now = Number(clock.rows[0].now)
  return {
    client, broken, now,
    request: latest ? toRequest(latest) : null,
    found: checked ? readFound(checked.result) : null,
    preview: client ? await getPreview(client, now) : null,
  }
}

export type ClientRow = { accountId: string; name: string; client: Client | null; request: SetupRequest | null }
export type Starting = SetupRequest & { accountId: string }
/** Every client with its newest request, plus accounts whose first check never made a client. */
export async function listClients(): Promise<{ clients: ClientRow[]; starting: Starting[] }> {
  const newest = db.selectDistinctOn([setup.accountId], requestColumns).from(setup)
    .orderBy(setup.accountId, desc(setup.requestedAt), desc(setup.id))
  const [rows, requests] = await Promise.all([
    db.select(clientColumns).from(clients).orderBy(asc(clients.displayName), asc(clients.accountId)), newest,
  ])
  const byAccount = new Map(requests.map((r) => [r.accountId, toRequest(r)]))
  const known = new Set(rows.map((r) => r.accountId))
  return {
    clients: rows.map((r) => ({ accountId: r.accountId, name: r.displayName, client: readClient(r), request: byAccount.get(r.accountId) ?? null })),
    starting: requests.filter((r) => !known.has(r.accountId)).map((r) => ({ ...toRequest(r), accountId: r.accountId })),
  }
}

/** Who asked for what, newest first. For owners. */
export async function history(accountId: string) {
  const rows = await db.select(requestColumns).from(setup).where(eq(setup.accountId, accountId))
    .orderBy(desc(setup.requestedAt), desc(setup.id)).limit(50)
  return rows.map(toRequest)
}

export async function closeDead(accountId: string) {
  // Checked again in the write itself, so a beat that arrives meanwhile keeps the row open.
  const before = (ms: number) => sql`now() - ${ms} * interval '1 millisecond'`
  await db.update(setup).set({ status: 'failed', code: 'stopped', finishedAt: sql`now()` }).where(and(eq(setup.accountId, accountId), or(
    and(eq(setup.status, 'waiting'), sql`${setup.requestedAt} < ${before(DEAD_WAITING)}`),
    and(eq(setup.status, 'running'), sql`coalesce(${setup.beatAt}, ${setup.startedAt}, ${setup.requestedAt}) <= ${before(DEAD_RUNNING)}`),
  )))
}

/** The new row's id, or undefined when this account already has an open request. */
export async function addRequest(kind: SetupKind, accountId: string, revision: number | null, payload: Record<string, unknown>, by: string) {
  const [row] = await db.insert(setup).values({ kind, accountId, revision, payload, requestedBy: by })
    .onConflictDoNothing({ target: setup.accountId, where: sql`status in ('waiting', 'running')` }).returning({ id: setup.id })
  return row?.id
}

/** True when the row was still waiting. A job that started after all keeps it. */
export async function failStart(id: string) {
  const rows = await db.update(setup).set({ status: 'failed', code: 'start_failed', finishedAt: sql`now()` })
    .where(and(eq(setup.id, id), eq(setup.status, 'waiting'))).returning({ id: setup.id })
  return rows.length > 0
}

/** One preview page and whose it is. The caller decides whether it may open. */
export async function getPreviewPage(id: string): Promise<{ html: string; client: Client; opens: boolean } | null> {
  const [row] = await db.select({ html: previews.html, viewRevision: previews.viewRevision, now: sql`now()`.mapWith(setup.requestedAt), ...clientColumns }).from(previews)
    .innerJoin(clients, eq(previews.clientSlug, clients.clientSlug)).where(eq(previews.id, id)).limit(1)
  const client = row ? readClient(row) : null
  // A preview belongs to one draft. An older one is gone, even if the job hasn't deleted it yet.
  if (!row || !client?.draft || client.state === 'removed' || client.draft.revision !== row.viewRevision) return null
  return { html: row.html, client, opens: previewOpens(client, row.now.getTime()) }
}
