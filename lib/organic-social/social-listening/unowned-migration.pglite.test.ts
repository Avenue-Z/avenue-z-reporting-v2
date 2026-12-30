// @vitest-environment node
// The 0045 script's rules against a real Postgres engine (PGlite, in memory), with this repo's own migration files.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, test } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { applyUnownedMigration, UNOWNED_MIGRATION, type MigrationDeps } from './unowned-migration'

const HOST = 'made-up-host.example'
const file = (name: string) => readFileSync(join(process.cwd(), 'drizzle', name), 'utf8')
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const entries = (JSON.parse(file('meta/_journal.json')) as { entries: { tag: string; when: number }[] }).entries
const mine = entries.find((e) => e.tag === UNOWNED_MIGRATION)!
/** Another tool's migrations, older than 0045 and not on this database yet. */
const older = entries.filter((e) => e.when < mine.when).slice(-2)

let pg: PGlite
let lines: string[]
const deps = (over: Partial<MigrationDeps> = {}): MigrationDeps => ({
  host: HOST,
  readFile: file,
  query: async (text) => (await pg.query<Record<string, unknown>>(text)).rows,
  transaction: async (stmts) => { await pg.transaction(async (tx) => { for (const s of stmts) await tx.query(s.text, s.params) }) },
  log: (l) => { lines.push(l) },
  ...over,
})
const run = (over: Partial<MigrationDeps> = {}, apply = true, host = HOST) => applyUnownedMigration({ host, apply }, deps(over))
const tables = async () => (await pg.query<{ n: string }>("SELECT table_name n FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1")).rows.map((r) => r.n)
const ledger = async () => (await pg.query<{ hash: string; t: string }>('SELECT hash, created_at::text t FROM drizzle.__drizzle_migrations ORDER BY id')).rows
const BEFORE = ['clients']
const NEW = ['social_listening_unowned_picks', 'social_listening_unowned_trends', 'social_listening_unowned_uploads']

beforeEach(async () => {
  lines = []
  pg = new PGlite()
  await pg.exec(`CREATE TYPE "commentary_status" AS ENUM ('draft', 'approved'); CREATE TABLE "clients" ("id" uuid PRIMARY KEY);
    CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint);`)
  for (const e of entries) if (e !== mine && !older.includes(e)) await pg.query('INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)', [sha(file(`${e.tag}.sql`)), e.when])
})

test('a dry run says what is pending and writes nothing', async () => {
  const was = await ledger()
  await run({}, false)
  expect(await tables()).toEqual(BEFORE)
  expect(await ledger()).toEqual(was)
  expect(lines.join('\n')).toContain(`pending: ${[...older.map((e) => e.tag), UNOWNED_MIGRATION].join(', ')}`)
  expect(lines.at(-1)).toMatch(/^DRY RUN/)
})

test('--apply creates the three tables, records that one migration as Drizzle would, and names what is still pending', async () => {
  const was = await ledger()
  await run()
  expect(await tables()).toEqual([...BEFORE, ...NEW])
  expect(await ledger()).toEqual([...was, { hash: sha(file(`${UNOWNED_MIGRATION}.sql`)), t: String(mine.when) }])
  expect(lines.at(-1)).toBe(`WRITTEN and read back. Still pending here: ${older.map((e) => e.tag).join(', ')}. Apply those with scripts/migrate-http.ts, never npm run db:migrate, which skips them.`)
})

test('a second run is refused', async () => {
  await run()
  const was = await ledger()
  await expect(run()).rejects.toThrow('already recorded')
  expect(await ledger()).toEqual(was)
})

test('tables that are there without a ledger row are refused', async () => {
  await pg.exec('CREATE TABLE "social_listening_unowned_picks" ("id" int)')
  await expect(run()).rejects.toThrow('already there')
  expect(await tables()).toEqual([...BEFORE, 'social_listening_unowned_picks'])
})

test('the wrong host is refused before any query', async () => {
  let asked = 0
  await expect(run({ query: async () => { asked++; return [] } }, true, 'another-host.example')).rejects.toThrow('not the host you named')
  expect(asked).toBe(0)
})

test('a statement that touches anything else is refused, dry run too', async () => {
  for (const extra of ['ALTER TABLE "clients" ADD COLUMN "social_listening_unowned_x" int;', 'DROP TABLE "social_listening_unowned_picks";', 'CREATE INDEX "social_listening_unowned_i" ON "clients" ("id");']) {
    const readFile = (n: string) => (n === `${UNOWNED_MIGRATION}.sql` ? `${file(n)}--> statement-breakpoint\n${extra}` : file(n))
    for (const apply of [false, true]) await expect(run({ readFile }, apply)).rejects.toThrow('only the three tables')
  }
  expect(await tables()).toEqual(BEFORE)
})

test('a failure part way leaves no table and no ledger row', async () => {
  const was = await ledger()
  await pg.exec('DROP TYPE "commentary_status"') // the second table needs it
  await expect(run()).rejects.toThrow()
  expect(await tables()).toEqual(BEFORE)
  expect(await ledger()).toEqual(was)
})
