// @vitest-environment node
// Every command that migrates a database, against a real Postgres engine (PGlite, in memory). No shared database is touched.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, test } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { migrateByHash, type MigrateDeps } from './migrate-by-hash'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const BREAK = '--> statement-breakpoint'
let files: Record<string, string>
let pg: PGlite
let lines: string[]

const journal = (tags: string[]) => JSON.stringify({ entries: tags.map((tag, i) => ({ idx: i, when: 1000 + i, tag })) })
const deps = (): MigrateDeps => ({
  readFile: (n) => files[n],
  query: async (text, params) => (await pg.query<Record<string, unknown>>(text, params)).rows,
  transaction: async (stmts) => { await pg.transaction(async (tx) => { for (const s of stmts) await tx.query(s.text, s.params) }) },
  log: (l) => { lines.push(l) },
})
const run = () => migrateByHash(deps())
const tables = async () => (await pg.query<{ n: string }>("SELECT table_name n FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1")).rows.map((r) => r.n)
const ledger = async () => (await pg.query<{ hash: string; t: string }>('SELECT hash, created_at::text t FROM drizzle.__drizzle_migrations ORDER BY id')).rows
const row = (tag: string, i: number) => ({ hash: sha(files[`${tag}.sql`]), t: String(1000 + i) })

beforeEach(() => {
  lines = []
  pg = new PGlite()
  files = {
    'meta/_journal.json': journal(['a', 'b', 'c']),
    'a.sql': 'CREATE TABLE "a" (id int);',
    'b.sql': `CREATE TABLE "b" (id int);\n${BREAK}\nCREATE TABLE "b2" (id int);`,
    'c.sql': 'CREATE TABLE "c" (id int);',
  }
})

describe('migrateByHash', () => {
  test('an empty database gets every migration in order, and a second run does nothing', async () => {
    expect(await run()).toBe(3)
    expect(await tables()).toEqual(['a', 'b', 'b2', 'c'])
    expect(await ledger()).toEqual([row('a', 0), row('b', 1), row('c', 2)])
    expect(await run()).toBe(0)
    expect(await ledger()).toHaveLength(3)
  })

  test('a migration older than the newest recorded one is still applied (issue 891)', async () => {
    files['meta/_journal.json'] = JSON.stringify({ entries: [{ tag: 'a', when: 1000 }, { tag: 'c', when: 1002 }] })
    await run()
    files['meta/_journal.json'] = journal(['a', 'b', 'c'])
    expect(await run()).toBe(1)
    expect(await tables()).toEqual(['a', 'b', 'b2', 'c'])
    expect(await ledger()).toEqual([row('a', 0), row('c', 2), row('b', 1)])
  })

  test('a migration that fails part way leaves nothing of itself, keeps the ones before it and stops', async () => {
    files['b.sql'] = `CREATE TABLE "b" (id int);\n${BREAK}\nCREATE TABLE "b2" (id not_a_type);`
    await expect(run()).rejects.toThrow('failed on b: ')
    expect(await tables()).toEqual(['a'])
    expect(await ledger()).toEqual([row('a', 0)])
  })

  test('a hand-patched database: what already exists is skipped, the rest is added, and it is recorded', async () => {
    await pg.exec('CREATE TABLE "b" (id int)')
    expect(await run()).toBe(3)
    expect(await tables()).toEqual(['a', 'b', 'b2', 'c'])
    expect(await ledger()).toHaveLength(3)
    expect(lines.join('\n')).toContain('b: part of it was already there')
  })
})

test('this repo\'s own migrations all apply to an empty database', async () => {
  const dir = join(process.cwd(), 'drizzle')
  const n = (JSON.parse(readFileSync(join(dir, 'meta/_journal.json'), 'utf8')) as { entries: unknown[] }).entries.length
  expect(await migrateByHash({ ...deps(), readFile: (f) => readFileSync(join(dir, f), 'utf8') })).toBe(n)
  expect(await ledger()).toHaveLength(n)
}, 60_000)

test('every migrate command goes by hash, none by time', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
  const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts
  expect(scripts['db:migrate']).toBe('tsx --env-file=.env.local scripts/migrate-http.ts')
  expect(read('.github/workflows/db-migrate.yml')).toContain('run: npx tsx scripts/migrate-http.ts')
  expect(read('scripts/migrate-staging.sh')).toContain('DATABASE_URL_UNPOOLED="$STAGING_URL" npx tsx scripts/migrate-http.ts')
  for (const s of [...Object.values(scripts), read('.github/workflows/db-migrate.yml'), read('scripts/migrate-staging.sh')]) expect(s).not.toContain('drizzle-kit migrate')
})
