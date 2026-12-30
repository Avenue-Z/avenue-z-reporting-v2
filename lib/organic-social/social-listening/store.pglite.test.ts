// @vitest-environment node
// The store's SQL against a real Postgres engine (PGlite, in memory): the migration 0030 is applied as generated, then
// every read and write in store.ts runs for real. No shared database is touched. `db.batch` (neon-http) runs its
// statements in order here, without neon's single transaction, which the cases below do not depend on.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { sqlState } from './sql-state'

vi.mock('next/cache', () => ({ updateTag: vi.fn() }))
// cached() memoizes through Next's data cache; here every read goes straight to the database.
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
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
const OTHER = '22222222-2222-4222-8222-222222222222'
const exportFor = (month: string, results: number) => ({ version: 1, topic: 'brand', month, results, daily: [], sentiment: { pos: results, neu: 0, neg: 0 }, sentimentByMedia: [], themes: [] }) as never
const bytes = (n: number, fill = 7) => new Uint8Array(n).fill(fill)
const POST = { group: 'social' as const, platform: 'Facebook', author: 'Made-up author', url: 'https://example.com/p/1', engagements: 3, sentiment: 'Positive' as const, note: 'Made-up note', position: 0 }

beforeAll(async () => {
  // Neon's HTTP driver sends and returns bytea as `\x` hex text, which is what the schema's bytea type writes and
  // reads. PGlite's own bytea handling wants a Uint8Array, so oid 17 is set to Neon's text form here.
  pg = new PGlite({ serializers: { 17: (x: unknown) => String(x) }, parsers: { 17: (x: string) => x } })
  await pg.exec(`CREATE TYPE "commentary_status" AS ENUM ('draft', 'approved'); CREATE TABLE "report_commentary" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid()); CREATE TABLE "clients" ("id" uuid PRIMARY KEY, "slug" text NOT NULL DEFAULT 'a-client', "dash_social_config" jsonb, "hidden_reports" text[] NOT NULL DEFAULT '{}', "enabled_reports" text[] NOT NULL DEFAULT '{organic-social}');`)
  const dir = join(process.cwd(), 'drizzle')
  // 0030 creates the tables; 0031 adds the delivered report's media counts and top authors to the history rows (2026-11-24);
  // 0032 adds the month's author and card picks (Unit F); 0034 the Paid Ads Sentiment tables and the history topic `paid` (0033 is the Technical Audit's, #534);
  // 0045 the three tables without brand-owned results (spec 2026-12-29).
  for (const prefix of ['0030_', '0031_', '0032_', '0034_', '0045_']) {
    const sql = readFileSync(join(dir, readdirSync(dir).find((f) => f.startsWith(prefix))!), 'utf8')
    for (const s of sql.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)) await pg.exec(s)
  }
  const schema = await import('@/lib/db/schema')
  h.db = drizzle(pg, { schema }) as unknown as Record<string, unknown>
  store = await import('./store')
})

beforeEach(async () => {
  await pg.exec(`TRUNCATE "social_listening_picks", "social_listening_post_images", "social_listening_posts", "social_listening_uploads", "social_listening_history", "social_listening_trends", "social_listening_unowned_uploads", "social_listening_unowned_trends", "social_listening_unowned_picks", "clients" CASCADE;`)
  await pg.exec(`INSERT INTO "clients" ("id", "slug", "dash_social_config") VALUES ('${CLIENT}', 'a-client', '{"brandId": 1}'), ('${OTHER}', 'other-client', null);`)
})

const upload = (month: string, results: number, beforeOpen: boolean, clientId = CLIENT) =>
  store.insertUpload({ clientId, month, topic: 'brand', data: exportFor(month, results), raw: bytes(10), sha256: 'x', byteSize: 10, beforeOpen, by: 'staff@avenuez.com' })

describe('uploads', () => {
  test('the page read keeps the shown and the presented upload, never the raw file, for this client only', async () => {
    await upload('2026-11', 100, true)
    await new Promise((r) => setTimeout(r, 5))
    await upload('2026-11', 200, true)
    await new Promise((r) => setTimeout(r, 5))
    await upload('2026-11', 300, false)
    await upload('2026-11', 999, true, OTHER)
    const d = await store.getSlMonth(CLIENT, ['2026-11'])
    expect(d.uploads.map((u) => u.data.results).sort()).toEqual([200, 300])
    expect(d.uploads.every((u) => u.month === '2026-11' && !('raw' in u))).toBe(true)
  })

  test('a stored upload refreshes the page once (updateTag db)', async () => {
    const { updateTag } = await import('next/cache')
    vi.mocked(updateTag).mockClear()
    await upload('2026-11', 1, true)
    expect(vi.mocked(updateTag).mock.calls).toEqual([['db']])
  })

  test('the database refuses a month that is not the 1st, and a byte size that does not match the file', async () => {
    await expect(pg.exec(`INSERT INTO "social_listening_uploads" ("client_id","month","topic","data","raw","sha256","byte_size","before_open","uploaded_by")
      VALUES ('${CLIENT}','2026-11-15','brand','{}','\\x00','x',1,true,'s')`)).rejects.toThrow(/month_first/)
    await expect(pg.exec(`INSERT INTO "social_listening_uploads" ("client_id","month","topic","data","raw","sha256","byte_size","before_open","uploaded_by")
      VALUES ('${CLIENT}','2026-11-01','brand','{}','\\x00','x',5,true,'s')`)).rejects.toThrow(/raw_size/)
  })
})

describe('posts', () => {
  test('a fork keeps the screenshots in the order staff added them (#474)', async () => {
    const { id: a } = await store.insertPost({ ...POST, clientId: CLIENT, month: '2026-11', by: 's' })
    for (const fill of [1, 2, 3]) {
      expect(await store.insertImage({ postId: a, bytes: bytes(20, fill), printBytes: bytes(5, fill), width: 10, height: 10, maxImages: 4 })).not.toBeNull()
    }
    // Spread the three in time, so their order cannot come from the ids.
    await pg.exec(`UPDATE "social_listening_post_images" SET "created_at" = CASE "bytes" WHEN '\\x${'01'.repeat(20)}' THEN '2026-11-02T00:00:01Z'::timestamptz
      WHEN '\\x${'02'.repeat(20)}' THEN '2026-11-02T00:00:02Z'::timestamptz ELSE '2026-11-02T00:00:03Z'::timestamptz END WHERE "post_id" = '${a}'`)
    expect(await store.approvePost(a, 'approver')).toBe(true)

    const fork = await store.forkPostDraft(a, POST, 's')
    if (!fork.ok) throw new Error('fork failed')
    const copied = await pg.query<{ t: string }>(`SELECT "created_at"::text AS t FROM "social_listening_post_images" WHERE "post_id" = '${fork.id}' ORDER BY "created_at"`)
    expect(copied.rows.map((r) => r.t)).toEqual(['2026-11-02 00:00:01+00', '2026-11-02 00:00:02+00', '2026-11-02 00:00:03+00'])
    const draft = (await store.getSlMonth(CLIENT, ['2026-11'])).posts.find((p) => p.id === fork.id)!
    const fills = await Promise.all(draft.imageIds.map(async (id) => (await store.findImage(id, false))!.bytes[0]))
    expect(fills).toEqual([1, 2, 3])
  })

  test('approve, fork a draft with copied images, one open draft only, approving the draft hides the old post', async () => {
    const { id: a } = await store.insertPost({ ...POST, clientId: CLIENT, month: '2026-11', by: 's' })
    expect(await store.insertImage({ postId: a, bytes: bytes(20, 1), printBytes: bytes(5, 2), width: 10, height: 10, maxImages: 4 })).not.toBeNull()
    expect(await store.approvePost(a, 'approver')).toBe(true)
    expect(await store.approvePost(a, 'approver')).toBe(false)

    const fork = await store.forkPostDraft(a, { ...POST, note: 'Edited' }, 's')
    if (!fork.ok) throw new Error('fork failed')
    expect(await store.forkPostDraft(a, POST, 's')).toEqual({ ok: false, reason: 'open-draft', draftId: fork.id })

    let d = await store.getSlMonth(CLIENT, ['2026-11'])
    const draft = d.posts.find((p) => p.id === fork.id)!
    const old = d.posts.find((p) => p.id === a)!
    expect(draft.status).toBe('draft')
    expect(draft.replacesId).toBe(a)
    expect(draft.imageIds).toHaveLength(1)
    expect(draft.imageIds[0]).not.toBe(old.imageIds[0])
    expect((await store.findImage(draft.imageIds[0], false))!.bytes).toEqual(bytes(20, 1))
    expect((await store.findImage(draft.imageIds[0], true))!.bytes).toEqual(bytes(5, 2))
    expect((await store.findImage(draft.imageIds[0], false))!.client).toEqual({
      id: CLIENT, slug: 'a-client', dashSocialConfig: { brandId: 1 }, hiddenReports: [], enabledReports: ['organic-social'],
    })
    expect(await store.findImageOwner(draft.imageIds[0])).toEqual({ postId: fork.id, clientId: CLIENT })
    expect(await store.findImageOwner('33333333-3333-4333-8333-333333333333')).toBeUndefined()

    expect(await store.approvePost(fork.id, 'approver')).toBe(true)
    d = await store.getSlMonth(CLIENT, ['2026-11'])
    expect(d.posts.map((p) => p.id)).toEqual([fork.id])
    expect(await store.revokePost(a)).toBe(false)
    expect((await store.findPost(a))!.replacedAt).not.toBeNull()
  })

  test('a deleted draft edit frees the post for a new edit (R2-10); only drafts are deleted', async () => {
    const { id: a } = await store.insertPost({ ...POST, clientId: CLIENT, month: '2026-11', by: 's' })
    await store.approvePost(a, 'approver')
    expect(await store.softDeletePostDraft(a, 's')).toBe(false)
    const first = await store.forkPostDraft(a, POST, 's')
    if (!first.ok) throw new Error('fork failed')
    expect(await store.softDeletePostDraft(first.id, 's')).toBe(true)
    expect((await store.forkPostDraft(a, POST, 's')).ok).toBe(true)
  })

  test('the image cap and the draft rule hold inside the insert; approved images are never deleted in place', async () => {
    const { id } = await store.insertPost({ ...POST, clientId: CLIENT, month: '2026-11', by: 's' })
    const add = () => store.insertImage({ postId: id, bytes: bytes(10), printBytes: bytes(5), width: 1, height: 1, maxImages: 2 })
    const one = await add()
    expect(await add()).not.toBeNull()
    expect(await add()).toBeNull()
    await store.approvePost(id, 'approver')
    expect(await store.insertImage({ postId: id, bytes: bytes(10), printBytes: bytes(5), width: 1, height: 1, maxImages: 4 })).toBeNull()
    expect(await store.deleteImage(one!.id)).toBe(false)
  })

  test('the database refuses an image over 300 KB or a print copy over 60 KB', async () => {
    const { id } = await store.insertPost({ ...POST, clientId: CLIENT, month: '2026-11', by: 's' })
    await expect(store.insertImage({ postId: id, bytes: bytes(307201), printBytes: bytes(5), width: 1, height: 1, maxImages: 4 })).rejects.toThrow()
    await expect(store.insertImage({ postId: id, bytes: bytes(10), printBytes: bytes(61441), width: 1, height: 1, maxImages: 4 })).rejects.toThrow()
  })

  test('the month cap counts approved posts that are not replaced or deleted, for the month asked', async () => {
    const p = () => store.insertPost({ ...POST, clientId: CLIENT, month: '2026-11', by: 's' })
    const { id: a } = await p()
    const { id: b } = await p()
    await p()
    await store.approvePost(a, 'x')
    await store.approvePost(b, 'x')
    const fork = await store.forkPostDraft(b, POST, 's')
    if (fork.ok) await store.approvePost(fork.id, 'x')
    await store.insertPost({ ...POST, clientId: CLIENT, month: '2026-10', by: 's' })
    expect(await store.countApprovedPosts(CLIENT, '2026-11')).toBe(2)
  })

  test('the page read lists only the served month: the latest month asked for', async () => {
    await store.insertPost({ ...POST, clientId: CLIENT, month: '2026-10', by: 's', note: 'October' })
    await store.insertPost({ ...POST, clientId: CLIENT, month: '2026-11', by: 's', note: 'November' })
    const d = await store.getSlMonth(CLIENT, ['2026-01', '2026-10', '2026-11'])
    expect(d.posts.map((p) => p.note)).toEqual(['November'])
  })
})

describe('trends', () => {
  const lists = (theme: string) => ({ emerging: [{ theme, change: '+5%' }], decreasing: [], newThemes: [] })

  test('approved lists stay what clients see while a later draft is edited (R2-11)', async () => {
    await store.saveTrendsDraft({ clientId: CLIENT, month: '2026-11', lists: lists('first'), by: 's' })
    let t = (await store.getSlMonth(CLIENT, ['2026-11'])).trends!
    expect([t.status, t.approved]).toEqual(['draft', null])
    expect(await store.approveTrends({ clientId: CLIENT, month: '2026-11', by: 'a', seen: lists('first') })).toBe(true)
    expect(await store.approveTrends({ clientId: CLIENT, month: '2026-11', by: 'a', seen: lists('first') })).toBe(false)
    await store.saveTrendsDraft({ clientId: CLIENT, month: '2026-11', lists: lists('second'), by: 's' })
    t = (await store.getSlMonth(CLIENT, ['2026-11'])).trends!
    expect(t.status).toBe('draft')
    expect(t.draft.emerging[0].theme).toBe('second')
    expect(t.approved!.emerging[0].theme).toBe('first')
  })

  test('a draft changed since the approver opened the page is never approved unseen', async () => {
    await store.saveTrendsDraft({ clientId: CLIENT, month: '2026-11', lists: lists('newer'), by: 's' })
    expect(await store.approveTrends({ clientId: CLIENT, month: '2026-11', by: 'a', seen: lists('older') })).toBe(false)
    expect((await store.getSlMonth(CLIENT, ['2026-11'])).trends!.approved).toBeNull()
    expect(await store.approveTrends({ clientId: CLIENT, month: '2026-11', by: 'a', seen: lists('newer') })).toBe(true)
  })
})

// Unit D (plan 2026-11-24): migration 0031's two nullable columns on the delivered report rows.
describe('a paid history row (Paid Ads Sentiment, spec 8.4)', () => {
  test('Brand and Industry read their own rows only, and a paid row never breaks them', async () => {
    await pg.exec(`INSERT INTO "social_listening_history" ("client_id","month","topic","results","pos","neu","neg","source") VALUES
      ('${CLIENT}','2026-10-01','brand',100,40,40,20,'delivered-deck 2026-10'),
      ('${CLIENT}','2026-10-01','industry',200,30,50,20,'delivered-deck 2026-10'),
      ('${CLIENT}','2026-10-01','paid',null,18,35,47,'delivered-deck 2026-10');`)
    const d = await store.getSlMonth(CLIENT, ['2026-10'])
    expect(d.history.map((h) => h.topic).sort()).toEqual(['brand', 'industry'])
  })
})

describe('history media and authors', () => {
  const insertHistory = (media: string | null, authors: string | null) => pg.exec(
    `INSERT INTO "social_listening_history" ("client_id","month","topic","results","pos","neu","neg","source","media","authors")
     VALUES ('${CLIENT}','2026-10-01','brand',100,70,20,10,'delivered-deck 2026-10',${media === null ? 'NULL' : `'${media}'`},${authors === null ? 'NULL' : `'${authors}'`})`)

  test("a report row's media counts and top authors come back with the page read", async () => {
    await insertHistory('[{"media":"X","count":12},{"media":"Blogs","count":3}]', '[{"authorId":"a1","name":"Made Up","network":"Instagram","posts":4}]')
    const [h] = (await store.getSlMonth(CLIENT, ['2026-10'])).history
    expect(h.media).toEqual([{ media: 'X', count: 12 }, { media: 'Blogs', count: 3 }])
    expect(h.authors).toEqual([{ authorId: 'a1', name: 'Made Up', network: 'Instagram', posts: 4 }])
  })
  test('a row without them reads as before, with both null', async () => {
    await insertHistory(null, null)
    const [h] = (await store.getSlMonth(CLIENT, ['2026-10'])).history
    expect(h).toMatchObject({ pos: 70, media: null, authors: null })
  })
})

// Unit F (plan 2026-11-24): the month's picks. A pick is always a new row; the page reads the served month's rows.
describe('picks', () => {
  test('a pick lands as a new row each time, and the page reads the served month only, for this client only', async () => {
    await store.insertPick({ clientId: CLIENT, month: '2026-10', kind: 'author', key: 'made-up:1', state: 'hidden', by: 'a@avenuez.com' })
    await store.insertPick({ clientId: CLIENT, month: '2026-10', kind: 'author', key: 'made-up:1', state: 'shown', by: 'b@avenuez.com' })
    await store.insertPick({ clientId: CLIENT, month: '2026-09', kind: 'card', key: 'Most active author', state: 'hidden', by: 'a@avenuez.com' })
    await store.insertPick({ clientId: OTHER, month: '2026-10', kind: 'author', key: 'made-up:1', state: 'hidden', by: 'a@avenuez.com' })
    const data = await store.getSlMonth(CLIENT, ['2026-09', '2026-10'])
    expect(data.picks!.map((p) => [p.kind, p.key, p.state])).toEqual(expect.arrayContaining([['author', 'made-up:1', 'hidden'], ['author', 'made-up:1', 'shown']]))
    expect(data.picks).toHaveLength(2)
    expect(data.picks!.every((p) => /^\d{4}-\d{2}-\d{2}T/.test(p.at))).toBe(true)
  })

  test('the table refuses an unknown kind or state, an empty key and a month not on its 1st', async () => {
    const bad = [
      `('${CLIENT}', '2026-10-01', 'post', 'k', 'shown', 'x')`,
      `('${CLIENT}', '2026-10-01', 'author', 'k', 'maybe', 'x')`,
      `('${CLIENT}', '2026-10-01', 'author', '', 'shown', 'x')`,
      `('${CLIENT}', '2026-10-02', 'author', 'k', 'shown', 'x')`,
    ]
    for (const v of bad) await expect(pg.exec(`INSERT INTO "social_listening_picks" ("client_id", "month", "kind", "key", "state", "created_by") VALUES ${v};`)).rejects.toThrow()
  })
})

// Issue #528 (Paul's #518 review): the page read is cached for 5 minutes, so a picks read that failed for any other reason
// (a timeout, a dropped connection) must fail the read, which is never cached, rather than be stored as "no picks" and show
// a client the authors the team hid. A renamed column stands in for that failure: its code is 42703, not 42P01.
test('any other failure of the picks read fails the whole read, so "no picks" is never cached', async () => {
  await upload('2026-10', 100, true)
  await pg.exec('ALTER TABLE "social_listening_picks" RENAME COLUMN "state" TO "state_gone";')
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const failed = await store.getSlMonth(CLIENT, ['2026-10']).then(() => null, (e: unknown) => e)
    expect(sqlState(failed)).toBe('42703')
    expect(err).not.toHaveBeenCalled()
  } finally {
    err.mockRestore()
    await pg.exec('ALTER TABLE "social_listening_picks" RENAME COLUMN "state_gone" TO "state";')
  }
})

test('without the picks table (0032 not applied) the page read still works, with no picks and one log line', async () => {
  await upload('2026-10', 100, true)
  await pg.exec('DROP TABLE "social_listening_picks";')
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const data = await store.getSlMonth(CLIENT, ['2026-10'])
    expect(data.uploads).toHaveLength(1)
    expect(data.picks).toEqual([])
    expect(err).toHaveBeenCalledWith(expect.stringMatching(/^\[social-listening\] picks unreadable client=.* month=2026-10-01 code=42P01; showing the defaults$/))
  } finally {
    err.mockRestore()
    const dir = join(process.cwd(), 'drizzle')
    const sql = readFileSync(join(dir, readdirSync(dir).find((f) => f.startsWith('0032_'))!), 'utf8')
    for (const s of sql.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)) await pg.exec(s)
  }
})

describe('the tables without brand-owned results', () => {
  const lists = (theme: string) => ({ emerging: [{ theme, change: '+1%' }], decreasing: [], newThemes: [] })
  const put = (month: string, results: number, beforeOpen: boolean, clientId = CLIENT) =>
    store.insertUnownedUpload({ clientId, month, data: exportFor(month, results), raw: bytes(10), sha256: 'x', byteSize: 10, beforeOpen, by: 'staff@avenuez.com' })
  const tick = () => new Promise((r) => setTimeout(r, 5))

  test('uploads read back as brand, trimmed to shown and presented, with no history and no posts, for this client only', async () => {
    await put('2026-11', 100, true); await tick()
    await put('2026-11', 200, true); await tick()
    await put('2026-11', 300, false)
    await put('2026-10', 50, true)
    await put('2026-11', 999, true, OTHER)
    const d = await store.getUnownedMonth(CLIENT, ['2026-10', '2026-11'])
    expect(d.uploads.map((u) => [u.month, u.topic, u.data.results]).sort()).toEqual([['2026-10', 'brand', 50], ['2026-11', 'brand', 200], ['2026-11', 'brand', 300]])
    expect(d.history).toEqual([])
    expect(d.posts).toEqual([])
  })

  test('uploads, trends and picks never cross between the two views', async () => {
    await upload('2026-11', 1, true)
    await put('2026-11', 2, true)
    await store.saveTrendsDraft({ clientId: CLIENT, month: '2026-11', lists: lists('normal'), by: 'a@avenuez.com' })
    await store.saveTrendsDraft({ clientId: CLIENT, month: '2026-11', lists: lists('unowned'), by: 'a@avenuez.com', view: 'unowned' })
    await store.insertPick({ clientId: CLIENT, month: '2026-11', kind: 'author', key: 'n', state: 'hidden', by: 'a@avenuez.com' })
    await store.insertPick({ clientId: CLIENT, month: '2026-11', kind: 'author', key: 'u', state: 'hidden', by: 'a@avenuez.com', view: 'unowned' })
    expect(await store.approveTrends({ clientId: CLIENT, month: '2026-11', by: 'b@avenuez.com', seen: lists('unowned'), view: 'unowned' })).toBe(true)
    const all = await store.getSlMonth(CLIENT, ['2026-11'])
    const un = await store.getUnownedMonth(CLIENT, ['2026-11'])
    expect([all.uploads[0].data.results, all.trends?.draft.emerging[0].theme, all.trends?.approved, all.picks?.map((p) => p.key)]).toEqual([1, 'normal', null, ['n']])
    expect([un.uploads[0].data.results, un.trends?.approved?.emerging[0].theme, un.picks?.map((p) => p.key)]).toEqual([2, 'unowned', ['u']])
  })

  test('approving lists that changed since they were shown does nothing', async () => {
    await store.saveTrendsDraft({ clientId: CLIENT, month: '2026-11', lists: lists('new'), by: 'a@avenuez.com', view: 'unowned' })
    expect(await store.approveTrends({ clientId: CLIENT, month: '2026-11', by: 'b@avenuez.com', seen: lists('old'), view: 'unowned' })).toBe(false)
  })
})
