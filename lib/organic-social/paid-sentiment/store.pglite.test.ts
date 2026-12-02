// @vitest-environment node
// The job store's SQL against a real Postgres engine (PGlite, in memory), with migrations 0030 to 0032 and 0034 applied (0033 is the Technical Audit's, #534). PGlite is one
// connection and runs a batch's statements in order without neon's transaction, so the two-pass claim race is proven
// once on the dev database instead (plan Task 15); here each statement's logic is proven.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import type { StepInput } from './store'

vi.mock('next/cache', () => ({ updateTag: vi.fn() }))
const h = vi.hoisted(() => ({ db: null as unknown as Record<string, unknown> }))
vi.mock('@/lib/db/client', () => ({
  db: new Proxy({}, {
    get: (_t, k) => {
      if (k === 'batch') return async (qs: PromiseLike<unknown>[]) => { const out: unknown[] = []; for (const q of qs) out.push(await q); return out }
      const v = h.db[k as string]
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(h.db) : v
    },
  }),
}))

type Store = typeof import('./store')
let store: Store
let pg: PGlite
const CLIENT = '11111111-1111-4111-8111-111111111111'
const BASE = { clientId: CLIENT, createdBy: 'staff@avenuez.com', model: 'gpt-6.2-sol', promptVersion: 1, tabsRead: ['2026-11'] }
const comment = (cid: number) => ({ cid, interactionId: `i${cid}`, commentAt: '2026-11-03T10:00:00Z', text: `Made-up comment ${cid}`, textHash: `h${cid}`, cut: false })
const labelStep = (seq: number, cids: number[]): StepInput => ({ phase: 1, seq, kind: 'label', sentiment: null, size: cids.length, input: { cids } })

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`CREATE TYPE "commentary_status" AS ENUM ('draft', 'approved');
    CREATE TABLE "clients" ("id" uuid PRIMARY KEY, "slug" text NOT NULL DEFAULT 'a-client', "dash_social_config" jsonb, "hidden_reports" text[] NOT NULL DEFAULT '{}', "enabled_reports" text[] NOT NULL DEFAULT '{organic-social}');
    CREATE TABLE "report_commentary" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "client_id" uuid NOT NULL, "view_key" text NOT NULL, "body_html" text NOT NULL,
      "period_start" date NOT NULL, "period_end" date NOT NULL, "status" "commentary_status" NOT NULL DEFAULT 'draft', "created_by" text NOT NULL, "updated_by" text NOT NULL);`)
  const dir = join(process.cwd(), 'drizzle')
  for (const prefix of ['0030_', '0031_', '0032_', '0034_']) {
    const sql = readFileSync(join(dir, readdirSync(dir).find((f) => f.startsWith(prefix))!), 'utf8')
    for (const s of sql.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)) await pg.exec(s)
  }
  const schema = await import('@/lib/db/schema')
  h.db = drizzle(pg, { schema }) as unknown as Record<string, unknown>
  store = await import('./store')
})

beforeEach(async () => {
  await pg.exec(`TRUNCATE "social_listening_paid_runs", "social_listening_paid_labels", "social_listening_paid_tags", "report_commentary", "clients" CASCADE;
    INSERT INTO "clients" ("id") VALUES ('${CLIENT}');`)
})

async function newRun(month = '2026-11', steps: StepInput[] = [labelStep(1, [1, 2]), labelStep(2, [3])]) {
  const r = await store.createRun({ ...BASE, month, comments: [1, 2, 3].map(comment), phase1: steps })
  if (!('runId' in r)) throw new Error('conflict')
  return r.runId
}

describe('paidClientExists (the cron guard; Paul, #575)', () => {
  test('false with no client on the Paid setting, a JSON null or a socialListening with no paidSheet; true once one has it', async () => {
    expect(await store.paidClientExists()).toBe(false)
    await pg.exec(`UPDATE "clients" SET "dash_social_config" = '{"socialListening":{"brandTopic":"x"}}'::jsonb`)
    expect(await store.paidClientExists()).toBe(false)
    await pg.exec(`UPDATE "clients" SET "dash_social_config" = '{"socialListening":{"paidSheet":null}}'::jsonb`)
    expect(await store.paidClientExists()).toBe(false)
    await pg.exec(`UPDATE "clients" SET "dash_social_config" = '{"socialListening":{"paidSheet":{"sheetId":"made-up","brandName":"A Brand","definitions":"senior-care"}}}'::jsonb`)
    expect(await store.paidClientExists()).toBe(true)
  })
})

describe('createRun', () => {
  test('writes the run, its comments in order and its phase 1 steps; a second running run for the month conflicts', async () => {
    const id = await newRun()
    expect((await store.runComments(id)).map((c) => c.cid)).toEqual([1, 2, 3])
    expect((await store.runSteps(id)).map((s) => [s.phase, s.seq, s.status])).toEqual([[1, 1, 'pending'], [1, 2, 'pending']])
    expect(await store.createRun({ ...BASE, month: '2026-11', comments: [comment(1)], phase1: [] })).toEqual({ conflict: true })
  })
})

describe('claimSteps', () => {
  test('claims the lowest unfinished phase only, at most the limit, and counts an attempt', async () => {
    const id = await newRun()
    await store.createPhaseSteps(id, [{ phase: 2, seq: 1, kind: 'propose', sentiment: 'positive', size: 2, input: {} }])
    const got = await store.claimSteps({ runId: id, limit: 1 })
    expect(got.map((s) => [s.phase, s.seq, s.attempts])).toEqual([[1, 1, 1]])
    expect(got[0]).toMatchObject({ clientId: CLIENT, month: '2026-11', createdBy: 'staff@avenuez.com' })
  })

  test('a run with a step under a live lease is left alone by a second pass', async () => {
    const id = await newRun()
    expect(await store.claimSteps({ runId: id, limit: 1 })).toHaveLength(1)
    expect(await store.claimSteps({ runId: id, limit: 8 })).toHaveLength(0)
  })

  test('an expired lease is taken back as a new attempt, and not_before ahead is skipped', async () => {
    const id = await newRun()
    const [first] = await store.claimSteps({ runId: id, limit: 1 })
    await pg.exec(`UPDATE "social_listening_paid_steps" SET "lease_until" = now() - interval '1 second' WHERE "id" = '${first.id}';
      UPDATE "social_listening_paid_steps" SET "not_before" = now() + interval '1 hour' WHERE "seq" = 2;`)
    const again = await store.claimSteps({ runId: id, limit: 8 })
    expect(again.map((s) => [s.seq, s.attempts])).toEqual([[1, 2]])
    expect(again[0].leaseToken).not.toBe(first.leaseToken)
  })

  test('a failed run is never claimed', async () => {
    const id = await newRun()
    await store.failRun(id, 'openai-billing')
    expect(await store.claimSteps({ runId: null, limit: 8 })).toHaveLength(0)
    expect((await store.runSteps(id)).every((s) => s.status === 'failed')).toBe(true)
    expect((await store.runRow(id))?.error).toBe('openai-billing')
  })
})

describe('completeStep and the stores', () => {
  const label = (iid: string, sentiment: string) => ({ clientId: CLIENT, interactionId: iid, textHash: `h-${iid}`, model: 'gpt-6.2-sol', promptVersion: 1, sentiment: sentiment as 'positive', ambiguous: false })

  test('a writer whose lease was taken writes nothing', async () => {
    const id = await newRun()
    const [s] = await store.claimSteps({ runId: id, limit: 1 })
    const stale = { stepId: s.id, leaseToken: '00000000-0000-4000-8000-000000000000', output: {}, usage: null, modelServed: 'gpt-6.2-sol', requestHash: 'r', labels: [label('i1', 'positive')] }
    expect(await store.completeStep(stale)).toBe(false)
    expect((await store.storedLabels(CLIENT, 'gpt-6.2-sol', 1, [{ interactionId: 'i1', textHash: 'h-i1' }])).size).toBe(0)
    expect(await store.completeStep({ ...stale, leaseToken: s.leaseToken })).toBe(true)
    expect(await store.storedLabels(CLIENT, 'gpt-6.2-sol', 1, [{ interactionId: 'i1', textHash: 'h-i1' }])).toEqual(new Map([['i1 h-i1', { sentiment: 'positive', ambiguous: false }]]))
  })

  test('the first stored label for a key wins', async () => {
    const id = await newRun()
    const [a, b] = await store.claimSteps({ runId: id, limit: 2 })
    await store.completeStep({ stepId: a.id, leaseToken: a.leaseToken, output: {}, usage: null, modelServed: 'm', requestHash: 'r', labels: [label('i1', 'positive')] })
    await store.completeStep({ stepId: b.id, leaseToken: b.leaseToken, output: {}, usage: null, modelServed: 'm', requestHash: 'r', labels: [label('i1', 'negative')] })
    expect((await store.storedLabels(CLIENT, 'gpt-6.2-sol', 1, [{ interactionId: 'i1', textHash: 'h-i1' }])).get('i1 h-i1')?.sentiment).toBe('positive')
  })

  test('tags are stored per sentiment and list', async () => {
    const id = await newRun()
    const [a] = await store.claimSteps({ runId: id, limit: 1 })
    const tag = { clientId: CLIENT, interactionId: 'i1', textHash: 'h1', model: 'gpt-6.2-sol', promptVersion: 1, sentiment: 'negative' as const, themeListHash: 'L1', theme: 'cost' }
    await store.completeStep({ stepId: a.id, leaseToken: a.leaseToken, output: {}, usage: null, modelServed: 'm', requestHash: 'r', tags: [tag, { ...tag, interactionId: 'i2', theme: null }] })
    const got = await store.storedTags(CLIENT, 'gpt-6.2-sol', 1, 'negative', 'L1', [{ interactionId: 'i1', textHash: 'h1' }, { interactionId: 'i2', textHash: 'h1' }])
    expect(got).toEqual(new Map([['i1 h1', 'cost'], ['i2 h1', null]]))
    expect((await store.storedTags(CLIENT, 'gpt-6.2-sol', 1, 'positive', 'L1', [{ interactionId: 'i1', textHash: 'h1' }])).size).toBe(0)
  })

  test('retryStepLater puts the step back with a wait', async () => {
    const id = await newRun()
    const [s] = await store.claimSteps({ runId: id, limit: 1 })
    await store.retryStepLater(s.id, s.leaseToken, new Date(Date.now() + 60_000), 'openai-unavailable')
    const row = (await store.runSteps(id)).find((x) => x.id === s.id)!
    expect(row).toMatchObject({ status: 'pending', error: 'openai-unavailable' })
    expect(await store.claimSteps({ runId: id, limit: 8 })).toHaveLength(1) // the other step
  })
})

describe('phases', () => {
  test('creating a phase twice makes one set', async () => {
    const id = await newRun()
    const steps = [{ phase: 2, seq: 1, kind: 'propose' as const, sentiment: 'positive' as const, size: 2, input: {} }]
    await store.createPhaseSteps(id, steps)
    await store.createPhaseSteps(id, steps)
    expect((await store.runSteps(id)).filter((s) => s.phase === 2)).toHaveLength(1)
  })
})

describe('finishRun', () => {
  const finish = (id: string, stepId: string, leaseToken: string) => store.finishRun({
    runId: id, stepId, leaseToken, clientId: CLIENT, createdBy: 'staff@avenuez.com',
    counts: { n: 3, pos: 1, neu: 1, neg: 1 }, firstAt: '2026-11-03T10:00:00Z', lastAt: '2026-11-03T10:00:00Z',
    themes: {}, themeLists: {}, usage: { input: 1, cached: 0, output: 1, reasoning: 0, costUsd: 0.01 },
    comments: [{ cid: 1, sentiment: 'positive', ambiguous: false, theme: 'a' }],
    drafts: [{ viewKey: 'organic-social:social-listening:p-takeaways', bodyHtml: '<p>x</p>', periodStart: '2026-11-01', periodEnd: '2026-11-30' }],
  })

  test('sets the run ready with its counts, writes the drafts and run links once, even when run twice', async () => {
    const id = await newRun('2026-11', [{ phase: 6, seq: 1, kind: 'finish', sentiment: null, size: 0, input: {} }])
    const [s] = await store.claimSteps({ runId: id, limit: 1 })
    expect(await finish(id, s.id, s.leaseToken)).toBe(true)
    expect(await finish(id, s.id, s.leaseToken)).toBe(false)
    expect((await pg.query('SELECT count(*)::int AS n FROM "report_commentary"')).rows).toEqual([{ n: 1 }])
    expect((await pg.query('SELECT count(*)::int AS n FROM "social_listening_paid_box_runs"')).rows).toEqual([{ n: 1 }])
    expect(await store.runRow(id)).toMatchObject({ status: 'ready', n: 3, pos: 1, neu: 1, neg: 1 })
    expect((await store.runComments(id))[0]).toMatchObject({ sentiment: 'positive', theme: 'a' })
  })

  test('a failed run never turns ready and gets no drafts', async () => {
    const id = await newRun('2026-11', [{ phase: 6, seq: 1, kind: 'finish', sentiment: null, size: 0, input: {} }])
    const [s] = await store.claimSteps({ runId: id, limit: 1 })
    await store.failRun(id, 'stalled')
    expect(await finish(id, s.id, s.leaseToken)).toBe(false)
    expect((await store.runRow(id))?.status).toBe('failed')
    expect((await pg.query('SELECT count(*)::int AS n FROM "report_commentary"')).rows).toEqual([{ n: 0 }])
  })
})

describe('markStalled', () => {
  test('fails a run with no progress for 90 minutes, with its steps, and leaves a younger one', async () => {
    const old = await newRun('2026-10')
    const young = await newRun('2026-11')
    await pg.exec(`UPDATE "social_listening_paid_runs" SET "created_at" = now() - interval '91 minutes' WHERE "id" = '${old}';
      UPDATE "social_listening_paid_steps" SET "updated_at" = now() - interval '91 minutes' WHERE "run_id" = '${old}';
      UPDATE "social_listening_paid_runs" SET "created_at" = now() - interval '89 minutes' WHERE "id" = '${young}';
      UPDATE "social_listening_paid_steps" SET "updated_at" = now() - interval '89 minutes' WHERE "run_id" = '${young}';`)
    expect(await store.markStalled()).toBe(1)
    expect(await store.runRow(old)).toMatchObject({ status: 'failed', error: 'stalled' })
    expect((await store.runSteps(old)).every((s) => s.status === 'failed')).toBe(true)
    expect((await store.runRow(young))?.status).toBe('running')
  })
})

describe('copyPaidBoxRunLink (a fork keeps its run, D13)', () => {
  test('copies the link of a linked row and does nothing for an unlinked one', async () => {
    const id = await newRun('2026-11', [])
    const [linked, fork, plain, plainFork] = ['a', 'b', 'c', 'd'].map((x) => `${x.repeat(8)}-aaaa-4aaa-8aaa-${x.repeat(12)}`)
    await pg.exec(`INSERT INTO "report_commentary" ("id","client_id","view_key","body_html","period_start","period_end","created_by","updated_by") VALUES
      ('${linked}','${CLIENT}','k','<p>x</p>','2026-11-01','2026-11-30','s','s'), ('${fork}','${CLIENT}','k','<p>y</p>','2026-11-01','2026-11-30','s','s'),
      ('${plain}','${CLIENT}','k','<p>x</p>','2026-11-01','2026-11-30','s','s'), ('${plainFork}','${CLIENT}','k','<p>y</p>','2026-11-01','2026-11-30','s','s');
      INSERT INTO "social_listening_paid_box_runs" VALUES ('${linked}', '${id}');`)
    await store.copyPaidBoxRunLink(linked, fork)
    await store.copyPaidBoxRunLink(plain, plainFork)
    const rows = (await pg.query<{ commentary_id: string; run_id: string }>('SELECT * FROM "social_listening_paid_box_runs" ORDER BY "commentary_id"')).rows
    expect(rows).toEqual([{ commentary_id: linked, run_id: id }, { commentary_id: fork, run_id: id }])
  })
})

describe('runsForMonth', () => {
  test('finds the approved run however many newer runs the month has (review 7)', async () => {
    const first = await newRun('2026-11', [])
    await pg.exec(`UPDATE "social_listening_paid_runs" SET "status" = 'ready', "n" = 1, "pos" = 1, "neu" = 0, "neg" = 0, "approved" = true WHERE "id" = '${first}'`)
    for (let i = 0; i < 22; i++) {
      const id = await newRun('2026-11', [])
      await store.failRun(id, 'stalled')
    }
    const got = await store.runsForMonth(CLIENT, '2026-11')
    expect(got.approved?.id).toBe(first)
    expect(got.latest?.id).not.toBe(first)
  })

  test('commentsByCids reads only the cids asked for', async () => {
    const id = await newRun()
    expect((await store.commentsByCids(id, [3, 1])).map((c) => c.cid)).toEqual([1, 3])
    expect(await store.commentsByCids(id, [])).toEqual([])
  })
})

describe('approve and revoke', () => {
  async function readyRun(month: string) {
    const id = await newRun(month, [])
    await pg.exec(`UPDATE "social_listening_paid_runs" SET "status" = 'ready', "n" = 1, "pos" = 1, "neu" = 0, "neg" = 0 WHERE "id" = '${id}'`)
    return id
  }

  test('approving B while A is approved leaves only B, and revoking leaves none', async () => {
    const a = await readyRun('2026-11')
    const b = await readyRun('2026-11')
    expect(await store.approveRun(CLIENT, a, 'boss@avenuez.com')).toBe('ok')
    expect(await store.approveRun(CLIENT, b, 'boss@avenuez.com')).toBe('ok')
    expect((await store.runRow(a))?.approved).toBe(false)
    expect(await store.runRow(b)).toMatchObject({ approved: true, approvedBy: 'boss@avenuez.com' })
    expect((await store.runsForMonth(CLIENT, '2026-11')).approved?.id).toBe(b)
    expect(await store.revokeRun(CLIENT, b)).toBe(true)
    expect((await store.runsForMonth(CLIENT, '2026-11')).approved).toBeNull()
  })

  test('a running run cannot be approved, nor another client\'s', async () => {
    const id = await newRun()
    expect(await store.approveRun(CLIENT, id, 'boss@avenuez.com')).toBe('not-ready')
    const ready = await readyRun('2026-10')
    expect(await store.approveRun('22222222-2222-4222-8222-222222222222', ready, 'boss@avenuez.com')).toBe('not-ready')
  })
})
