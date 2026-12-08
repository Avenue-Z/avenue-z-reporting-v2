// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { auth } from '@/auth'
import { buildEvidence, liveReportSource, type Evidence } from '@/lib/aeo-opportunity-model/evidence'
import { signEvidence, verifyEvidence } from '@/lib/aeo-opportunity-model/evidence-token'
import { readSetup, saveSetup } from '@/lib/aeo-opportunity-model/setup-store'
import { listPeecPitches, readPeecPitch, readPeecVisibility } from '@/lib/aeo-opportunity-model/vendors/peec'
import { readMappedDemand } from '@/lib/aeo-opportunity-model/vendors/demand'
import { EvidenceError } from '@/lib/aeo-opportunity-model/vendors/request'
import { buildReport, makePresentation, presentationFingerprint, savedSource, type Assumptions, type Prospect } from '@/lib/aeo-opportunity-model/presentation'
import { MODEL_RATES, type ModelRates } from '@/lib/aeo-opportunity-model/model'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID, type ModelConfig } from '@/lib/aeo-opportunity-model/sheet/config'
import { modelId } from '@/lib/aeo-opportunity-model/sheet/model-id'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { getSavedVersion, listSavedVersions } from '@/lib/aeo-opportunity-model/store'
import { listPitchesAction, loadOpportunityEvidenceAction, markOpportunityPresentedAction, openPitchAction, readPromptsAction, saveMatchesAction, saveOpportunityVersionAction } from './aeo-opportunity-model'

const local = vi.hoisted(() => ({
  pg: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  origin: 'https://staff.example.test',
}))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ origin: local.origin, host: 'staff.example.test' }) }))
vi.mock('@/lib/aeo-opportunity-model/vendors/peec', () => ({
  peecEvidenceClient: vi.fn(() => ({})),
  listPeecPitches: vi.fn(),
  readPeecPitch: vi.fn(),
  readPeecVisibility: vi.fn(),
}))
vi.mock('@/lib/aeo-opportunity-model/vendors/demand', () => ({ readMappedDemand: vi.fn() }))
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

// What the browser records about the model it computed with: the built-in rates unless a test says otherwise.
const BUILTIN_RATES = { id: BUILTIN_MODEL_ID, rates: MODEL_RATES }
const ratesOf = (rates: ModelRates) => ({ id: modelId(rates), rates })

async function request(inputs = initial, previousVersionId?: string, model = BUILTIN_RATES) {
  const presentation = makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs, model.rates), undefined, model)
  return { requestId: randomUUID(), previousVersionId, prospect, inputs, reviewed: await presentationFingerprint(presentation), modelId: model.id }
}

/** The accepted model, as a sheet check would leave it. */
async function acceptModel(config: unknown, problems: unknown[] = []) {
  await local.pg.query(
    'insert into aeo_model_sheet_state (id, config, model_id, accepted_at, checked_at, problems) values (1, $1::jsonb, $2, now(), now(), $3::jsonb)',
    [JSON.stringify(config), 'f'.repeat(64), JSON.stringify(problems)],
  )
}

beforeAll(async () => {
  local.pg = new PGlite()
  await local.pg.exec(await readFile('drizzle/0035_aeo_opportunity_versions.sql', 'utf8'))
  await local.pg.exec(await readFile('drizzle/0036_aeo_opportunity_pitch_setups.sql', 'utf8'))
  await local.pg.exec(await readFile('drizzle/0037_aeo_model_sheet_state.sql', 'utf8'))
  local.db = drizzle(local.pg)
})
beforeEach(async () => {
  await local.pg.exec('truncate aeo_opportunity_versions, aeo_opportunity_runs, aeo_opportunity_pitch_setups, aeo_model_sheet_state')
  vi.stubEnv('AEO_OUTBOUND_USERS', `${staff},${teammate}`)
  vi.stubEnv('AUTH_SECRET', 'test-secret')
  local.origin = 'https://staff.example.test'
  vi.mocked(listPeecPitches).mockReset()
  vi.mocked(readPeecPitch).mockReset()
  vi.mocked(readPeecVisibility).mockReset()
  vi.mocked(readMappedDemand).mockReset()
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
  expect(saved?.presentation).toEqual(makePresentation(prospect, initial, buildReport(SAMPLE_SOURCE, initial, MODEL_RATES), undefined, BUILTIN_RATES))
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
    retrievedAt: 'x', rows, observedCount: 3, zeroCount: 0, meanVisibility: 0.5, competitors: [],
  }
  const demand = {
    profound: [], ahrefs: null,
    rows: [
      { promptId: 'a', profoundTerm: 'protein powder', ahrefsKeyword: null, profoundVolume: 1200, ahrefsVolume: null, ahrefsQueried: false },
      { promptId: 'b', profoundTerm: 'protein powder', ahrefsKeyword: null, profoundVolume: 1200, ahrefsVolume: null, ahrefsQueried: false },
    ],
  }
  const matches = demand.rows.map((r) => ({ promptId: r.promptId, profoundTerm: r.profoundTerm, ahrefsKeyword: r.ahrefsKeyword, status: 'checked' as const, checkedBy: null }))
  return buildEvidence({ pitch, visibility, demand, matches, setupRevision: 4, loadedAt: new Date(Date.now() - ageMs).toISOString(), profoundMonth: '2026-10' } as never).evidence
}

async function liveRequest(evidence: Evidence, over: { previousVersionId?: string; token?: string; inputs?: Assumptions; model?: typeof BUILTIN_RATES } = {}) {
  const inputs = over.inputs ?? initial
  const model = over.model ?? BUILTIN_RATES
  const presentation = makePresentation(prospect, inputs, buildReport(liveReportSource(evidence), inputs, model.rates), savedSource(evidence, model.rates), model)
  return {
    requestId: randomUUID(), previousVersionId: over.previousVersionId, prospect, inputs,
    reviewed: await presentationFingerprint(presentation), evidence, token: over.token ?? await signEvidence(evidence, 'test-secret'),
    modelId: model.id,
  }
}

it('saves a live version as version 2 with no prompt text, reopens it and lists its headline', async () => {
  const submitted = await liveRequest(liveEvidence())
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  const raw = (await local.pg.query<{ text: string }>('select payload::text as text from aeo_opportunity_versions')).rows[0].text
  expect(raw).not.toContain(SECRET_TEXT)
  const saved = await getSavedVersion(submitted.requestId)
  expect(saved?.presentation).toMatchObject({ version: 2, model: 'live-v1', source: { pitch: { id: 'pitch-1', name: 'Pitch One' }, setupRevision: 4, ahrefs: { requestCount: 0 } } })
  expect(saved?.presentation).toEqual(makePresentation(prospect, initial, buildReport(liveReportSource(submitted.evidence), initial, MODEL_RATES), savedSource(submitted.evidence, MODEL_RATES), BUILTIN_RATES))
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
  const presentation = makePresentation(prospect, initial, buildReport(SAMPLE_SOURCE, initial, MODEL_RATES))
  await local.pg.query("insert into aeo_opportunity_runs (id, project, brand, domain, created_by) values ($1, 'p', 'b', 'example.test', $2)", [id, staff])
  await local.pg.query("insert into aeo_opportunity_versions (id, run_id, payload, fingerprint, saved_by, saved_at) values ($1, $1, $2::jsonb, 'f', $3, now())", [id, JSON.stringify(presentation), staff])
  expect((await getSavedVersion(id))?.presentation).toMatchObject({ version: 1, model: 'sample-v1' })
  expect((await listSavedVersions(undefined)).rows).toEqual([expect.objectContaining({ id, scenario: 'High', resultLabel: 'Equivalent search value', resultValue: '$0.00' })])
})

// ---- the model the save is built on (sheet sync, spec section 9) ----
const READ_FAILED = "Couldn't read the model settings. Try again."
const RELOAD = 'The model was updated from the sheet while this page was open. Reload to see the new numbers.'
const sheetConfig: ModelConfig = {
  rates: { ...MODEL_RATES, visitRate: 0.07 },
  lifts: { Low: 5, Base: 15, High: 25 },
  guidance: { lift: 'Sheet lift hint.', ltv: 'Sheet LTV hint.', cpc: 'Sheet CPC hint.' },
}

it('refuses a save when the model settings cannot be read, table missing or config malformed, and writes nothing', async () => {
  const submitted = await request()
  await local.pg.exec('alter table aeo_model_sheet_state rename to aeo_model_sheet_state_gone')
  try {
    const lines = await errorLines(async () => expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: false, error: READ_FAILED }))
    expect(lines).toEqual(['[aeo-model-sheet] current model read failed', '[aeo-opportunity-model] save failed reason=model-read'])
  } finally {
    await local.pg.exec('alter table aeo_model_sheet_state_gone rename to aeo_model_sheet_state')
  }
  await acceptModel({ rates: { visitRate: 'x' } })
  await errorLines(async () => expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: false, error: READ_FAILED }))
  expect((await listSavedVersions(undefined)).rows).toHaveLength(0)
})

it('refuses a save reviewed on other rates with the reload message, and saves one on the accepted rates with them recorded', async () => {
  await acceptModel(sheetConfig)
  const stale = await request()
  const lines = await errorLines(async () => expect(await saveOpportunityVersionAction(stale)).toEqual({ ok: false, error: RELOAD }))
  expect(lines).toEqual(['[aeo-opportunity-model] save failed reason=model-changed'])
  expect((await listSavedVersions(undefined)).rows).toHaveLength(0)

  const current = await request(initial, undefined, ratesOf(sheetConfig.rates))
  expect(await saveOpportunityVersionAction(current)).toEqual({ ok: true, id: current.requestId })
  const saved = await getSavedVersion(current.requestId)
  expect(saved?.presentation.modelRates).toEqual({ id: modelId(sheetConfig.rates), rates: sheetConfig.rates })
  expect(saved?.presentation).toEqual(makePresentation(prospect, initial, buildReport(SAMPLE_SOURCE, initial, sheetConfig.rates), undefined, ratesOf(sheetConfig.rates)))
})

it('refuses a request that names the accepted id but was built on other rates, through the fingerprint check', async () => {
  await acceptModel(sheetConfig)
  const forged = { ...await request(), modelId: modelId(sheetConfig.rates) }
  expect(await saveOpportunityVersionAction(forged)).toEqual({ ok: false, error: bad })
})

it('saves from a page that fell back to the built-in model when the accepted rates equal the built-in ones, even with other lifts and hints', async () => {
  await acceptModel({ ...sheetConfig, rates: BUILTIN_CONFIG.rates }, [{ kind: 'structure', key: 'pin', message: 'm' }])
  const submitted = await request()
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  expect((await getSavedVersion(submitted.requestId))?.presentation.modelRates).toEqual(BUILTIN_RATES)
})

it('reopens a version 2 saved with its rates on its pitch and passes the Prepare another version pitch check', async () => {
  await acceptModel(sheetConfig)
  const model = ratesOf(sheetConfig.rates)
  const first = await liveRequest(liveEvidence(), { model })
  expect(await saveOpportunityVersionAction(first)).toEqual({ ok: true, id: first.requestId })
  const saved = await getSavedVersion(first.requestId)
  expect(saved?.presentation).toMatchObject({ version: 2, model: 'live-v1', modelRates: model, source: { pitch: { id: 'pitch-1' } } })
  const next = await liveRequest(liveEvidence(), { model, previousVersionId: first.requestId })
  expect(await saveOpportunityVersionAction(next)).toEqual({ ok: true, id: next.requestId })
})

it('still opens a version 2 row stored without its rates', async () => {
  const id = randomUUID()
  const evidence = liveEvidence()
  const presentation = makePresentation(prospect, initial, buildReport(liveReportSource(evidence), initial, MODEL_RATES), savedSource(evidence, MODEL_RATES))
  expect(presentation).not.toHaveProperty('modelRates')
  await local.pg.query("insert into aeo_opportunity_runs (id, project, brand, domain, created_by) values ($1, 'p', 'b', 'example.test', $2)", [id, staff])
  await local.pg.query("insert into aeo_opportunity_versions (id, run_id, payload, fingerprint, saved_by, saved_at) values ($1, $1, $2::jsonb, 'f', $3, now())", [id, JSON.stringify(presentation), staff])
  expect((await getSavedVersion(id))?.presentation).toEqual(presentation)
})

// ---- pitch, matches and load actions ----
const SCOPE = { startDate: '2026-11-01', endDate: '2026-11-30', channelIds: ['c1'], profoundMonth: '2026-11' }
const INVALID = "That Peec scope isn't valid for this pitch. Check the dates, engines and terms."
const peecPitch = { id: 'proj', name: 'Now Sports', country: 'US', ownBrand: { id: 'b', name: 'Brand', domains: ['brand.test'] }, channels: [{ id: 'c1', description: 'ChatGPT' }] }
const peecRow = (promptId: string) => ({ promptId, text: `PROMPT ${promptId}`, topic: 'T', archived: false, visibility: 0.5, visibleChats: 1, totalChats: 2 })
const visibilityOf = (rows: ReturnType<typeof peecRow>[]) => ({
  source: 'Peec', projectId: 'proj', brand: peecPitch.ownBrand,
  scope: { country: 'US', startDate: SCOPE.startDate, endDate: SCOPE.endDate, channels: peecPitch.channels },
  retrievedAt: 'x', rows, observedCount: rows.length, zeroCount: 0, meanVisibility: 0.5, competitors: [],
})
function peecReturns(rows: ReturnType<typeof peecRow>[]) {
  vi.mocked(readPeecPitch).mockResolvedValue(peecPitch as never)
  vi.mocked(readPeecVisibility).mockResolvedValue(visibilityOf(rows) as never)
}
const vendorCalls = () => [listPeecPitches, readPeecPitch, readPeecVisibility, readMappedDemand].reduce((n, fn) => n + vi.mocked(fn).mock.calls.length, 0)
const saveRequest = (over: Record<string, unknown> = {}) => ({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null }], ...over })

it('refuses every new action for signed-out, client, unlisted and foreign-origin callers, with no vendor call', async () => {
  const calls: (() => Promise<unknown>)[] = [
    () => listPitchesAction(),
    () => openPitchAction('proj'),
    () => readPromptsAction({ projectId: 'proj', scope: SCOPE }),
    () => saveMatchesAction(saveRequest()),
    () => loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1 }),
  ]
  const setups: (() => void)[] = [
    () => vi.mocked(auth).mockResolvedValue(null as never),
    () => signIn('CLIENT_VIEWER'),
    () => signIn('CLIENT_ADMIN'),
    () => signIn('INTERNAL_ANALYST', 'unlisted@avenuez.com'),
    () => { signIn(); local.origin = 'https://outside.example.test' },
  ]
  for (const setup of setups) {
    local.origin = 'https://staff.example.test'
    setup()
    for (const call of calls) expect(await call()).toEqual({ ok: false, error: 'Access denied.' })
  }
  expect(vendorCalls()).toBe(0)
  expect(await readSetup('proj')).toBeNull()
})

it('refuses malformed input on every new action with the one scope message', async () => {
  expect(await openPitchAction('')).toEqual({ ok: false, error: INVALID })
  expect(await openPitchAction(5)).toEqual({ ok: false, error: INVALID })
  expect(await readPromptsAction({ projectId: 'proj', scope: { ...SCOPE, channelIds: [] } })).toEqual({ ok: false, error: INVALID })
  expect(await saveMatchesAction(saveRequest({ expectedRevision: 'x' }))).toEqual({ ok: false, error: INVALID })
  expect(await saveMatchesAction(saveRequest({ scope: { ...SCOPE, endDate: '2099-01-01' } }))).toEqual({ ok: false, error: INVALID })
  expect(await saveMatchesAction(saveRequest({ matches: [{ promptId: 'p1', profoundTerm: '', ahrefsKeyword: null }] }))).toEqual({ ok: false, error: INVALID })
  expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 'one' })).toEqual({ ok: false, error: INVALID })
  expect(vendorCalls()).toBe(0)
})

it('refuses a project ID with a newline or a space, with no vendor call', async () => {
  for (const projectId of ['proj\nresult=ok', 'proj x']) {
    expect(await loadOpportunityEvidenceAction({ projectId, revision: 1 })).toEqual({ ok: false, error: INVALID })
    expect(await openPitchAction(projectId)).toEqual({ ok: false, error: INVALID })
    expect(await readPromptsAction({ projectId, scope: SCOPE })).toEqual({ ok: false, error: INVALID })
    expect(await saveMatchesAction(saveRequest({ projectId }))).toEqual({ ok: false, error: INVALID })
  }
  expect(vendorCalls()).toBe(0)
  expect(await readSetup('proj')).toBeNull()
})

async function errorLines(run: () => Promise<unknown>) {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await run()
    return spy.mock.calls.map((call) => call.map(String).join(' '))
  } finally {
    spy.mockRestore()
  }
}

it('logs one fixed reason line for each silent refusal, never prompt text', async () => {
  vi.stubEnv('AUTH_SECRET', '')
  expect(await errorLines(() => loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1 })))
    .toEqual(['[aeo-opportunity-model] load evidence failed reason=signing'])
  const submitted = await liveRequest(liveEvidence())
  expect(await errorLines(() => saveOpportunityVersionAction(submitted)))
    .toEqual(['[aeo-opportunity-model] save failed reason=signing'])
  vi.stubEnv('AUTH_SECRET', 'test-secret')

  vi.mocked(readPeecPitch).mockResolvedValue(peecPitch as never)
  vi.mocked(readPeecVisibility).mockRejectedValue(new EvidenceError('Peec', 'timeout'))
  const read = await errorLines(() => readPromptsAction({ projectId: 'proj', scope: SCOPE }))
  expect(read).toEqual(['[aeo-opportunity-model] read prompts failed reason=timeout'])
  vi.mocked(readPeecVisibility).mockRejectedValue(new EvidenceError('Peec', 'rate_limited', 429, '30'))
  const save = await errorLines(() => saveMatchesAction(saveRequest()))
  expect(save).toEqual(['[aeo-opportunity-model] save matches failed reason=rate_limited'])

  peecReturns(Array.from({ length: 501 }, (_, i) => peecRow(`p${i}`)))
  const over = await errorLines(() => readPromptsAction({ projectId: 'proj', scope: SCOPE }))
  expect(over).toEqual(['[aeo-opportunity-model] read prompts failed reason=over_rows'])
  for (const line of [...read, ...save, ...over]) expect(line).not.toContain('PROMPT')
})

it('lists pitches sorted by name', async () => {
  vi.mocked(listPeecPitches).mockResolvedValue([{ id: 'b', name: 'Zed', country: 'US' }, { id: 'a', name: 'alpha', country: null }] as never)
  expect(await listPitchesAction()).toEqual({ ok: true, pitches: [{ id: 'a', name: 'alpha' }, { id: 'b', name: 'Zed' }] })
  vi.mocked(listPeecPitches).mockRejectedValue(new EvidenceError('Peec', 'timeout'))
  expect(await listPitchesAction()).toEqual({ ok: false, error: 'Peec took too long. Try again.' })
})

it('opens a new pitch with setup null, and a saved one with its setup', async () => {
  peecReturns([peecRow('p1')])
  expect(await openPitchAction('proj')).toEqual({
    ok: true, setup: null,
    pitch: { id: 'proj', name: 'Now Sports', brand: { name: 'Brand', domains: ['brand.test'] }, channels: [{ id: 'c1', description: 'ChatGPT' }] },
  })
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [], staff })
  expect(await openPitchAction('proj')).toMatchObject({ ok: true, setup: { revision: 1, matches: [] } })
  vi.mocked(readPeecPitch).mockRejectedValue(new EvidenceError('Peec', 'invalid_scope'))
  expect(await openPitchAction('proj')).toEqual({ ok: false, error: "That Peec scope isn't valid for this pitch. Check the dates, engines and terms." })
})

it('maps a setup read failure on open to the read message', async () => {
  peecReturns([])
  await local.pg.exec(`insert into aeo_opportunity_pitch_setups (peec_project_id, scope, matches, revision, updated_by, updated_at) values ('proj', '{"bad":1}', '[]', 1, 'x', now())`)
  expect(await openPitchAction('proj')).toEqual({ ok: false, error: 'Could not read the saved matches. Try again.' })
})

it('reads prompts with visibility and maps Peec invalid_scope', async () => {
  peecReturns([peecRow('p1')])
  expect(await readPromptsAction({ projectId: 'proj', scope: SCOPE })).toEqual({
    ok: true, rows: [{ promptId: 'p1', text: 'PROMPT p1', topic: 'T', visibility: 0.5 }],
  })
  vi.mocked(readPeecVisibility).mockRejectedValue(new EvidenceError('Peec', 'invalid_scope'))
  expect(await readPromptsAction({ projectId: 'proj', scope: SCOPE })).toEqual({ ok: false, error: INVALID })
})

it('saves matches, drops IDs the server did not read, and conflicts on a stale revision', async () => {
  peecReturns([peecRow('p1')])
  const matches = [
    { promptId: 'p1', profoundTerm: 'a', ahrefsKeyword: null },
    { promptId: 'gone1', profoundTerm: 'b', ahrefsKeyword: null },
    { promptId: 'gone2', profoundTerm: 'c', ahrefsKeyword: null },
  ]
  const stamped = { ...matches[0], status: 'checked', checkedBy: staff }
  expect(await saveMatchesAction(saveRequest({ matches }))).toEqual({ ok: true, revision: 1, dropped: 2, matches: [stamped] })
  expect((await readSetup('proj'))?.matches).toEqual([stamped])
  expect(await saveMatchesAction(saveRequest({ matches }))).toEqual({ ok: false, error: 'Someone else changed these matches. Reload them before saving.' })
  expect(await saveMatchesAction(saveRequest({ expectedRevision: 1, matches: [matches[0]] }))).toEqual({ ok: true, revision: 2, dropped: 0, matches: [stamped] })
})

it('saveMatchesAction ignores a browser-sent status', async () => {
  peecReturns([peecRow('p1')])
  const suggested = { promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'suggested' as const, checkedBy: null }
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [suggested], staff })
  const sent = [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: 'forged@x' }]
  expect(await saveMatchesAction(saveRequest({ expectedRevision: 1, matches: sent }))).toMatchObject({ ok: true, matches: [suggested] })
  expect((await readSetup('proj'))?.matches).toEqual([suggested])
  expect(await saveMatchesAction(saveRequest({ expectedRevision: 2, matches: sent, confirmedPromptIds: ['p1'] }))).toMatchObject({ ok: true, matches: [{ status: 'checked', checkedBy: staff }] })
})

it('writes nothing when the Peec read fails or returns over 500 rows', async () => {
  vi.mocked(readPeecPitch).mockRejectedValue(new EvidenceError('Peec', 'timeout'))
  expect(await saveMatchesAction(saveRequest())).toEqual({ ok: false, error: 'Peec took too long. Try again.' })
  peecReturns(Array.from({ length: 501 }, (_, i) => peecRow(`p${i}`)))
  expect(await saveMatchesAction(saveRequest())).toEqual({ ok: false, error: 'This pitch has more than 500 prompts for that scope, which is more than this build can load.' })
  expect(await readSetup('proj')).toBeNull()
})

it('maps a database error on save to the write message and logs only the label', async () => {
  peecReturns([peecRow('p1')])
  await local.pg.exec('drop table aeo_opportunity_pitch_setups')
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(await saveMatchesAction(saveRequest())).toEqual({ ok: false, error: 'Could not save the matches. Try again.' })
    expect(spy.mock.calls.map((c) => String(c[0])).join('\n')).toMatch(/^\[aeo-opportunity-model\] save matches failed reason=\S+/)
  } finally {
    spy.mockRestore()
    await local.pg.exec(await readFile('drizzle/0036_aeo_opportunity_pitch_setups.sql', 'utf8'))
  }
})

it('loads evidence and returns a token verifyEvidence accepts', async () => {
  peecReturns([peecRow('p1'), peecRow('p2')])
  const matches = [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked' as const, checkedBy: staff }, { promptId: 'gone', profoundTerm: 'x', ahrefsKeyword: null, status: 'checked' as const, checkedBy: staff }]
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches, staff })
  vi.mocked(readMappedDemand).mockImplementation((async (kept: { promptId: string }[]) => ({
    profound: [], ahrefs: null, rows: kept.map((m) => ({ ...m, profoundVolume: 100, ahrefsVolume: null, ahrefsQueried: false })),
  })) as never)
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  try {
    const result = await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1 })
    if (!result.ok) throw new Error(result.error)
    expect(result.droppedMatches).toBe(1)
    expect(result.promptText).toMatchObject({ p1: 'PROMPT p1' })
    expect(await verifyEvidence(result.evidence, result.token)).toBe(true)
    expect(JSON.stringify(result.evidence)).not.toContain('PROMPT p1')
  } finally {
    info.mockRestore()
  }
})

it('checks the signing secret before any vendor call, and maps a stale revision', async () => {
  vi.stubEnv('AUTH_SECRET', '')
  expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1 })).toEqual({ ok: false, error: "Evidence signing isn't set up on this server. Tell engineering." })
  expect(vendorCalls()).toBe(0)
  vi.stubEnv('AUTH_SECRET', 'test-secret')
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1 })).toEqual({ ok: false, error: 'These matches changed. Reload them.' })
  } finally {
    err.mockRestore()
  }
})
