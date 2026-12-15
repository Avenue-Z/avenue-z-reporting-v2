// @vitest-environment node
// setAeoKpis against a real Postgres engine (PGlite, in memory), so the jsonb update itself is exercised: it must set
// only report_section_config['peec-ai'].kpis on the named row and keep everything else, whatever the app cached.
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'

const h = vi.hoisted(() => ({
  session: null as null | { user: { role: string; clientSlug: string | null; email?: string } },
  db: null as unknown as Record<string, unknown>,
  updateTag: vi.fn(),
}))
vi.mock('next/cache', () => ({ updateTag: (...a: unknown[]) => h.updateTag(...a) }))
vi.mock('@/auth', () => ({ auth: async () => h.session }))
vi.mock('@/lib/db/client', () => ({
  db: new Proxy({}, {
    get: (_t, k) => {
      const v = h.db[k as string]
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(h.db) : v
    },
  }),
}))

let setAeoKpis: typeof import('./aeo-kpis').setAeoKpis
let pg: PGlite

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`CREATE TABLE "clients" ("id" serial PRIMARY KEY, "slug" text NOT NULL UNIQUE, "report_section_config" jsonb, "updated_at" timestamptz NOT NULL DEFAULT now());`)
  const schema = await import('@/lib/db/schema')
  h.db = drizzle(pg, { schema }) as unknown as Record<string, unknown>
  setAeoKpis = (await import('./aeo-kpis')).setAeoKpis
}, 60_000)

const seed = async (rows: Record<string, unknown>) => {
  await pg.exec(`TRUNCATE "clients";`)
  for (const [slug, cfg] of Object.entries(rows)) {
    await pg.query(`INSERT INTO "clients" ("slug", "report_section_config") VALUES ($1, $2)`, [slug, cfg === null ? null : JSON.stringify(cfg)])
  }
}
const cfgOf = async (slug: string) =>
  ((await pg.query<{ c: unknown }>(`SELECT report_section_config AS c FROM "clients" WHERE slug = $1`, [slug])).rows[0]?.c ?? null)
const asRole = (role: string, clientSlug: string | null = null) => {
  h.session = { user: { role, clientSlug } }
}

describe('setAeoKpis', () => {
  beforeEach(async () => {
    h.updateTag.mockClear()
    asRole('INTERNAL_ADMIN')
    await seed({ acme: {}, other: { 'peec-ai': { kpis: ['sentiment'] } } })
  })

  test.each(['INTERNAL_ADMIN', 'INTERNAL_ANALYST'])('saves for staff %s, in catalog order', async (role) => {
    asRole(role)
    expect(await setAeoKpis('acme', ['ai-leads', 'visibility'])).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { kpis: ['visibility', 'ai-leads'] } })
    expect(h.updateTag).toHaveBeenCalledWith('db')
  })

  test.each([['CLIENT_ADMIN', 'acme'], ['CLIENT_VIEWER', 'acme']])('forbidden for %s of their own client', async (role, slug) => {
    asRole(role, slug)
    expect(await setAeoKpis('acme', ['visibility'])).toEqual({ ok: false, error: 'forbidden' })
    expect(await cfgOf('acme')).toEqual({})
  })

  test('no session', async () => {
    h.session = null
    expect(await setAeoKpis('acme', ['visibility'])).toEqual({ ok: false, error: 'unauthenticated' })
    expect(await cfgOf('acme')).toEqual({})
  })

  test('rejects a bad payload and writes nothing', async () => {
    const six = ['visibility', 'share-of-voice', 'used-as-source', 'ai-sessions', 'ai-leads', 'sentiment']
    expect(await setAeoKpis('acme', six)).toEqual({ ok: false, error: 'at most 5 kpis' })
    expect(await setAeoKpis('acme', ['bogus'])).toEqual({ ok: false, error: 'unknown kpi bogus' })
    expect(await setAeoKpis('acme', 'visibility')).toEqual({ ok: false, error: 'invalid kpis' })
    expect(await cfgOf('acme')).toEqual({})
    expect(h.updateTag).not.toHaveBeenCalled()
  })

  test('never accepts clientVisible, in any payload shape, and leaves a stored one exactly as it was', async () => {
    await seed({ acme: { 'peec-ai': { clientVisible: ['prompt-gaps'] } } })
    expect(await setAeoKpis('acme', { clientVisible: [] })).toEqual({ ok: false, error: 'invalid kpis' })
    expect(await setAeoKpis('acme', { kpis: ['visibility'], clientVisible: [] })).toEqual({ ok: false, error: 'invalid kpis' })
    expect(await setAeoKpis('acme', ['clientVisible'])).toEqual({ ok: false, error: 'unknown kpi clientVisible' })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { clientVisible: ['prompt-gaps'] } })
    await setAeoKpis('acme', ['visibility'])
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { clientVisible: ['prompt-gaps'], kpis: ['visibility'] } })
  })

  test('keeps the rest of the override, the other sections and the other clients', async () => {
    await seed({
      acme: { 'peec-ai': { hidden: ['footer'], versions: { 'kpi-cards': 2 }, kpis: ['sentiment'] }, other: { hidden: ['a'] } },
      other: { 'peec-ai': { kpis: ['sentiment'] } },
    })
    await setAeoKpis('acme', ['visibility'])
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { hidden: ['footer'], versions: { 'kpi-cards': 2 }, kpis: ['visibility'] }, other: { hidden: ['a'] } })
    expect(await cfgOf('other')).toEqual({ 'peec-ai': { kpis: ['sentiment'] } })
  })

  test('a change made in the database after the app cached the row is kept (no stale write-back)', async () => {
    // Stands in for a hand SQL edit on the staging branch that busts no cache tag: the save reads nothing from the app's cache.
    await seed({ acme: { 'peec-ai': { hidden: ['footer'] } } })
    await pg.query(`UPDATE "clients" SET report_section_config = jsonb_set(report_section_config, '{peec-ai,versions}', '{"kpi-cards": 2}') WHERE slug = 'acme'`)
    await setAeoKpis('acme', ['visibility'])
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { hidden: ['footer'], versions: { 'kpi-cards': 2 }, kpis: ['visibility'] } })
  })

  test('a null config and an empty selection', async () => {
    await seed({ acme: null })
    await setAeoKpis('acme', [])
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { kpis: [] } })
  })

  test('a JSON null config, or a JSON null peec-ai entry, becomes an object (PR #583 round 2)', async () => {
    await pg.exec(`TRUNCATE "clients";`)
    await pg.query(`INSERT INTO "clients" ("slug", "report_section_config") VALUES ('acme', 'null'::jsonb), ('beta', '{"peec-ai": null, "other": {"hidden": ["a"]}}'::jsonb)`)
    expect(await setAeoKpis('acme', ['visibility'])).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { kpis: ['visibility'] } })
    expect(await setAeoKpis('beta', ['visibility'])).toEqual({ ok: true })
    expect(await cfgOf('beta')).toEqual({ 'peec-ai': { kpis: ['visibility'] }, other: { hidden: ['a'] } })
  })

  test('an unknown client writes nothing and does not refresh the cache', async () => {
    expect(await setAeoKpis('nope', ['visibility'])).toEqual({ ok: false, error: 'client not found' })
    expect(h.updateTag).not.toHaveBeenCalled()
  })
})
