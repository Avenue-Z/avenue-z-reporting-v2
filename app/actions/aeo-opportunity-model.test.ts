// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { auth } from '@/auth'
import { buildReport, makePresentation, presentationFingerprint, type Assumptions, type Prospect } from '@/lib/aeo-opportunity-model/presentation'
import { PREVIEW_EXAMPLE } from '@/lib/aeo-opportunity-model/preview-example'
import { getSavedVersion, listSavedVersions } from '@/lib/aeo-opportunity-model/store'
import { markOpportunityPresentedAction, saveOpportunityVersionAction } from './aeo-opportunity-model'

const local = vi.hoisted(() => ({
  pg: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  origin: 'https://staff.example.test',
}))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ origin: local.origin, host: 'staff.example.test' }) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/aeo-outbound/settings-store', () => ({ readSettingsRow: async () => null }))
vi.mock('@/lib/db/client', () => ({
  db: new Proxy({}, {
    get: (_target, key) => key === 'batch'
      ? async (statements: { toSQL: () => { sql: string; params: unknown[] } }[]) => local.pg.transaction(async (tx) => {
        for (const statement of statements) {
          const { sql, params } = statement.toSQL()
          await tx.query(sql, params)
        }
      })
      : Reflect.get(local.db, key),
  }),
}))

const staff = 'pilot-staff@avenuez.com'
const teammate = 'pilot-teammate@avenuez.com'
const prospect: Prospect = { project: 'Fixture walkthrough', brand: 'Example Brand', domain: 'example.test', market: 'US' }
const initial: Assumptions = { scenario: 'High', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: 0 }

function signIn(role = 'INTERNAL_ANALYST', email = staff) {
  vi.mocked(auth).mockResolvedValue({ user: { role, email }, expires: '2026-12-31' } as never)
}

async function request(inputs = initial, previousVersionId?: string) {
  const presentation = makePresentation(prospect, inputs, buildReport(PREVIEW_EXAMPLE, inputs))
  return { requestId: randomUUID(), previousVersionId, prospect, inputs, reviewed: await presentationFingerprint(presentation) }
}

beforeAll(async () => {
  local.pg = new PGlite()
  await local.pg.exec(await readFile('drizzle/0035_aeo_opportunity_versions.sql', 'utf8'))
  local.db = drizzle(local.pg)
})
beforeEach(async () => {
  await local.pg.exec('truncate aeo_opportunity_versions, aeo_opportunity_runs')
  vi.stubEnv('AEO_OUTBOUND_USERS', `${staff},${teammate}`)
  local.origin = 'https://staff.example.test'
  signIn()
})
afterEach(() => vi.unstubAllEnvs())
afterAll(async () => local.pg.close())

it('guards direct saves and presentation writes by staff role, the New Business list, and origin', async () => {
  const submitted = await request()
  vi.mocked(auth).mockResolvedValue(null as never)
  expect(await saveOpportunityVersionAction(submitted)).toMatchObject({ ok: false, error: 'Access denied.' })
  signIn('CLIENT_ADMIN')
  expect(await saveOpportunityVersionAction(submitted)).toMatchObject({ ok: false, error: 'Access denied.' })
  signIn('INTERNAL_ANALYST', 'unlisted@avenuez.com')
  expect(await markOpportunityPresentedAction(submitted.requestId)).toMatchObject({ ok: false, error: 'Access denied.' })
  signIn()
  local.origin = 'https://outside.example.test'
  expect(await saveOpportunityVersionAction(submitted)).toMatchObject({ ok: false, error: 'Access denied.' })
  expect(await listSavedVersions(undefined)).toEqual({ rows: [], next: undefined })
})

it('saves and reopens the frozen report, and records the first presentation without changing it', async () => {
  const submitted = await request()
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  const saved = await getSavedVersion(submitted.requestId)
  expect(saved?.presentation).toEqual(makePresentation(prospect, initial, buildReport(PREVIEW_EXAMPLE, initial)))
  expect(saved?.presentation.report.results.High.values).toMatchObject({ visibility: '44.39%', search: '$0.00', revenue: '—' })
  expect(saved?.presentedAt).toBeNull()

  const revision = await request({ ...initial, scenario: 'Base', lifetimeRevenue: 1000 }, submitted.requestId)
  signIn('INTERNAL_ADMIN', teammate)
  expect(await markOpportunityPresentedAction(submitted.requestId)).toEqual({ ok: true })
  const marked = await getSavedVersion(submitted.requestId)
  expect(marked?.presentedBy).toBe(teammate)
  signIn()
  expect(await markOpportunityPresentedAction(submitted.requestId)).toEqual({ ok: true })
  expect(await getSavedVersion(submitted.requestId)).toEqual(marked)
  expect(await saveOpportunityVersionAction(revision)).toEqual({ ok: true, id: revision.requestId })
  expect(await getSavedVersion(revision.requestId)).toMatchObject({ runId: submitted.requestId, presentedAt: null })
  expect((await getSavedVersion(submitted.requestId))?.presentation).toEqual(saved?.presentation)
  const history = await listSavedVersions(undefined)
  expect(history.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: submitted.requestId, scenario: 'High', resultLabel: 'Equivalent search value', resultValue: '$0.00' }),
    expect.objectContaining({ id: revision.requestId, scenario: 'Base', resultLabel: 'Modeled commercial value', resultValue: '$6,957,388.93' }),
  ]))
})

it('rejects invalid or stale reviewed data before writing', async () => {
  const submitted = await request()
  expect(await saveOpportunityVersionAction({ ...submitted, inputs: { ...initial, costPerClick: -1 } })).toMatchObject({ ok: false })
  expect(await saveOpportunityVersionAction({ ...submitted, prospect: { ...prospect, domain: 'https://example.test/path' } })).toMatchObject({ ok: false })
  expect(await saveOpportunityVersionAction({ ...submitted, inputs: { ...initial, scenario: 'Base' } })).toMatchObject({ ok: false, error: expect.stringContaining('changed') })
  expect(await saveOpportunityVersionAction({ ...submitted, previousVersionId: randomUUID() })).toMatchObject({ ok: false, error: 'The earlier version is unavailable.' })
  expect((await listSavedVersions(undefined)).rows).toHaveLength(0)
})

it('deduplicates retries and rolls back a run when its version insert conflicts', async () => {
  const submitted = await request()
  const results = await Promise.all([saveOpportunityVersionAction(submitted), saveOpportunityVersionAction(submitted)])
  expect(results).toEqual(Array(2).fill({ ok: true, id: submitted.requestId }))
  const changed = await request({ ...initial, lifetimeRevenue: 1000 })
  expect(await saveOpportunityVersionAction({ ...changed, requestId: submitted.requestId })).toMatchObject({ ok: false })
  const child = await request(initial, submitted.requestId)
  expect(await saveOpportunityVersionAction(child)).toMatchObject({ ok: true })
  // A first save reusing a later revision's ID inserts a new run before the version collision.
  expect(await saveOpportunityVersionAction({ ...child, previousVersionId: undefined })).toMatchObject({ ok: false })
  expect((await local.pg.query('select id from aeo_opportunity_runs')).rows).toEqual([{ id: submitted.requestId }])
  expect((await listSavedVersions(undefined)).rows).toHaveLength(2)
})

it('paginates saved history without dropping versions with the same timestamp', async () => {
  const submitted = await request()
  for (let i = 0; i < 21; i++) {
    expect(await saveOpportunityVersionAction({ ...submitted, requestId: randomUUID() })).toMatchObject({ ok: true })
  }
  await local.pg.exec("update aeo_opportunity_versions set saved_at = '2026-12-07T17:00:00Z'")
  const first = await listSavedVersions(undefined)
  const second = await listSavedVersions(first.next)
  expect(first.rows).toHaveLength(20)
  expect(second.rows).toHaveLength(1)
  expect(second.next).toBeUndefined()
  expect(new Set([...first.rows, ...second.rows].map((row) => row.id)).size).toBe(21)
})
