import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

// The migration is the one change here that reaches a shared database, so what it does is pinned as text: five new
// tables and their indexes, nothing else touched. Same approach as lib/organic-social/chart-notes/migration.test.ts.
// (This lives here, not in lib/db/, because vitest.config.ts includes no lib/db/** tests.)
const dir = join(process.cwd(), 'drizzle')
const file = readdirSync(dir).find((f) => f.startsWith('0030_'))
const sql = file ? readFileSync(join(dir, file), 'utf8') : ''
const statements = sql.split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean)

const TABLES = [
  'social_listening_uploads',
  'social_listening_history',
  'social_listening_posts',
  'social_listening_post_images',
  'social_listening_trends',
]

test('0030 exists and holds its place in the journal', () => {
  expect(file).toBe('0030_social_listening.sql')
  const journal = JSON.parse(readFileSync(join(dir, 'meta', '_journal.json'), 'utf8')) as { entries: { tag: string }[] }
  expect(journal.entries[30]?.tag).toBe('0030_social_listening')
  // 0031 follows it (2026-11-24, Unit D: the report's media counts and top authors).
  expect(journal.entries[31]?.tag).toBe('0031_sl_history_media_authors')
  // 0032 follows that (Unit F: the month's author and card picks).
  expect(journal.entries[32]?.tag).toBe('0032_sl_picks')
  // 0033 is the Technical Audit's (#534). 0034 is Paid Ads Sentiment (spec 2026-12-02-paid-ads-sentiment-design.md, 8),
  // numbered 0033 until #534 took that number; its file and `when` are unchanged, so a database that applied it under the
  // old number (dev) records it as applied and never runs it again.
  expect(journal.entries[34]?.tag).toBe('0034_paid_ads_sentiment')
  expect((journal.entries[34] as { when?: number } | undefined)?.when).toBe(1796231422645)
  // Later migrations follow, so only the floor is pinned.
  expect(journal.entries.length).toBeGreaterThanOrEqual(35)
})

test('0034 only creates the paid tables and widens the history topic check', () => {
  const s0034 = readFileSync(join(dir, readdirSync(dir).find((f) => f.startsWith('0034_'))!), 'utf8')
  const stmts = s0034.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)
  for (const s of stmts) {
    const touchesPaid = /"social_listening_paid_[a-z_]+"/.test(s)
    const historyCheck = /^ALTER TABLE "social_listening_history" (DROP|ADD) CONSTRAINT "social_listening_history_topic"/.test(s)
    expect(touchesPaid || historyCheck, s.slice(0, 80)).toBe(true)
  }
  expect(s0034).toContain(`CHECK ("social_listening_history"."topic" IN ('brand', 'industry', 'paid'))`)
  expect(s0034).not.toMatch(/DROP TABLE|DROP COLUMN|ALTER COLUMN/)
})

test('0031 only adds two nullable jsonb columns to the history rows', () => {
  const s0031 = readFileSync(join(dir, readdirSync(dir).find((f) => f.startsWith('0031_'))!), 'utf8')
  const stmts = s0031.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)
  expect(stmts).toEqual([
    'ALTER TABLE "social_listening_history" ADD COLUMN "media" jsonb;',
    'ALTER TABLE "social_listening_history" ADD COLUMN "authors" jsonb;',
  ])
})

test('it creates exactly the five tables and touches no other table', () => {
  const created = [...sql.matchAll(/CREATE TABLE "([a-z_]+)"/g)].map((m) => m[1])
  expect(created.sort()).toEqual([...TABLES].sort())
  for (const s of statements) {
    expect(TABLES.some((t) => s.includes(`"${t}"`))).toBe(true)
  }
  expect(sql).not.toMatch(/DROP|CREATE TYPE|ALTER TYPE/)
  // Every ALTER TABLE is a foreign key on one of the new tables.
  for (const m of sql.matchAll(/ALTER TABLE "([a-z_]+)"/g)) expect(TABLES).toContain(m[1])
})

test('a post has at most one open draft edit (partial unique index, R2-10)', () => {
  expect(sql).toContain(
    `CREATE UNIQUE INDEX "social_listening_posts_one_open_draft" ON "social_listening_posts" USING btree ("replaces_id") WHERE status = 'draft' AND deleted_at IS NULL;`,
  )
})

test('only a draft post is ever soft deleted, as Commentary enforces', () => {
  expect(sql).toContain(
    `CONSTRAINT "social_listening_posts_no_deleted_approved" CHECK ("social_listening_posts"."deleted_at" IS NULL OR "social_listening_posts"."status" = 'draft')`,
  )
})

test('uploads keep the file as bytes and the before-open flag', () => {
  expect(sql).toContain(`"raw" "bytea" NOT NULL`)
  expect(sql).toContain(`"before_open" boolean NOT NULL`)
  expect(sql).toContain(`"sha256" text NOT NULL`)
  expect(sql).toContain(`CREATE INDEX "social_listening_uploads_client_month_topic_idx" ON "social_listening_uploads" USING btree ("client_id","month","topic");`)
})

test('images hold the screen and print copies as bytes, keyed by uuid', () => {
  expect(sql).toMatch(/"id" uuid PRIMARY KEY DEFAULT gen_random_uuid\(\) NOT NULL,\s+"post_id" uuid NOT NULL,\s+"bytes" "bytea" NOT NULL,\s+"print_bytes" "bytea" NOT NULL/)
})

test('history and trends are one row per client and month (and topic)', () => {
  expect(sql).toContain(`CONSTRAINT "social_listening_history_client_month_topic_key" UNIQUE("client_id","month","topic")`)
  expect(sql).toContain(`CONSTRAINT "social_listening_trends_client_month_key" UNIQUE("client_id","month")`)
})

test('trends keep approved lists beside the draft (R2-11) and reuse the commentary status enum', () => {
  for (const col of ['approved_emerging', 'approved_decreasing', 'approved_new']) expect(sql).toContain(`"${col}" jsonb,`)
  expect(sql).toContain(`"status" "commentary_status" DEFAULT 'draft' NOT NULL`)
})

test('every month column must be the 1st, and the file and image sizes are capped in the database too', () => {
  for (const t of ['social_listening_uploads', 'social_listening_history', 'social_listening_posts', 'social_listening_trends']) {
    expect(sql).toContain(`CONSTRAINT "${t}_month_first" CHECK (EXTRACT(DAY FROM "${t}"."month") = 1)`)
  }
  expect(sql).toContain(
    `CONSTRAINT "social_listening_uploads_raw_size" CHECK (octet_length("social_listening_uploads"."raw") <= 2097152 AND "social_listening_uploads"."byte_size" = octet_length("social_listening_uploads"."raw"))`,
  )
  expect(sql).toContain(
    `CONSTRAINT "social_listening_post_images_sizes" CHECK (octet_length("social_listening_post_images"."bytes") <= 307200 AND octet_length("social_listening_post_images"."print_bytes") <= 61440)`,
  )
})

test('every new table is removed with its client', () => {
  const cascades = [...sql.matchAll(/REFERENCES "public"\."([a-z_]+)"\("id"\) ON DELETE cascade/g)].map((m) => m[1])
  expect(cascades.filter((t) => t === 'clients')).toHaveLength(4)
  expect(cascades).toContain('social_listening_posts')
})

test('bytea values round-trip through the hex text form and a driver Buffer', async () => {
  const { byteaToDriver, byteaFromDriver } = await import('@/lib/db/schema')
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x10])
  expect(byteaToDriver(bytes)).toBe('\\xffd8ff0010')
  expect(byteaFromDriver(byteaToDriver(bytes))).toEqual(bytes)
  expect(byteaFromDriver(Buffer.from(bytes))).toEqual(bytes)
  expect(() => byteaFromDriver('ffd8')).toThrow()
  expect(() => byteaFromDriver(42)).toThrow()
})

test('0032 only creates the picks table, its foreign key and its index', () => {
  const s0032 = readFileSync(join(dir, readdirSync(dir).find((f) => f.startsWith('0032_'))!), 'utf8')
  const stmts = s0032.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)
  expect(stmts.map((s) => s.split('(')[0].trim().split(' ').slice(0, 3).join(' '))).toEqual(['CREATE TABLE "social_listening_picks"', 'ALTER TABLE "social_listening_picks"', 'CREATE INDEX "social_listening_picks_client_month_idx"'])
  expect(s0032).not.toMatch(/DROP|ALTER TABLE "(?!social_listening_picks)/)
})

test('0045 only creates the three "Without brand-owned" tables: nothing that exists is altered, dropped or read', () => {
  const found = readdirSync(dir).find((f) => f.endsWith('_social_listening_unowned.sql'))
  expect(found).toBeTruthy()
  const stmts = readFileSync(join(dir, found!), 'utf8').split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)
  const NEW = ['social_listening_unowned_uploads', 'social_listening_unowned_trends', 'social_listening_unowned_picks']
  const created = stmts.flatMap((s) => /^CREATE TABLE "([^"]+)"/.exec(s)?.[1] ?? [])
  expect(created.sort()).toEqual([...NEW].sort())
  for (const s of stmts) {
    const target = /^CREATE TABLE "([^"]+)"|^ALTER TABLE "([^"]+)" ADD CONSTRAINT|^CREATE INDEX "[^"]+" ON "([^"]+)"/.exec(s)
    expect(target, s.slice(0, 80)).not.toBeNull()
    expect(NEW).toContain(target![1] ?? target![2] ?? target![3])
  }
})

test('the new trends and picks tables have exactly the columns of today\'s, so one set of queries serves both', async () => {
  const { getTableColumns } = await import('drizzle-orm')
  const s = await import('@/lib/db/schema')
  const shape = (t: Parameters<typeof getTableColumns>[0]) =>
    Object.entries(getTableColumns(t)).map(([k, c]) => [k, c.name, c.getSQLType(), c.notNull, c.hasDefault])
  expect(shape(s.socialListeningUnownedTrends)).toEqual(shape(s.socialListeningTrends))
  expect(shape(s.socialListeningUnownedPicks)).toEqual(shape(s.socialListeningPicks))
  expect(shape(s.socialListeningUnownedUploads)).toEqual(shape(s.socialListeningUploads).filter(([k]) => k !== 'topic'))
})
