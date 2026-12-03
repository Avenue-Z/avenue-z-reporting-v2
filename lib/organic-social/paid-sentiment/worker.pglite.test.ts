// @vitest-environment node
// A whole run through the real store on PGlite, with OpenAI replaced by a fake that answers by rule and honours each job's
// check, so every phase, the stored labels and tags, the retries and the finish are exercised end to end.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import type { PaidComment } from './types'

vi.mock('next/cache', () => ({ updateTag: vi.fn() }))
const h = vi.hoisted(() => ({ db: null as unknown as Record<string, unknown>, calls: [] as string[], fail: null as null | (() => never), noThemes: false }))
vi.mock('@/lib/db/client', () => ({
  db: new Proxy({}, {
    get: (_t, k) => {
      if (k === 'batch') return async (qs: PromiseLike<unknown>[]) => { const out: unknown[] = []; for (const q of qs) out.push(await q); return out }
      const v = h.db[k as string]
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(h.db) : v
    },
  }),
}))
vi.mock('@/lib/openai/chat', async () => {
  const real = await vi.importActual<typeof import('@/lib/openai/chat')>('@/lib/openai/chat')
  return {
    ...real,
    chatJson: vi.fn(async (o: { name: string; user: Record<string, unknown>; check: (v: unknown) => boolean }) => {
      h.calls.push(o.name)
      if (h.fail) h.fail()
      const u = o.user as { comments?: { id: string; text: string }[]; themes?: { theme: string; comments: { id: string }[] }[] | { key: string }[]; shares?: Record<string, number>; changes?: Record<string, number | null> }
      let value: unknown
      const sentimentOf = (t: string) => (/love|thank/i.test(t) ? 'positive' : /expensive|bad/i.test(t) ? 'negative' : 'neutral')
      if (o.name === 'labels') value = { labels: u.comments!.map((c) => ({ id: c.id, sentiment: sentimentOf(c.text), ambiguous: false })) }
      if (o.name === 'themes') value = h.noThemes ? { themes: [] } : { themes: [{ key: 'service', title: 'Help from the advisors' }, { key: 'cost', title: 'The cost of senior care' }] }
      if (o.name === 'tags') value = { tags: u.comments!.map((c) => ({ id: c.id, theme: /expensive|cost/i.test(c.text) ? 'cost' : 'service' })) }
      if (o.name === 'examples') value = { picks: (u.themes as { comments: { id: string }[] }[]).flatMap((t) => t.comments.map((c) => ({ id: c.id, theme: 'x' }))).slice(0, 5) }
      if (o.name === 'takeaways') value = { insights: ['Positive comments praised the advisors.', 'Cost came up in negative comments.'], strategy: ['Answer cost questions plainly.'] }
      if (!o.check(value)) throw new real.CheckFailed({ input: 0, cached: 0, output: 0, reasoning: 0 }, null)
      return { value, modelServed: 'gpt-6.2-sol', requestId: 'req', usage: { input: 1000, cached: 0, output: 100, reasoning: 0 } }
    }),
  }
})

type Store = typeof import('./store')
type Worker = typeof import('./worker')
let store: Store
let worker: Worker
let pg: PGlite
const CLIENT = '11111111-1111-4111-8111-111111111111'
const SETTING = { enabled: true, brandTopic: 'Topic A', paidSheet: { sheetId: 'x'.repeat(30), brandName: 'Acme Care', definitions: 'senior-care' } }

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`CREATE TYPE "commentary_status" AS ENUM ('draft', 'approved');
    CREATE TABLE "clients" ("id" uuid PRIMARY KEY, "slug" text NOT NULL DEFAULT 'a-client', "dash_social_config" jsonb, "hidden_reports" text[] NOT NULL DEFAULT '{}', "enabled_reports" text[] NOT NULL DEFAULT '{organic-social}');
    CREATE TABLE "report_commentary" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "client_id" uuid NOT NULL, "view_key" text NOT NULL, "body_html" text NOT NULL,
      "period_start" date NOT NULL, "period_end" date NOT NULL, "status" "commentary_status" NOT NULL DEFAULT 'draft', "created_by" text NOT NULL, "updated_by" text NOT NULL);`)
  const dir = join(process.cwd(), 'drizzle')
  // 0033 is the Technical Audit's (#534) and the worker needs none of it.
  for (const prefix of ['0030_', '0031_', '0032_', '0034_']) {
    const sql = readFileSync(join(dir, readdirSync(dir).find((f) => f.startsWith(prefix))!), 'utf8')
    for (const s of sql.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)) await pg.exec(s)
  }
  const schema = await import('@/lib/db/schema')
  h.db = drizzle(pg, { schema }) as unknown as Record<string, unknown>
  store = await import('./store')
  worker = await import('./worker')
})

beforeEach(async () => {
  h.calls.length = 0
  h.fail = null
  h.noThemes = false
  await pg.exec(`TRUNCATE "social_listening_paid_runs", "social_listening_paid_labels", "social_listening_paid_tags", "report_commentary", "social_listening_history", "clients" CASCADE;
    INSERT INTO "clients" ("id", "dash_social_config") VALUES ('${CLIENT}', '${JSON.stringify({ socialListening: SETTING })}');`)
})

const WORDS = ['I love the help we got from the advisor here', 'Way too expensive for our family to manage', 'Do you have places near Columbus Ohio please']
const comments = (n: number): PaidComment[] => Array.from({ length: n }, (_, i) => ({
  cid: i + 1, interactionId: `i${i + 1}`, commentAt: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}T15:00:00Z`,
  text: `${WORDS[i % 3]} number ${i + 1}`, textHash: `h${i + 1}`, cut: false,
}))

async function start(n: number) {
  const cs = comments(n)
  const r = await worker.startRun({ clientId: CLIENT, month: '2026-11', createdBy: 'staff@avenuez.com', comments: cs, tabsRead: ['2026-11'], newThemes: false })
  if (!('runId' in r)) throw new Error('conflict')
  return r.runId
}

async function drive(runId: string) {
  for (let i = 0; i < 30; i++) {
    const res = await worker.runPass({ runId, startedAt: Date.now() })
    if (res.status !== 'running') return res
  }
  throw new Error('did not finish')
}

describe('a whole run', () => {
  test('labels, finds and tags themes, picks examples, writes takeaways and finishes ready with every comment counted', async () => {
    const id = await start(230)
    const res = await drive(id)
    expect(res).toMatchObject({ status: 'ready', error: null })
    const run = await store.runRow(id)
    expect((run!.pos ?? 0) + (run!.neu ?? 0) + (run!.neg ?? 0)).toBe(230)
    expect(run!.n).toBe(230)
    expect(h.calls.filter((c) => c === 'labels')).toHaveLength(3)
    expect(h.calls.filter((c) => c === 'takeaways')).toHaveLength(1)
    const drafts = (await pg.query<{ view_key: string; body_html: string }>('SELECT "view_key", "body_html" FROM "report_commentary" ORDER BY "view_key"')).rows
    expect(drafts.map((d) => d.view_key.split(':').at(-1))).toEqual(['p-examples-neg', 'p-examples-neu', 'p-examples-pos', 'p-takeaways', 'p-themes-neg', 'p-themes-neu', 'p-themes-pos'])
    expect(drafts.find((d) => d.view_key.endsWith('p-themes-neg'))!.body_html).toContain('The cost of senior care')
    const themes = run!.themes as Record<string, { key: string; count: number }[]>
    expect(themes.negative[0]).toMatchObject({ key: 'cost' })
    expect((run!.usage as { costUsd: number }).costUsd).toBeGreaterThan(0)
  })

  test('a second run of the same month makes no label or tag calls (D17, D19)', async () => {
    await drive(await start(60))
    h.calls.length = 0
    await drive(await start(60))
    expect(h.calls.filter((c) => c === 'labels' || c === 'tags' || c === 'themes')).toEqual([])
    expect(h.calls).toContain('takeaways')
  })
})

describe('the stored first and last comment (spec D23)', () => {
  const firstLast = async (id: string) => (await pg.query<{ f: string; l: string }>(`SELECT to_char("first_comment_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') f, to_char("last_comment_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') l FROM "social_listening_paid_runs" WHERE "id" = '${id}'`)).rows[0]

  test('an engagement run stores its first and last comment by cid, as before (cids follow time in a real read)', async () => {
    const id = await start(30)
    expect((await drive(id)).status).toBe('ready')
    expect(await firstLast(id)).toEqual({ f: '2026-11-01T15:00:00Z', l: '2026-11-02T15:00:00Z' })
  })

  test('a monthly-list run stores the month first and last day at 12:00 UTC, so the sentence names the whole month', async () => {
    const cs = comments(30).map((c) => ({ ...c, interactionId: `list-${c.textHash}-1`, commentAt: '2026-11-01T12:00:00Z' }))
    const r = await worker.startRun({ clientId: CLIENT, month: '2026-11', createdBy: 'staff@avenuez.com', comments: cs, tabsRead: ['November'], newThemes: false })
    if (!('runId' in r)) throw new Error('conflict')
    expect((await drive(r.runId)).status).toBe('ready')
    expect(await firstLast(r.runId)).toEqual({ f: '2026-11-01T12:00:00Z', l: '2026-11-30T12:00:00Z' })
  })
})

describe('a month with no themes', () => {
  test('zero themes is valid: no tag or example calls, and the run still finishes ready (review 10)', async () => {
    h.noThemes = true
    const res = await drive(await start(30))
    expect(res.status).toBe('ready')
    expect(h.calls.filter((c) => c === 'tags' || c === 'examples')).toEqual([])
  })
})

describe('failures', () => {
  test('a billing error fails the run and its waiting steps at once', async () => {
    const id = await start(30)
    const { OpenAiError } = await import('@/lib/openai/chat')
    h.fail = () => { throw new OpenAiError('openai-billing', 429, null, 'req') }
    const res = await worker.runPass({ runId: id, startedAt: Date.now() })
    expect(res).toMatchObject({ status: 'failed', error: 'openai-billing' })
    expect((await store.runSteps(id)).every((s) => s.status === 'failed')).toBe(true)
  })

  test('OpenAI unavailable waits, then fails the run on the fourth attempt', async () => {
    const id = await start(30)
    const { OpenAiError } = await import('@/lib/openai/chat')
    h.fail = () => { throw new OpenAiError('openai-unavailable', 503, null, 'req') }
    await worker.runPass({ runId: id, startedAt: Date.now() })
    const [step] = await store.runSteps(id)
    expect(step).toMatchObject({ status: 'pending', error: 'openai-unavailable', attempts: 1 })
    expect(step.notBefore.getTime()).toBeGreaterThan(Date.now() + 50_000)
    for (let i = 0; i < 3; i++) {
      await pg.exec(`UPDATE "social_listening_paid_steps" SET "not_before" = now() - interval '1 second' WHERE "run_id" = '${id}' AND "status" = 'pending'`)
      await worker.runPass({ runId: id, startedAt: Date.now() })
    }
    expect(await store.runRow(id)).toMatchObject({ status: 'failed', error: 'openai-unavailable' })
  })

  test('a cut-off label answer splits the step in two with the next free seqs', async () => {
    const id = await start(30)
    const { OpenAiError } = await import('@/lib/openai/chat')
    let once = true
    h.fail = () => { if (once) { once = false; throw new OpenAiError('truncated', 200, null, 'req') } return undefined as never }
    await worker.runPass({ runId: id, startedAt: Date.now() })
    const label = (await store.runSteps(id)).filter((s) => s.phase === 1)
    // The split step keeps size 0, so the status bar counts its comments once, in the halves (review 6).
    expect(label.map((s) => [s.seq, s.size, s.status])).toEqual([[1, 0, 'done'], [2, 15, 'done'], [3, 15, 'done']])
    expect((await drive(id)).status).toBe('ready')
  })

  test('a half that is cut off again fails the run truncated: a step splits once (review 6)', async () => {
    const id = await start(30)
    const { OpenAiError } = await import('@/lib/openai/chat')
    h.fail = () => { throw new OpenAiError('truncated', 200, null, 'req') }
    const res = await worker.runPass({ runId: id, startedAt: Date.now() })
    expect(res).toMatchObject({ status: 'failed', error: 'truncated' })
  })

  test('a step stores its request hash on the first build (review 4)', async () => {
    const id = await start(30)
    const { OpenAiError } = await import('@/lib/openai/chat')
    h.fail = () => { throw new OpenAiError('openai-unavailable', 503, null, 'req') }
    await worker.runPass({ runId: id, startedAt: Date.now() })
    const rows = (await pg.query<{ request_hash: string | null }>(`SELECT "request_hash" FROM "social_listening_paid_steps" WHERE "run_id" = '${id}'`)).rows
    expect(rows[0].request_hash).toMatch(/^[0-9a-f]{64}$/)
  })

  test('a step whose stored request differs from the rebuilt one fails request-changed', async () => {
    const id = await start(30)
    await pg.exec(`UPDATE "social_listening_paid_steps" SET "request_hash" = 'not-this' WHERE "run_id" = '${id}'`)
    const res = await worker.runPass({ runId: id, startedAt: Date.now() })
    expect(res).toMatchObject({ status: 'failed', error: 'request-changed' })
  })

  test('no step is claimed once the pass is past its claim window', async () => {
    const id = await start(30)
    const res = await worker.runPass({ runId: id, startedAt: Date.now() - 101_000 })
    expect(h.calls).toEqual([])
    expect(res.status).toBe('running')
  })
})
