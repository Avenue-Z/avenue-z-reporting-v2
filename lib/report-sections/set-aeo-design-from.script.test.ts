// @vitest-environment node
// scripts/set-aeo-design-from.ts itself, run against a real Postgres engine (PGlite, in memory). It lives here because
// vitest skips scripts/**. `beforeUpdate` runs SQL after the script's fresh read has returned and before its UPDATE,
// which is where another session's commit can land.
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'

const h = vi.hoisted(() => ({ db: null as unknown as Record<string, unknown>, beforeUpdate: null as null | (() => void) }))
vi.mock('@/lib/db/client', () => ({
  db: new Proxy({}, {
    get: (_t, k) => {
      // PGlite runs queries in the order they are sent, so this one commits before the UPDATE that follows.
      if (k === 'update') h.beforeUpdate?.()
      const v = h.db[k as string]
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(h.db) : v
    },
  }),
}))

const CLIENT = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
let pg: PGlite

beforeAll(async () => {
  pg = new PGlite()
  const schema = await import('@/lib/db/schema')
  // Every clients column the script's findFirst selects, all nullable text but the ones it uses.
  const { getTableColumns } = await import('drizzle-orm')
  const typed: Record<string, string> = { id: 'uuid PRIMARY KEY', report_section_config: 'jsonb', updated_at: 'timestamptz' }
  const cols = Object.values(getTableColumns(schema.clients)).map((c) => `"${c.name}" ${typed[c.name] ?? 'text'}`)
  await pg.exec(`
    CREATE TABLE "clients" (${cols.join(', ')});
    CREATE TABLE "report_commentary" ("id" serial PRIMARY KEY, "client_id" uuid NOT NULL, "view_key" text NOT NULL,
      "period_end" date NOT NULL, "status" text NOT NULL DEFAULT 'draft', "deleted_at" timestamptz);`)
  h.db = drizzle(pg, { schema }) as unknown as Record<string, unknown>
}, 60_000)

const log = vi.spyOn(console, 'log')
const error = vi.spyOn(console, 'error')
const argv = process.argv
beforeEach(async () => {
  log.mockReset()
  error.mockReset()
  h.beforeUpdate = null
  await pg.exec(`TRUNCATE "clients"; TRUNCATE "report_commentary";`)
  await pg.query(`INSERT INTO "clients" ("id", "slug", "report_section_config") VALUES ($1, 'acme', $3), ($2, 'other', NULL)`,
    [CLIENT, OTHER, JSON.stringify({ 'peec-ai': { kpis: ['visibility'] } })])
})
afterEach(() => {
  process.argv = argv
})

const entry = (clientId: string, viewKey: string, periodEnd: string, status: string) =>
  pg.query(`INSERT INTO "report_commentary" ("client_id", "view_key", "period_end", "status") VALUES ($1, $2, $3, $4)`, [clientId, viewKey, periodEnd, status])
const config = async () =>
  (await pg.query<{ c: unknown }>(`SELECT report_section_config AS c FROM "clients" WHERE slug = 'acme'`)).rows[0].c

/** Runs the script as the command line does and returns its exit code. */
async function run(...args: string[]): Promise<number> {
  vi.resetModules()
  process.argv = ['node', 'set-aeo-design-from.ts', ...args]
  const exit = vi.spyOn(process, 'exit')
  try {
    return await new Promise<number>((resolve, reject) => {
      exit.mockImplementation(((code?: number) => resolve(code ?? 0)) as never)
      import('@/scripts/set-aeo-design-from').catch(reject)
    })
  } finally {
    exit.mockRestore()
  }
}

const UNCHANGED = { 'peec-ai': { kpis: ['visibility'] } }

test('--apply sets the start month and keeps the rest; without it nothing is written', async () => {
  expect(await run('acme', '2026-12')).toBe(0)
  expect(await config()).toEqual(UNCHANGED)
  expect(await run('acme', '2026-12', '--apply')).toBe(0)
  expect(await config()).toEqual({ 'peec-ai': { kpis: ['visibility'], designFrom: '2026-12' } })
})

test.each(['peec-ai', 'peec-ai:content-impact'])('a %s draft approved between the fresh read and the write blocks it', async (viewKey) => {
  await entry(CLIENT, viewKey, '2026-12-01', 'draft')
  h.beforeUpdate = () => void pg.query(`UPDATE "report_commentary" SET status = 'approved'`)
  expect(await run('acme', '2026-12', '--apply')).toBe(1)
  expect(await config()).toEqual(UNCHANGED)
  expect(error.mock.calls.flat().join('\n')).toMatch(`Nothing written for acme: approved commentary on ${viewKey} ends 2026-12`)
})

test('a start month set between the fresh read and the write blocks it', async () => {
  h.beforeUpdate = () => void pg.query(`UPDATE "clients" SET report_section_config = '{"peec-ai":{"designFrom":"2027-01"}}' WHERE slug = 'acme'`)
  expect(await run('acme', '2026-12', '--apply')).toBe(1)
  expect(await config()).toEqual({ 'peec-ai': { designFrom: '2027-01' } })
  expect(error.mock.calls.flat().join('\n')).toMatch('already has designFrom')
})

test('entries the old view keeps, or that are not this client\'s, do not block the write', async () => {
  await entry(CLIENT, 'peec-ai', '2026-11-30', 'approved') // the month before
  await entry(CLIENT, 'peec-ai:content-impact', '2026-12-31', 'draft')
  await entry(CLIENT, 'peec-ai:pr-influence', '2026-12-31', 'approved') // not a start-month tab
  await entry(OTHER, 'peec-ai', '2026-12-31', 'approved')
  expect(await run('acme', '2026-12', '--apply')).toBe(0)
  expect(await config()).toEqual({ 'peec-ai': { kpis: ['visibility'], designFrom: '2026-12' } })
})
