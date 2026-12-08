// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { auth } from '@/auth'
import { buildEvidence, liveReportSource, type Evidence } from '@/lib/aeo-opportunity-model/evidence'
import { signEvidence } from '@/lib/aeo-opportunity-model/evidence-token'
import { buildReport, makePresentation, presentationFingerprint, savedSource, type Assumptions, type Prospect } from '@/lib/aeo-opportunity-model/presentation'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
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
  const presentation = makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs))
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
  vi.stubEnv('AUTH_SECRET', 'test-secret')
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
  expect(saved?.presentation).toEqual(makePresentation(prospect, initial, buildReport(SAMPLE_SOURCE, initial)))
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

const HOUR = 3_600_000
const SECRET_TEXT = 'SECRET-PROMPT-TEXT'
const bad = 'The reviewed result has changed. Reload and review it again before saving.'
const different = 'This version was built on a different pitch. Start a new opportunity instead.'

function liveEvidence(pitchId = 'pitch-1', ageMs = 0): Evidence {
  const pitch = { id: pitchId, name: 'Pitch One', country: 'US', ownBrand: { id: 'b', name: 'Brand', domains: [] }, channels: [{ id: 'c1', description: 'ChatGPT' }] }
  const rows = ['a', 'b', 'c'].map((id, i) => ({ promptId: id, text: `${SECRET_TEXT}-${id}`, topic: 'T', archived: false, visibility: 0.25 * (i + 1), visibleChats: i + 1, totalChats: 4 }))
  const visibility = {
    source: 'Peec', projectId: pitchId, brand: pitch.ownBrand,
    scope: { country: 'US', startDate: '2026-11-24', endDate: '2026-11-24', channels: pitch.channels },
    retrievedAt: 'x', rows, observedCount: 3, zeroCount: 0, meanVisibility: 0.5,
  }
  const demand = {
    profound: [], ahrefs: null,
    rows: [
      { promptId: 'a', profoundTerm: 'protein powder', ahrefsKeyword: null, profoundVolume: 1200, ahrefsVolume: null, ahrefsQueried: false },
      { promptId: 'b', profoundTerm: 'protein powder', ahrefsKeyword: null, profoundVolume: 1200, ahrefsVolume: null, ahrefsQueried: false },
    ],
  }
  return buildEvidence({ pitch, visibility, demand, setupRevision: 4, loadedAt: new Date(Date.now() - ageMs).toISOString(), profoundMonth: '2026-10' } as never).evidence
}

async function liveRequest(evidence: Evidence, over: { previousVersionId?: string; token?: string; inputs?: Assumptions } = {}) {
  const inputs = over.inputs ?? initial
  const presentation = makePresentation(prospect, inputs, buildReport(liveReportSource(evidence), inputs), savedSource(evidence))
  return {
    requestId: randomUUID(), previousVersionId: over.previousVersionId, prospect, inputs,
    reviewed: await presentationFingerprint(presentation), evidence, token: over.token ?? await signEvidence(evidence, 'test-secret'),
  }
}

it('saves a live version as version 2 with no prompt text, reopens it and lists its headline', async () => {
  const submitted = await liveRequest(liveEvidence())
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  const raw = (await local.pg.query<{ text: string }>('select payload::text as text from aeo_opportunity_versions')).rows[0].text
  expect(raw).not.toContain(SECRET_TEXT)
  const saved = await getSavedVersion(submitted.requestId)
  expect(saved?.presentation).toMatchObject({ version: 2, model: 'live-v1', source: { pitch: { id: 'pitch-1', name: 'Pitch One' }, setupRevision: 4, ahrefs: { requestCount: 0 } } })
  expect(saved?.presentation).toEqual(makePresentation(prospect, initial, buildReport(liveReportSource(submitted.evidence), initial), savedSource(submitted.evidence)))
  const history = await listSavedVersions(undefined)
  expect(history.rows).toEqual([expect.objectContaining({ id: submitted.requestId, scenario: 'High', resultLabel: 'Equivalent search value' })])
})

it('refuses a tampered volume with the old token, and a missing signing secret', async () => {
  const submitted = await liveRequest(liveEvidence())
  const tampered = structuredClone(submitted.evidence)
  tampered.rows[0].profoundVolume = 999_999
  expect(await saveOpportunityVersionAction({ ...submitted, evidence: tampered })).toEqual({ ok: false, error: bad })
  expect(await saveOpportunityVersionAction({ ...submitted, token: 'a'.repeat(64) })).toEqual({ ok: false, error: bad })
  vi.stubEnv('AUTH_SECRET', '')
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: false, error: "Evidence signing isn't set up on this server. Tell engineering." })
  expect((await listSavedVersions(undefined)).rows).toHaveLength(0)
})

it('refuses evidence 25 hours old and accepts 23 hours', async () => {
  expect(await saveOpportunityVersionAction(await liveRequest(liveEvidence('pitch-1', 25 * HOUR)))).toEqual({ ok: false, error: 'This evidence is more than a day old. Load it again.' })
  expect(await saveOpportunityVersionAction(await liveRequest(liveEvidence('pitch-1', 23 * HOUR)))).toMatchObject({ ok: true })
})

it('needs evidence and token together', async () => {
  const submitted = await liveRequest(liveEvidence())
  const error = 'Check the prospect details and assumptions before saving.'
  expect(await saveOpportunityVersionAction({ ...submitted, token: undefined })).toEqual({ ok: false, error })
  expect(await saveOpportunityVersionAction({ ...submitted, evidence: undefined })).toEqual({ ok: false, error })
})

it('keeps a run on one source', async () => {
  const sample = await request()
  expect(await saveOpportunityVersionAction(sample)).toMatchObject({ ok: true })
  expect(await saveOpportunityVersionAction(await liveRequest(liveEvidence(), { previousVersionId: sample.requestId }))).toEqual({ ok: false, error: different })

  const live = await liveRequest(liveEvidence())
  expect(await saveOpportunityVersionAction(live)).toMatchObject({ ok: true })
  expect(await saveOpportunityVersionAction(await request(initial, live.requestId))).toEqual({ ok: false, error: different })
  expect(await saveOpportunityVersionAction(await liveRequest(liveEvidence('pitch-2'), { previousVersionId: live.requestId }))).toEqual({ ok: false, error: different })
  expect(await saveOpportunityVersionAction(await liveRequest(liveEvidence('pitch-1'), { previousVersionId: live.requestId }))).toMatchObject({ ok: true })
})

it('still opens and lists a version 1 row inserted as raw JSON', async () => {
  const id = randomUUID()
  const presentation = makePresentation(prospect, initial, buildReport(SAMPLE_SOURCE, initial))
  await local.pg.query("insert into aeo_opportunity_runs (id, project, brand, domain, created_by) values ($1, 'p', 'b', 'example.test', $2)", [id, staff])
  await local.pg.query("insert into aeo_opportunity_versions (id, run_id, payload, fingerprint, saved_by, saved_at) values ($1, $1, $2::jsonb, 'f', $3, now())", [id, JSON.stringify(presentation), staff])
  expect((await getSavedVersion(id))?.presentation).toMatchObject({ version: 1, model: 'sample-v1' })
  expect((await listSavedVersions(undefined)).rows).toEqual([expect.objectContaining({ id, scenario: 'High', resultLabel: 'Equivalent search value', resultValue: '$0.00' })])
})
