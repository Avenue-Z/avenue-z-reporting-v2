// lib/organic-social/paid-sentiment/store.ts
// The Paid Ads Sentiment job's database (spec 2026-12-02-paid-ads-sentiment-design.md, 7.1, 7.2, 8). Every write that must
// land together is one db.batch, which neon-http runs as one transaction. Claims are one statement with FOR UPDATE SKIP
// LOCKED, so two passes never run the same step, and a run whose steps hold a live lease is left to the pass that holds
// them (at most one pass works a run at a time). A step's result is written only by the holder of its lease. Nothing here
// logs: callers log codes. Comment text is read only by the steps and the staff CSV.
import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { socialListeningPaidRuns, socialListeningPaidSteps, socialListeningPaidComments, type SocialListeningPaidRunRow } from '@/lib/db/schema'
import type { PaidComment, PaidErrorCode, PaidSentiment } from './types'

export type StepKind = 'label' | 'propose' | 'tag' | 'examples' | 'takeaways' | 'finish'
export type StepInput = { phase: number; seq: number; kind: StepKind; sentiment: PaidSentiment | null; size: number; input: unknown }
export type ClaimedStep = {
  id: string; runId: string; phase: number; seq: number; kind: StepKind; sentiment: PaidSentiment | null; size: number; input: unknown
  attempts: number; leaseToken: string; requestHash: string | null; error: string | null; clientId: string; month: string; createdBy: string
}
export type LabelRow = { clientId: string; interactionId: string; textHash: string; model: string; promptVersion: number; sentiment: PaidSentiment; ambiguous: boolean }
export type TagRow = { clientId: string; interactionId: string; textHash: string; model: string; promptVersion: number; sentiment: PaidSentiment; themeListHash: string; theme: string | null }
export type RunUsage = { input: number; cached: number; output: number; reasoning: number; costUsd: number }

const ROWS = 500
const chunks = <T,>(xs: T[], n = ROWS): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))
const rowsOf = <T,>(r: unknown): T[] => ((r as { rows?: T[] })?.rows ?? []) as T[]
const list = (xs: SQL[]) => sql.join(xs, sql`, `)

/** A unique violation of `name`, found through drizzle's wrapping (as lib/aeo-outbound/store.ts isConstraintViolation). */
export function isConstraintViolation(e: unknown, name: string): boolean {
  let cur: unknown = e
  for (let i = 0; i < 5 && cur && typeof cur === 'object'; i++) {
    const { code, constraint, message, cause } = cur as { code?: unknown; constraint?: unknown; message?: unknown; cause?: unknown }
    if (code === '23505' && (constraint === name || (typeof message === 'string' && message.includes(name)))) return true
    cur = cause
  }
  return false
}

function stepValues(runId: string, steps: StepInput[]): SQL {
  return list(steps.map((s) => sql`(${runId}::uuid, ${s.phase}, ${s.seq}, ${s.kind}, ${s.sentiment}, ${s.size}, ${JSON.stringify(s.input)}::jsonb)`))
}

/** The run, its comments (statements of 500 rows) and its phase 1 steps, together. `conflict` when the month already
 *  has a running run (sl_paid_runs_one_running). */
export async function createRun(i: {
  clientId: string; month: string; createdBy: string; model: string; promptVersion: number; tabsRead: string[]; comments: PaidComment[]; phase1: StepInput[]
  /** The month's frozen theme lists to reuse (D19), or null to propose new ones. */
  themeLists?: unknown
}): Promise<{ runId: string } | { conflict: true }> {
  const runId = randomUUID()
  const tabs = sql`ARRAY[${list(i.tabsRead.map((t) => sql`${t}`))}]::text[]`
  const qs = [
    db.execute(sql`INSERT INTO "social_listening_paid_runs" ("id","client_id","month","status","created_by","model","prompt_version","sheet_read_at","tabs_read","theme_lists")
      VALUES (${runId}, ${i.clientId}, ${`${i.month}-01`}, 'running', ${i.createdBy}, ${i.model}, ${i.promptVersion}, now(), ${tabs}, ${i.themeLists ? JSON.stringify(i.themeLists) : null}::jsonb)`),
    ...chunks(i.comments).map((cs) => db.execute(sql`INSERT INTO "social_listening_paid_comments" ("run_id","cid","interaction_id","comment_at","text","text_hash","cut")
      VALUES ${list(cs.map((c) => sql`(${runId}::uuid, ${c.cid}, ${c.interactionId}, ${c.commentAt}::timestamptz, ${c.text}, ${c.textHash}, ${c.cut})`))}`)),
    ...(i.phase1.length ? [db.execute(sql`INSERT INTO "social_listening_paid_steps" ("run_id","phase","seq","kind","sentiment","size","input") VALUES ${stepValues(runId, i.phase1)}`)] : []),
  ]
  try {
    await db.batch(qs as [typeof qs[number], ...typeof qs])
  } catch (e) {
    if (isConstraintViolation(e, 'sl_paid_runs_one_running')) return { conflict: true }
    throw e
  }
  return { runId }
}

/** A later phase's steps; creating the same phase twice (two workers) makes one set. */
export async function createPhaseSteps(runId: string, steps: StepInput[]): Promise<void> {
  if (!steps.length) return
  for (const part of chunks(steps)) {
    await db.execute(sql`INSERT INTO "social_listening_paid_steps" ("run_id","phase","seq","kind","sentiment","size","input")
      VALUES ${stepValues(runId, part)} ON CONFLICT ("run_id","phase","seq") DO NOTHING`)
  }
}

type ClaimRow = { id: string; run_id: string; phase: number; seq: number; kind: StepKind; sentiment: PaidSentiment | null; size: number; input: unknown
  attempts: number; lease_token: string; request_hash: string | null; error: string | null; client_id: string; month: string; created_by: string }

/** Claims up to `limit` steps of each running run's lowest unfinished phase (one run when `runId` is given), oldest run
 *  first, skipping steps that wait (`not_before`) and runs another pass is working (a live lease). Taking back an expired
 *  lease counts as an attempt. The statement of spec 7.2. */
export async function claimSteps(i: { runId: string | null; limit: number; leaseSeconds?: number }): Promise<ClaimedStep[]> {
  const only = i.runId ? sql`AND r."id" = ${i.runId}` : sql``
  const res = await db.execute(sql`
    WITH cur AS (
      SELECT s."run_id", MIN(s."phase") AS phase FROM "social_listening_paid_steps" s JOIN "social_listening_paid_runs" r ON r."id" = s."run_id"
      WHERE r."status" = 'running' AND s."status" <> 'done' ${only} GROUP BY s."run_id"
    ), busy AS (
      SELECT DISTINCT "run_id" FROM "social_listening_paid_steps" WHERE "status" = 'running' AND "lease_until" > now()
    ), pick AS (
      SELECT s."id" FROM "social_listening_paid_steps" s
      JOIN cur ON cur."run_id" = s."run_id" AND cur.phase = s."phase"
      JOIN "social_listening_paid_runs" r ON r."id" = s."run_id"
      WHERE (s."status" = 'pending' OR (s."status" = 'running' AND s."lease_until" < now()))
        AND s."not_before" <= now() AND s."run_id" NOT IN (SELECT "run_id" FROM busy)
      ORDER BY r."created_at", s."phase", s."seq"
      LIMIT ${i.limit}
      FOR UPDATE OF s SKIP LOCKED
    )
    UPDATE "social_listening_paid_steps" st
    SET "status" = 'running', "lease_token" = gen_random_uuid(), "lease_until" = now() + make_interval(secs => ${i.leaseSeconds ?? 200}),
        "attempts" = st."attempts" + 1, "updated_at" = now()
    FROM pick, "social_listening_paid_runs" r
    WHERE st."id" = pick."id" AND r."id" = st."run_id" AND (st."status" = 'pending' OR (st."status" = 'running' AND st."lease_until" < now()))
    RETURNING st."id", st."run_id", st."phase", st."seq", st."kind", st."sentiment", st."size", st."input", st."attempts", st."lease_token",
      st."request_hash", st."error", r."client_id", to_char(r."month", 'YYYY-MM') AS month, r."created_by"`)
  return rowsOf<ClaimRow>(res).sort((a, b) => a.phase - b.phase || a.seq - b.seq).map((r) => ({
    id: r.id, runId: r.run_id, phase: Number(r.phase), seq: Number(r.seq), kind: r.kind, sentiment: r.sentiment, size: Number(r.size), input: r.input,
    attempts: Number(r.attempts), leaseToken: r.lease_token, requestHash: r.request_hash, error: r.error, clientId: r.client_id, month: r.month, createdBy: r.created_by,
  }))
}

function holds(stepId: string, leaseToken: string): SQL {
  return sql`EXISTS (SELECT 1 FROM "social_listening_paid_steps" WHERE "id" = ${stepId} AND "lease_token" = ${leaseToken} AND "status" = 'done')`
}

/** Records a checked output, and its labels or tags, only while the caller still holds the step's lease. False when the
 *  lease was taken back: nothing is written. The first stored label or tag for a key wins. */
export async function completeStep(i: {
  stepId: string; leaseToken: string; output: unknown; usage: unknown; modelServed: string; requestHash: string; labels?: LabelRow[]; tags?: TagRow[]
}): Promise<boolean> {
  const qs = [
    db.execute(sql`UPDATE "social_listening_paid_steps" SET "status" = 'done', "output" = ${JSON.stringify(i.output)}::jsonb, "usage" = ${JSON.stringify(i.usage)}::jsonb,
      "model_served" = ${i.modelServed}, "request_hash" = ${i.requestHash}, "error" = NULL, "updated_at" = now()
      WHERE "id" = ${i.stepId} AND "lease_token" = ${i.leaseToken} AND "status" = 'running' RETURNING "id"`),
    ...chunks(i.labels ?? []).map((ls) => db.execute(sql`INSERT INTO "social_listening_paid_labels" ("client_id","interaction_id","text_hash","model","prompt_version","sentiment","ambiguous")
      SELECT v.* FROM (VALUES ${list(ls.map((l) => sql`(${l.clientId}::uuid, ${l.interactionId}, ${l.textHash}, ${l.model}, ${l.promptVersion}::int, ${l.sentiment}, ${l.ambiguous}::boolean)`))})
        AS v("client_id","interaction_id","text_hash","model","prompt_version","sentiment","ambiguous")
      WHERE ${holds(i.stepId, i.leaseToken)} ON CONFLICT DO NOTHING`)),
    ...chunks(i.tags ?? []).map((ts) => db.execute(sql`INSERT INTO "social_listening_paid_tags" ("client_id","interaction_id","text_hash","model","prompt_version","sentiment","theme_list_hash","theme")
      SELECT v.* FROM (VALUES ${list(ts.map((t) => sql`(${t.clientId}::uuid, ${t.interactionId}, ${t.textHash}, ${t.model}, ${t.promptVersion}::int, ${t.sentiment}, ${t.themeListHash}, ${t.theme}::text)`))})
        AS v("client_id","interaction_id","text_hash","model","prompt_version","sentiment","theme_list_hash","theme")
      WHERE ${holds(i.stepId, i.leaseToken)} ON CONFLICT DO NOTHING`)),
  ]
  const [first] = await db.batch(qs as [typeof qs[number], ...typeof qs])
  return rowsOf(first).length > 0
}

/** Gives a claimed step back to wait until `notBefore` (a passing error, spec 7.6). False when the lease was taken back. */
export async function retryStepLater(stepId: string, leaseToken: string, notBefore: Date, code: PaidErrorCode): Promise<boolean> {
  const res = await db.execute(sql`UPDATE "social_listening_paid_steps" SET "status" = 'pending', "not_before" = ${notBefore.toISOString()}::timestamptz,
    "lease_token" = NULL, "lease_until" = NULL, "error" = ${code}, "updated_at" = now()
    WHERE "id" = ${stepId} AND "lease_token" = ${leaseToken} AND "status" = 'running' RETURNING "id"`)
  return rowsOf(res).length > 0
}

/** Fails a running run and every unfinished step of it, in one statement. */
export async function failRun(runId: string, code: PaidErrorCode): Promise<void> {
  await db.execute(sql`WITH r AS (
      UPDATE "social_listening_paid_runs" SET "status" = 'failed', "error" = ${code}, "updated_at" = now() WHERE "id" = ${runId} AND "status" = 'running' RETURNING "id"
    ) UPDATE "social_listening_paid_steps" SET "status" = 'failed', "error" = ${code}, "updated_at" = now()
      WHERE "run_id" IN (SELECT "id" FROM r) AND "status" IN ('pending', 'running')`)
}

/** Fails every running run with no progress for `minutes` (from the later of its newest step change and its creation),
 *  with its unfinished steps. Returns how many runs. */
export async function markStalled(minutes = 90): Promise<number> {
  const res = await db.execute(sql`WITH stale AS (
      UPDATE "social_listening_paid_runs" r SET "status" = 'failed', "error" = 'stalled', "updated_at" = now()
      WHERE r."status" = 'running' AND GREATEST(r."created_at", COALESCE((SELECT MAX(s."updated_at") FROM "social_listening_paid_steps" s WHERE s."run_id" = r."id"), r."created_at"))
        < now() - make_interval(mins => ${minutes})
      RETURNING r."id"
    ), f AS (
      UPDATE "social_listening_paid_steps" SET "status" = 'failed', "error" = 'stalled', "updated_at" = now()
      WHERE "run_id" IN (SELECT "id" FROM stale) AND "status" IN ('pending', 'running') RETURNING 1
    ) SELECT count(*)::int AS n FROM stale`)
  const n = Number(rowsOf<{ n: number }>(res)[0]?.n ?? 0)
  return n
}

const keyOf = (interactionId: string, textHash: string) => `${interactionId} ${textHash}`

/** Stored labels for these comments under this model and prompt version, keyed "interactionId textHash". */
export async function storedLabels(clientId: string, model: string, promptVersion: number, items: { interactionId: string; textHash: string }[]): Promise<Map<string, { sentiment: PaidSentiment; ambiguous: boolean }>> {
  const out = new Map<string, { sentiment: PaidSentiment; ambiguous: boolean }>()
  const want = new Set(items.map((x) => keyOf(x.interactionId, x.textHash)))
  for (const part of chunks([...new Set(items.map((x) => x.interactionId))], 1000)) {
    const res = await db.execute(sql`SELECT "interaction_id", "text_hash", "sentiment", "ambiguous" FROM "social_listening_paid_labels"
      WHERE "client_id" = ${clientId} AND "model" = ${model} AND "prompt_version" = ${promptVersion} AND "interaction_id" IN (${list(part.map((x) => sql`${x}`))})`)
    for (const r of rowsOf<{ interaction_id: string; text_hash: string; sentiment: PaidSentiment; ambiguous: boolean }>(res)) {
      const k = keyOf(r.interaction_id, r.text_hash)
      if (want.has(k)) out.set(k, { sentiment: r.sentiment, ambiguous: r.ambiguous })
    }
  }
  return out
}

/** Stored tags for these comments under this model, prompt version, sentiment and theme list. */
export async function storedTags(clientId: string, model: string, promptVersion: number, sentiment: PaidSentiment, themeListHash: string, items: { interactionId: string; textHash: string }[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  const want = new Set(items.map((x) => keyOf(x.interactionId, x.textHash)))
  for (const part of chunks([...new Set(items.map((x) => x.interactionId))], 1000)) {
    const res = await db.execute(sql`SELECT "interaction_id", "text_hash", "theme" FROM "social_listening_paid_tags"
      WHERE "client_id" = ${clientId} AND "model" = ${model} AND "prompt_version" = ${promptVersion} AND "sentiment" = ${sentiment}
        AND "theme_list_hash" = ${themeListHash} AND "interaction_id" IN (${list(part.map((x) => sql`${x}`))})`)
    for (const r of rowsOf<{ interaction_id: string; text_hash: string; theme: string | null }>(res)) {
      const k = keyOf(r.interaction_id, r.text_hash)
      if (want.has(k)) out.set(k, r.theme)
    }
  }
  return out
}

export type RunComment = PaidComment & { sentiment: PaidSentiment | null; ambiguous: boolean | null; theme: string | null }

/** A run's comments in cid order (steps, the finish step and the staff CSV only; never a client page). */
export async function runComments(runId: string): Promise<RunComment[]> {
  const rows = await db.select().from(socialListeningPaidComments).where(eq(socialListeningPaidComments.runId, runId)).orderBy(asc(socialListeningPaidComments.cid))
  return rows.map((r) => ({
    cid: r.cid, interactionId: r.interactionId, commentAt: r.commentAt.toISOString(), text: r.text, textHash: r.textHash, cut: r.cut,
    sentiment: (r.sentiment as PaidSentiment | null) ?? null, ambiguous: r.ambiguous ?? null, theme: r.theme ?? null,
  }))
}

/** Some of a run's comments, in cid order. */
export async function commentsByCids(runId: string, cids: number[]): Promise<RunComment[]> {
  if (!cids.length) return []
  const rows = await db.select().from(socialListeningPaidComments)
    .where(and(eq(socialListeningPaidComments.runId, runId), inArray(socialListeningPaidComments.cid, cids))).orderBy(asc(socialListeningPaidComments.cid))
  return rows.map((r) => ({
    cid: r.cid, interactionId: r.interactionId, commentAt: r.commentAt.toISOString(), text: r.text, textHash: r.textHash, cut: r.cut,
    sentiment: (r.sentiment as PaidSentiment | null) ?? null, ambiguous: r.ambiguous ?? null, theme: r.theme ?? null,
  }))
}

/** Stores a step's request hash on its first build (spec 7.1), under the caller's lease. */
export async function setRequestHash(stepId: string, leaseToken: string, hash: string): Promise<void> {
  await db.execute(sql`UPDATE "social_listening_paid_steps" SET "request_hash" = ${hash} WHERE "id" = ${stepId} AND "lease_token" = ${leaseToken} AND "status" = 'running' AND "request_hash" IS NULL`)
}

/** Closes a step that was split in two: done, size 0 so the status bar counts its comments once (in the halves). */
export async function markSplit(stepId: string, leaseToken: string): Promise<boolean> {
  const res = await db.execute(sql`UPDATE "social_listening_paid_steps" SET "status" = 'done', "size" = 0, "output" = '{"split":true}'::jsonb, "updated_at" = now()
    WHERE "id" = ${stepId} AND "lease_token" = ${leaseToken} AND "status" = 'running' RETURNING "id"`)
  return rowsOf(res).length > 0
}

/** Stores last month's figures the takeaways are written against (phase 5), so the tiles later use the same ones. */
export async function setRunPrevious(runId: string, previous: unknown): Promise<void> {
  await db.execute(sql`UPDATE "social_listening_paid_runs" SET "previous" = ${JSON.stringify(previous)}::jsonb, "updated_at" = now() WHERE "id" = ${runId}`)
}

/** Freezes the month's theme lists on the run (D19). */
export async function setThemeLists(runId: string, lists: unknown): Promise<void> {
  await db.execute(sql`UPDATE "social_listening_paid_runs" SET "theme_lists" = ${JSON.stringify(lists)}::jsonb, "updated_at" = now() WHERE "id" = ${runId}`)
}

/** The theme lists of the month's newest run that got as far as themes, or null (D19). */
export async function latestThemeLists(clientId: string, month: string): Promise<unknown | null> {
  const res = await db.execute(sql`SELECT "theme_lists" FROM "social_listening_paid_runs" WHERE "client_id" = ${clientId} AND "month" = ${`${month}-01`}
    AND "theme_lists" IS NOT NULL ORDER BY "created_at" DESC LIMIT 1`)
  return rowsOf<{ theme_lists: unknown }>(res)[0]?.theme_lists ?? null
}

/** Last month for the tiles and takeaways (spec 6): its approved run's counts, else its paid history row, else null. */
export async function previousFor(clientId: string, month: string): Promise<
  { kind: 'run'; counts: { n: number; pos: number; neu: number; neg: number } } | { kind: 'history'; n: number | null; pos: number; neu: number; neg: number } | null
> {
  const [y, m] = month.split('-').map(Number)
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10)
  const run = rowsOf<{ n: number; pos: number; neu: number; neg: number }>(await db.execute(sql`SELECT "n", "pos", "neu", "neg" FROM "social_listening_paid_runs"
    WHERE "client_id" = ${clientId} AND "month" = ${prev} AND "approved" AND "status" = 'ready' LIMIT 1`))[0]
  if (run) return { kind: 'run', counts: { n: Number(run.n), pos: Number(run.pos), neu: Number(run.neu), neg: Number(run.neg) } }
  const h = rowsOf<{ results: number | null; pos: number; neu: number; neg: number }>(await db.execute(sql`SELECT "results", "pos", "neu", "neg" FROM "social_listening_history"
    WHERE "client_id" = ${clientId} AND "month" = ${prev} AND "topic" = 'paid' LIMIT 1`))[0]
  if (h) return { kind: 'history', n: h.results === null ? null : Number(h.results), pos: Number(h.pos), neu: Number(h.neu), neg: Number(h.neg) }
  return null
}

/** The client's socialListening setting as stored (the worker parses it). */
export async function clientSocialListening(clientId: string): Promise<unknown> {
  const res = await db.execute(sql`SELECT "dash_social_config" FROM "clients" WHERE "id" = ${clientId}`)
  return (rowsOf<{ dash_social_config: { socialListening?: unknown } | null }>(res)[0]?.dash_social_config ?? null)?.socialListening
}

/** Every running run, oldest first (the cron pass). */
export async function runningRunIds(): Promise<string[]> {
  const res = await db.execute(sql`SELECT "id" FROM "social_listening_paid_runs" WHERE "status" = 'running' ORDER BY "created_at" LIMIT 50`)
  return rowsOf<{ id: string }>(res).map((r) => r.id)
}

export type RunStep = { id: string; phase: number; seq: number; kind: StepKind; sentiment: PaidSentiment | null; size: number; status: string; attempts: number
  notBefore: Date; input: unknown; output: unknown; usage: unknown; error: string | null; updatedAt: Date }

export async function runSteps(runId: string): Promise<RunStep[]> {
  const rows = await db.select().from(socialListeningPaidSteps).where(eq(socialListeningPaidSteps.runId, runId)).orderBy(asc(socialListeningPaidSteps.phase), asc(socialListeningPaidSteps.seq))
  return rows.map((r) => ({ id: r.id, phase: r.phase, seq: r.seq, kind: r.kind as StepKind, sentiment: (r.sentiment as PaidSentiment | null) ?? null, size: r.size,
    status: r.status, attempts: r.attempts, notBefore: r.notBefore, input: r.input, output: r.output, usage: r.usage, error: r.error, updatedAt: r.updatedAt }))
}

export async function runRow(runId: string): Promise<SocialListeningPaidRunRow | null> {
  const [r] = await db.select().from(socialListeningPaidRuns).where(eq(socialListeningPaidRuns.id, runId)).limit(1)
  return r ?? null
}

/** The month's newest run and its approved run (either may be null), for the page. Never comment text. */
export async function runsForMonth(clientId: string, month: string): Promise<{ latest: SocialListeningPaidRunRow | null; approved: SocialListeningPaidRunRow | null }> {
  const rows = await db.select().from(socialListeningPaidRuns)
    .where(and(eq(socialListeningPaidRuns.clientId, clientId), eq(socialListeningPaidRuns.month, `${month}-01`)))
    .orderBy(desc(socialListeningPaidRuns.createdAt)).limit(1)
  const [approved] = await db.select().from(socialListeningPaidRuns)
    .where(and(eq(socialListeningPaidRuns.clientId, clientId), eq(socialListeningPaidRuns.month, `${month}-01`), eq(socialListeningPaidRuns.approved, true))).limit(1)
  return { latest: rows[0] ?? null, approved: approved ?? null }
}

export type RunsForMonth = Awaited<ReturnType<typeof runsForMonth>>

/** Which run drafted each of these commentary rows (D13); rows with no link are absent. */
export async function boxRunLinks(commentaryIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const part of chunks(commentaryIds, 1000)) {
    const res = await db.execute(sql`SELECT "commentary_id", "run_id" FROM "social_listening_paid_box_runs" WHERE "commentary_id" IN (${list(part.map((x) => sql`${x}::uuid`))})`)
    for (const r of rowsOf<{ commentary_id: string; run_id: string }>(res)) out.set(r.commentary_id, r.run_id)
  }
  return out
}

export type Draft = { viewKey: string; bodyHtml: string; periodStart: string; periodEnd: string }

/** The finish step (spec 7.2): fills the comments' results, writes the drafts and their run links only while the run is
 *  running, sets the run ready with its numbers, and the step done, in one batch. Run twice, the drafts are written once;
 *  a failed run never turns ready. True when this call set the run ready. */
export async function finishRun(i: {
  runId: string; stepId: string; leaseToken: string; clientId: string; createdBy: string
  counts: { n: number; pos: number; neu: number; neg: number }; firstAt: string | null; lastAt: string | null
  themes: unknown; themeLists: unknown; usage: RunUsage
  comments: { cid: number; sentiment: PaidSentiment; ambiguous: boolean; theme: string | null }[]
  drafts: Draft[]
}): Promise<boolean> {
  const running = sql`EXISTS (SELECT 1 FROM "social_listening_paid_runs" WHERE "id" = ${i.runId} AND "status" = 'running')`
  const drafts = i.drafts.map((d) => ({ ...d, id: randomUUID() }))
  const qs = [
    ...chunks(i.comments).map((cs) => db.execute(sql`UPDATE "social_listening_paid_comments" c SET "sentiment" = v."sentiment", "ambiguous" = v."ambiguous", "theme" = v."theme"
      FROM (VALUES ${list(cs.map((c) => sql`(${c.cid}::int, ${c.sentiment}, ${c.ambiguous}::boolean, ${c.theme}::text)`))}) AS v("cid","sentiment","ambiguous","theme")
      WHERE c."run_id" = ${i.runId} AND c."cid" = v."cid" AND ${running}`)),
    ...drafts.flatMap((d) => [
      db.execute(sql`INSERT INTO "report_commentary" ("id","client_id","view_key","body_html","period_start","period_end","status","created_by","updated_by")
        SELECT ${d.id}::uuid, ${i.clientId}::uuid, ${d.viewKey}, ${d.bodyHtml}, ${d.periodStart}::date, ${d.periodEnd}::date, 'draft', ${i.createdBy}, ${i.createdBy} WHERE ${running}`),
      db.execute(sql`INSERT INTO "social_listening_paid_box_runs" ("commentary_id","run_id")
        SELECT ${d.id}::uuid, ${i.runId}::uuid WHERE EXISTS (SELECT 1 FROM "report_commentary" WHERE "id" = ${d.id})`),
    ]),
    db.execute(sql`UPDATE "social_listening_paid_runs" SET "status" = 'ready', "n" = ${i.counts.n}, "pos" = ${i.counts.pos}, "neu" = ${i.counts.neu}, "neg" = ${i.counts.neg},
      "first_comment_at" = ${i.firstAt}::timestamptz, "last_comment_at" = ${i.lastAt}::timestamptz, "themes" = ${JSON.stringify(i.themes)}::jsonb,
      "theme_lists" = ${JSON.stringify(i.themeLists)}::jsonb, "usage" = ${JSON.stringify(i.usage)}::jsonb, "updated_at" = now()
      WHERE "id" = ${i.runId} AND "status" = 'running' RETURNING "id"`),
    db.execute(sql`UPDATE "social_listening_paid_steps" SET "status" = 'done', "updated_at" = now()
      WHERE "id" = ${i.stepId} AND "lease_token" = ${i.leaseToken} AND "status" = 'running'`),
  ]
  const res = await db.batch(qs as [typeof qs[number], ...typeof qs])
  const ready = rowsOf(res[res.length - 2]).length > 0
  return ready
}

/** Whether any client has the Paid Ads Sentiment setting (a socialListening.paidSheet object). Reads only the clients table,
 *  which every database has, so the cron can stop before the job tables on a database without migration 0033 (Paul, #575). */
export async function paidClientExists(): Promise<boolean> {
  const res = await db.execute(sql`SELECT 1 AS "x" FROM "clients"
    WHERE jsonb_typeof("dash_social_config" #> '{socialListening,paidSheet}') = 'object' LIMIT 1`)
  return rowsOf(res).length > 0
}

/** The run link of a forked commentary row (D13): editing an approved model-drafted entry forks a new draft
 *  (lib/commentary/mutations.ts planCommentaryWrite), and the fork keeps its run. Copies nothing for an unlinked row. A
 *  query, so saveCommentary runs it in the same batch as its insert. */
export function copyPaidBoxRunLinkQuery(fromCommentaryId: string, toCommentaryId: string) {
  return db.execute(sql`INSERT INTO "social_listening_paid_box_runs" ("commentary_id","run_id")
    SELECT ${toCommentaryId}::uuid, "run_id" FROM "social_listening_paid_box_runs" WHERE "commentary_id" = ${fromCommentaryId}
    ON CONFLICT DO NOTHING`)
}

export async function copyPaidBoxRunLink(fromCommentaryId: string, toCommentaryId: string): Promise<void> {
  await copyPaidBoxRunLinkQuery(fromCommentaryId, toCommentaryId)
}

/** Approves a ready run of this client: clears the month's other approved runs first, then sets this one, in one batch
 *  (a partial unique index is checked row by row, as approvePost in social-listening/store.ts). */
export async function approveRun(clientId: string, runId: string, by: string): Promise<'ok' | 'not-ready' | 'conflict'> {
  let res: unknown[]
  try {
    res = await db.batch([
    db.execute(sql`UPDATE "social_listening_paid_runs" SET "approved" = false, "approved_by" = NULL, "approved_at" = NULL, "updated_at" = now()
      WHERE "client_id" = ${clientId} AND "approved" AND "id" <> ${runId}
        AND "month" = (SELECT "month" FROM "social_listening_paid_runs" WHERE "id" = ${runId} AND "client_id" = ${clientId} AND "status" = 'ready')`),
    db.execute(sql`UPDATE "social_listening_paid_runs" SET "approved" = true, "approved_by" = ${by}, "approved_at" = now(), "updated_at" = now()
      WHERE "id" = ${runId} AND "client_id" = ${clientId} AND "status" = 'ready' RETURNING "id"`),
    ])
  } catch (e) {
    // Two approvers at once: the second transaction meets the one-approved index.
    if (isConstraintViolation(e, 'sl_paid_runs_one_approved')) return 'conflict'
    throw e
  }
  const ok = rowsOf(res[1]).length > 0
  return ok ? 'ok' : 'not-ready'
}

/** Revokes a run's approval: the month then has no approved run and a client loses the Paid pill (E10). */
export async function revokeRun(clientId: string, runId: string): Promise<boolean> {
  const res = await db.execute(sql`UPDATE "social_listening_paid_runs" SET "approved" = false, "approved_by" = NULL, "approved_at" = NULL, "updated_at" = now()
    WHERE "id" = ${runId} AND "client_id" = ${clientId} AND "approved" RETURNING "id"`)
  const ok = rowsOf(res).length > 0
  return ok
}
