// @vitest-environment node
// persist() against a real Postgres engine (PGlite, in memory). The writers build the whole config from
// getClientBySlug, which is cached for ~5 minutes, while scripts/set-aeo-design-from.ts writes designFrom outside the app.
// So the database, not the (possibly stale) row a writer started from, decides report_section_config['peec-ai'].designFrom,
// and ['peec-ai:content-impact'].clientHidden, which hides a section from a client.
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'

const h = vi.hoisted(() => ({
  session: null as null | { user: { role: string; clientSlug: string | null } },
  db: null as unknown as Record<string, unknown>,
  cached: {} as unknown,
  updateTag: vi.fn(),
}))
vi.mock('next/cache', async (orig) => ({ ...(await orig<object>()), updateTag: h.updateTag }))
vi.mock('@/auth', () => ({ auth: async () => h.session }))
vi.mock('@/lib/db/client', () => ({
  db: new Proxy({}, {
    get: (_t, k) => {
      const v = h.db[k as string]
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(h.db) : v
    },
  }),
}))
// The cached row a writer starts from: deliberately not what the database holds.
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async (slug: string) => ({ slug, reportSectionConfig: h.cached }),
  getSectionTemplate: async () => null,
}))

let actions: typeof import('./report-sections')
let pg: PGlite

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`CREATE TABLE "clients" ("id" serial PRIMARY KEY, "slug" text NOT NULL UNIQUE, "report_section_config" jsonb, "updated_at" timestamptz NOT NULL DEFAULT now());`)
  const schema = await import('@/lib/db/schema')
  h.db = drizzle(pg, { schema }) as unknown as Record<string, unknown>
  actions = await import('./report-sections')
}, 60_000)

const seed = async (rows: Record<string, unknown>) => {
  await pg.exec(`TRUNCATE "clients";`)
  for (const [slug, cfg] of Object.entries(rows)) {
    await pg.query(`INSERT INTO "clients" ("slug", "report_section_config") VALUES ($1, $2)`, [slug, cfg === null ? null : JSON.stringify(cfg)])
  }
}
const cfgOf = async (slug: string) =>
  ((await pg.query<{ c: unknown }>(`SELECT report_section_config AS c FROM "clients" WHERE slug = $1`, [slug])).rows[0]?.c ?? null)

const VK = 'peec-ai:content-impact'
const show = (slug = 'acme') => actions.setClientVisible(slug, VK, 'prompt-gaps', true)
const hideFooter = (slug = 'acme') => actions.saveReportSectionConfig(slug, 'peec-ai', { hidden: ['footer'] })
// What validateSectionOverride fills in for a { hidden } save.
const FILLED = { labels: {}, order: [], thresholds: {}, versions: {} }

describe('persist: the database decides designFrom', () => {
  beforeEach(() => {
    h.session = { user: { role: 'INTERNAL_ADMIN', clientSlug: null } }
  })

  test('the DB has designFrom, the cached row does not: setClientVisible keeps it and writes the rest', async () => {
    await seed({ acme: { 'peec-ai': { designFrom: '2026-12', kpis: ['visibility'] } }, other: { 'peec-ai': { kpis: ['sentiment'] } } })
    h.cached = { 'peec-ai': { kpis: ['visibility'] } }
    expect(await show()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { kpis: ['visibility'], designFrom: '2026-12' }, [VK]: { clientVisible: ['prompt-gaps'] } })
    expect(await cfgOf('other')).toEqual({ 'peec-ai': { kpis: ['sentiment'] } })
  })

  test('the DB has designFrom, the cached row does not: saveReportSectionConfig keeps it and writes the rest', async () => {
    await seed({ acme: { 'peec-ai': { designFrom: '2026-12', kpis: ['visibility'] } } })
    h.cached = { 'peec-ai': { kpis: ['visibility'] } }
    expect(await hideFooter()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { ...FILLED, kpis: ['visibility'], hidden: ['footer'], designFrom: '2026-12' } })
  })

  test('the cached row has no peec-ai at all: the key is recreated holding designFrom', async () => {
    await seed({ acme: { 'peec-ai': { designFrom: '2026-12' } } })
    h.cached = {}
    expect(await show()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { designFrom: '2026-12' }, [VK]: { clientVisible: ['prompt-gaps'] } })
  })

  test('unfreezeSection keeps it too (every writer goes through persist)', async () => {
    await seed({ acme: { 'peec-ai': { designFrom: '2026-12', frozen: { order: [], labels: {}, thresholds: {} } } } })
    h.cached = { 'peec-ai': { frozen: { order: [], labels: {}, thresholds: {} } } }
    expect(await actions.unfreezeSection('acme', 'peec-ai')).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { designFrom: '2026-12' } })
  })

  test('a malformed stored value (null) is the DB value too: it stays, the old view still shows', async () => {
    await seed({ acme: { 'peec-ai': { designFrom: null } } })
    h.cached = { 'peec-ai': {} }
    expect(await hideFooter()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { ...FILLED, hidden: ['footer'], designFrom: null } })
  })

  test('the cached row carries a non-object peec-ai: the DB designFrom still wins', async () => {
    await seed({ acme: { 'peec-ai': { designFrom: '2026-12' } } })
    h.cached = { 'peec-ai': ['garbage'] }
    expect(await show()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { designFrom: '2026-12' }, [VK]: { clientVisible: ['prompt-gaps'] } })
  })

  test('the DB lacks designFrom (removed in SQL), the cached row has it: it is not put back', async () => {
    await seed({ acme: { 'peec-ai': { kpis: ['visibility'] } } })
    h.cached = { 'peec-ai': { kpis: ['visibility'], designFrom: '2026-12' } }
    expect(await show()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { kpis: ['visibility'] }, [VK]: { clientVisible: ['prompt-gaps'] } })
    expect(await hideFooter()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { ...FILLED, kpis: ['visibility'], hidden: ['footer'] } })
  })

  test('no designFrom anywhere: the written config is exactly what the writer sent, no peec-ai invented', async () => {
    await seed({ acme: { [VK]: { hidden: ['x'] } } })
    h.cached = { [VK]: { hidden: ['x'] } }
    expect(await show()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ [VK]: { hidden: ['x'], clientVisible: ['prompt-gaps'] } })
  })

  test('a NULL stored config and an empty cached one: exactly what the writer sent', async () => {
    await seed({ acme: null })
    h.cached = {}
    expect(await show()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ [VK]: { clientVisible: ['prompt-gaps'] } })
  })

  test('a non-object peec-ai in both, no designFrom: written as sent, no error', async () => {
    await seed({ acme: { 'peec-ai': [1] } })
    h.cached = { 'peec-ai': [1] }
    expect(await show()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': [1], [VK]: { clientVisible: ['prompt-gaps'] } })
  })
})

describe('persist: the database decides clientHidden', () => {
  const HIDDEN = { [VK]: { clientHidden: ['crawlers'] } }
  const clientAdmin = () => { h.session = { user: { role: 'CLIENT_ADMIN', clientSlug: 'acme' } } }
  beforeEach(() => {
    h.session = { user: { role: 'INTERNAL_ADMIN', clientSlug: null } }
  })

  // Each started from a row cached before staff hid the section.
  test("an admin's Prompt gaps switch, on the same tab, keeps the section hidden", async () => {
    await seed({ acme: HIDDEN })
    h.cached = {}
    h.updateTag.mockClear()
    expect(await show()).toEqual({ ok: true })
    expect(h.updateTag.mock.calls).toEqual([['db']])
    expect(await cfgOf('acme')).toEqual({ [VK]: { clientHidden: ['crawlers'], clientVisible: ['prompt-gaps'] } })
  })

  test("a client admin's settings save keeps it hidden, on this tab and on another", async () => {
    await seed({ acme: HIDDEN })
    h.cached = {}
    clientAdmin()
    expect(await actions.saveReportSectionConfig('acme', VK, { sharedParts: [] })).toEqual({ ok: true })
    expect(await cfgOf('acme')).toMatchObject({ [VK]: { clientHidden: ['crawlers'], sharedParts: [] } })
    expect(await hideFooter()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { ...FILLED, hidden: ['footer'] }, ...HIDDEN })
  })

  test("a client admin's unfreeze keeps it hidden, and the start month with it", async () => {
    await seed({ acme: { 'peec-ai': { designFrom: '2026-12' }, ...HIDDEN } })
    h.cached = { 'peec-ai': { frozen: { order: [], labels: {}, thresholds: {} } } }
    clientAdmin()
    expect(await actions.unfreezeSection('acme', 'peec-ai')).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ 'peec-ai': { designFrom: '2026-12' }, ...HIDDEN })
  })

  test('shown again in the database, hidden in the cached row: it stays shown', async () => {
    await seed({ acme: { [VK]: { clientHidden: [] } } })
    h.cached = HIDDEN
    expect(await show()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ [VK]: { clientHidden: [], clientVisible: ['prompt-gaps'] } })
    await seed({ acme: {} })
    expect(await show()).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ [VK]: { clientVisible: ['prompt-gaps'] } })
  })
})

describe('setClientHidden writes its own setting only', () => {
  beforeEach(() => {
    h.updateTag.mockClear()
    h.session = { user: { role: 'INTERNAL_ANALYST', clientSlug: null } }
  })
  const hide = (hidden: boolean, slug = 'acme') => actions.setClientHidden(slug, VK, 'crawlers', hidden)

  test.each(['INTERNAL_ADMIN', 'INTERNAL_ANALYST'])('%s hides the section and shows it again, and the pages are read afresh', async (role) => {
    h.session = { user: { role, clientSlug: null } }
    await seed({ acme: null, other: {} })
    h.cached = {}
    expect(await hide(true)).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ [VK]: { clientHidden: ['crawlers'] } })
    expect(h.updateTag.mock.calls).toEqual([['db']])
    expect(await hide(true)).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ [VK]: { clientHidden: ['crawlers'] } })
    expect(await hide(false)).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ [VK]: { clientHidden: [] } })
    expect(await cfgOf('other')).toEqual({})
  })

  test('from an old cached row: nothing else in the stored settings changes', async () => {
    const stored = { 'peec-ai': { designFrom: '2026-12', kpis: ['visibility'] }, [VK]: { clientVisible: ['prompt-gaps'], thresholds: { x: 1 }, clientHidden: ['another'] } }
    await seed({ acme: stored })
    h.cached = { 'peec-ai': { hidden: ['footer'] } }
    expect(await hide(true)).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ ...stored, [VK]: { ...stored[VK], clientHidden: ['another', 'crawlers'] } })
    expect(await hide(false)).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual(stored)
  })

  // Only a hand edit in SQL stores these.
  test.each([
    ['the config is JSON null', null],
    ['the section is an array', { [VK]: ['x'] }],
    ['the list is a string', { [VK]: { clientHidden: 'x' } }],
  ])('%s: hiding starts it again instead of failing', async (_what, stored) => {
    await seed({ acme: {} })
    await pg.query(`UPDATE "clients" SET "report_section_config" = $1::jsonb WHERE slug = 'acme'`, [JSON.stringify(stored)])
    expect(await hide(true)).toEqual({ ok: true })
    expect(await cfgOf('acme')).toEqual({ [VK]: { clientHidden: ['crawlers'] } })
  })

  test('a client that does not exist is refused', async () => {
    await seed({ acme: {} })
    expect(await hide(true, 'nobody')).toEqual({ ok: false, error: 'client not found' })
    expect(h.updateTag).not.toHaveBeenCalled()
  })
})
