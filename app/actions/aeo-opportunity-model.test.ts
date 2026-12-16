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
import { defaultScope } from '@/lib/aeo-opportunity-model/setup'
import { listPeecPitches, peecEvidenceClient, readPeecDataWindow, readPeecEnginesWithData, readPeecPitch, readPeecVisibility } from '@/lib/aeo-opportunity-model/vendors/peec'
import { readMappedDemand } from '@/lib/aeo-opportunity-model/vendors/demand'
import { EvidenceError } from '@/lib/aeo-opportunity-model/vendors/request'
import { buildReport, makePresentation, presentationFingerprint, savedSource, type Assumptions, type Prospect } from '@/lib/aeo-opportunity-model/presentation'
import type { GateInput } from '@/lib/aeo-opportunity-model/gate'
import { MODEL_RATES, type ModelRates } from '@/lib/aeo-opportunity-model/model'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID, type ModelConfig } from '@/lib/aeo-opportunity-model/sheet/config'
import { modelId } from '@/lib/aeo-opportunity-model/sheet/model-id'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { getSavedVersion } from '@/lib/aeo-opportunity-model/store'
import { getDraft, setDraftEvidence } from '@/lib/aeo-opportunity-model/drafts-store'
import { chatJson, OpenAiError } from '@/lib/openai/chat'
import { revalidatePath } from 'next/cache'
import {
  createDraftAction, deleteDraftAction, listOpportunitiesAction, listPitchesAction, loadOpportunityEvidenceAction, markOpportunityPresentedAction,
  openPitchAction, readPromptsAction, reviewOpportunityVersionAction, saveMatchesAction, saveOpportunityVersionAction, suggestMatchesAction, updateDraftAction, checkModelSheetNowAction,
} from './aeo-opportunity-model'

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
  readPeecDataWindow: vi.fn(),
  readPeecEnginesWithData: vi.fn(),
  readPeecVisibility: vi.fn(),
}))
vi.mock('@/lib/aeo-opportunity-model/vendors/demand', () => ({ readMappedDemand: vi.fn() }))
// No test reaches OpenAI: chatJson is a stub, and OPENAI_API_KEY is empty in every test as a second guard (chat.ts:64).
vi.mock('@/lib/openai/chat', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/openai/chat')>(), chatJson: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
// The real gate unless a test sets an answer, and the last input it saw (spec 10: the save runs it before the insert).
const gate = vi.hoisted(() => ({ override: null as null | (() => unknown[]), last: null as unknown }))
vi.mock('@/lib/aeo-opportunity-model/gate', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/aeo-opportunity-model/gate')>()
  return {
    ...real,
    runGate: (input: Parameters<typeof real.runGate>[0]) => {
      gate.last = input
      return gate.override ? gate.override() : real.runGate(input)
    },
  }
})
vi.mock('@/lib/aeo-outbound/settings-store', () => ({ readSettingsRow: async () => null }))
vi.mock('@/lib/db/client', () => ({
  db: new Proxy({}, {
    get: (_target, key) => key === 'batch'
      // Each statement's rows, in order, as drizzle's neon-http batch answers (session.js:131-132).
      ? async (statements: { toSQL: () => { sql: string; params: unknown[] } }[]) => local.pg.transaction(async (tx) => {
        const results: unknown[] = []
        for (const statement of statements) {
          const { sql, params } = statement.toSQL()
          results.push((await tx.query(sql, params)).rows)
        }
        return results
      })
      : Reflect.get(local.db, key),
  }),
}))

const staff = 'pilot-staff@avenuez.com'
const teammate = 'pilot-teammate@avenuez.com'
const prospect: Prospect = { project: 'Fixture walkthrough', brand: 'Example Brand', domain: 'example.test', market: 'US' }
// Audit finding 4: a new save needs both LTV and CPC. CPC 0 is a real amount, never a blank.
const initial: Assumptions = { scenario: 'High', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 0 }

function signIn(role = 'INTERNAL_ANALYST', email = staff) {
  vi.mocked(auth).mockResolvedValue({ user: { role, email }, expires: '2026-12-31' } as never)
}

// What the browser records about the model it computed with: the built-in rates unless a test says otherwise.
const BUILTIN_RATES = { id: BUILTIN_MODEL_ID, rates: MODEL_RATES }
const ratesOf = (rates: ModelRates) => ({ id: modelId(rates), rates })

/** The saved versions' ids, read from the table itself: the store keeps no list of versions (final review, minor 5). */
const savedVersionIds = async () => (await local.pg.query<{ id: string }>('select id from aeo_opportunity_versions')).rows.map((row) => row.id)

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
  await local.pg.exec(await readFile('drizzle/0038_aeo_opportunity_drafts.sql', 'utf8'))
  await local.pg.exec((await readFile('drizzle/0040_aeo_opportunity_version_review.sql', 'utf8')).replaceAll('--> statement-breakpoint', ''))
  local.db = drizzle(local.pg)
})
beforeEach(async () => {
  await local.pg.exec('truncate aeo_opportunity_drafts, aeo_opportunity_versions, aeo_opportunity_runs, aeo_opportunity_pitch_setups, aeo_model_sheet_state')
  vi.stubEnv('AEO_OUTBOUND_USERS', `${staff},${teammate}`)
  vi.stubEnv('AUTH_SECRET', 'test-secret')
  vi.stubEnv('OPENAI_API_KEY', '')
  // Suggest is behind AEO_OPPORTUNITY_SUGGEST (Paul review fix 1). On here so the suggest tests run, off in their own tests.
  vi.stubEnv('AEO_OPPORTUNITY_SUGGEST', '1')
  vi.mocked(chatJson).mockReset()
  vi.mocked(revalidatePath).mockClear()
  gate.override = null
  gate.last = null
  local.origin = 'https://staff.example.test'
  vi.mocked(listPeecPitches).mockReset()
  vi.mocked(readPeecPitch).mockReset()
  vi.mocked(readPeecDataWindow).mockReset().mockResolvedValue(null)
  // No engine has answers unless a test says so: the default is then today's rule.
  vi.mocked(readPeecEnginesWithData).mockReset().mockResolvedValue([])
  vi.mocked(readPeecVisibility).mockReset()
  vi.mocked(readMappedDemand).mockReset()
  signIn()
})
afterEach(() => vi.unstubAllEnvs())
afterAll(async () => local.pg.close())

it('guards direct saves and presentation writes by staff role, an Avenue Z email, and origin', async () => {
  const submitted = await request()
  vi.mocked(auth).mockResolvedValue(null as never)
  expect(await saveOpportunityVersionAction(submitted)).toMatchObject({ ok: false, error: 'Access denied.' })
  signIn('CLIENT_ADMIN')
  expect(await saveOpportunityVersionAction(submitted)).toMatchObject({ ok: false, error: 'Access denied.' })
  signIn('INTERNAL_ANALYST', 'staff@outside.example.test')
  expect(await markOpportunityPresentedAction(submitted.requestId)).toMatchObject({ ok: false, error: 'Access denied.' })
  signIn()
  local.origin = 'https://outside.example.test'
  expect(await saveOpportunityVersionAction(submitted)).toMatchObject({ ok: false, error: 'Access denied.' })
  expect(await savedVersionIds()).toEqual([])
})

it('lets any Avenue Z staff member on no list draft, save and present, but not run the admin sheet check', async () => {
  const newcomer = 'newcomer@avenuez.com'
  signIn('INTERNAL_ANALYST', newcomer)
  const created = await createDraftAction({ source: { kind: 'sample' }, prospect: typedProspect })
  expect(created).toMatchObject({ ok: true })
  const submitted = await request()
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  expect(await markOpportunityPresentedAction(submitted.requestId)).toEqual({ ok: true })
  expect(await getSavedVersion(submitted.requestId)).toMatchObject({ presentedBy: newcomer })
  expect(await checkModelSheetNowAction()).toEqual({ ok: false, error: 'Access denied.' })
})

it('saves and reopens the frozen report, and records the first presentation without changing it', async () => {
  const submitted = await request()
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  const saved = await getSavedVersion(submitted.requestId)
  expect(saved?.presentation).toEqual(makePresentation(prospect, initial, buildReport(SAMPLE_SOURCE, initial, MODEL_RATES), undefined, BUILTIN_RATES))
  // Audit finding 4: LTV 250 now gives a value. CPC 0 is an entered zero, so $0.00, never a dash.
  expect(saved?.presentation.report.results.High.values).toMatchObject({ visibility: '44.39%', search: '$0.00', revenue: '$2,609,020.85' })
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
  expect(await savedVersionIds()).toEqual(expect.arrayContaining([submitted.requestId, revision.requestId]))
})

it.each([6, 18, 24] as const)('saves a %i month forecast with its length, through the real gate', async (horizonMonths) => {
  const submitted = await request({ ...initial, horizonMonths })
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  // The gate judged this length, not a 12 month copy of it.
  const judged = gate.last as GateInput
  expect(Object.values(judged.results).map((r) => r.ramp.length)).toEqual(Array(3).fill(horizonMonths + 1))
  const stored = (await getSavedVersion(submitted.requestId))!.presentation
  expect(stored.inputs.horizonMonths).toBe(horizonMonths)
  expect(stored.report.months).toBe(horizonMonths)
})

it('a 12 sent by name saves with no length field, and a length changed after review is refused', async () => {
  const named = await request({ ...initial, horizonMonths: 12 })
  expect(named.inputs.horizonMonths).toBe(12)
  expect(await saveOpportunityVersionAction(named)).toEqual({ ok: true, id: named.requestId })
  const [row] = (await local.pg.query<{ inputs: object }>("select payload->'inputs' as inputs from aeo_opportunity_versions")).rows
  expect(Object.keys(row.inputs)).not.toContain('horizonMonths')

  const reviewedAt12 = await request()
  expect(await saveOpportunityVersionAction({ ...reviewedAt12, inputs: { ...initial, horizonMonths: 24 } }))
    .toMatchObject({ ok: false, error: expect.stringContaining('changed') })
  expect(await savedVersionIds()).toEqual([named.requestId])
})

it('rejects invalid or stale reviewed data before writing', async () => {
  const submitted = await request()
  expect(await saveOpportunityVersionAction({ ...submitted, inputs: { ...initial, costPerClick: -1 } })).toMatchObject({ ok: false })
  expect(await saveOpportunityVersionAction({ ...submitted, prospect: { ...prospect, domain: 'https://example.test/path' } })).toMatchObject({ ok: false })
  expect(await saveOpportunityVersionAction({ ...submitted, inputs: { ...initial, scenario: 'Base' } })).toMatchObject({ ok: false, error: expect.stringContaining('changed') })
  expect(await saveOpportunityVersionAction({ ...submitted, previousVersionId: randomUUID() })).toMatchObject({ ok: false, error: 'The earlier version is unavailable.' })
  expect(await savedVersionIds()).toHaveLength(0)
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
  expect(await savedVersionIds()).toHaveLength(2)
})

const HOUR = 3_600_000
const SECRET_TEXT = 'SECRET-PROMPT-TEXT'
const bad = 'The reviewed result has changed. Reload and review it again before saving.'
const different = 'This version was built on a different pitch. Start a new opportunity instead.'

function liveEvidence(pitchId = 'pitch-1', ageMs = 0): Evidence {
  const pitch = { id: pitchId, name: 'Pitch One', market: 'US', ownBrand: { id: 'b', name: 'Brand', domains: [] }, channels: [{ id: 'c1', description: 'ChatGPT' }] }
  const rows = ['a', 'b', 'c'].map((id, i) => ({ promptId: id, text: `${SECRET_TEXT}-${id}`, topic: 'T', archived: false, visibility: 0.25 * (i + 1), visibleChats: i + 1, totalChats: 4 }))
  const visibility = {
    source: 'Peec', projectId: pitchId, brand: pitch.ownBrand,
    scope: { country: 'US', startDate: '2026-11-24', endDate: '2026-11-24', channels: pitch.channels },
    retrievedAt: 'x', rows, observedCount: 3, zeroCount: 0, meanVisibility: 0.5, competitors: { status: 'none-tracked' as const },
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

/** A pitch setup at the evidence's revision, so the save's setup revision check (spec 5.3) passes unless a test moves it. */
async function seedSetup(pitchId: string, revision: number) {
  await local.pg.query(
    "insert into aeo_opportunity_pitch_setups (peec_project_id, scope, matches, revision, updated_by, updated_at) values ($1, $2::jsonb, '[]', $3, 'x', now()) on conflict do nothing",
    [pitchId, JSON.stringify({ startDate: '2026-11-24', endDate: '2026-11-24', channelIds: ['c1'], profoundMonth: '2026-10' }), revision],
  )
}

async function liveRequest(evidence: Evidence, over: { previousVersionId?: string; token?: string; inputs?: Assumptions; model?: typeof BUILTIN_RATES; draftId?: string; draftRevision?: number } = {}) {
  await seedSetup(evidence.pitch.id, evidence.setupRevision)
  const inputs = over.inputs ?? initial
  const model = over.model ?? BUILTIN_RATES
  const presentation = makePresentation(prospect, inputs, buildReport(liveReportSource(evidence), inputs, model.rates), savedSource(evidence, model.rates), model)
  return {
    requestId: randomUUID(), previousVersionId: over.previousVersionId, prospect, inputs,
    reviewed: await presentationFingerprint(presentation), evidence, token: over.token ?? await signEvidence(evidence, 'test-secret'),
    modelId: model.id, ...(over.draftId ? { draftId: over.draftId, draftRevision: over.draftRevision ?? 1 } : {}),
  }
}

it('saves a live version as version 2 with no prompt text and reopens it', async () => {
  const submitted = await liveRequest(liveEvidence())
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  const raw = (await local.pg.query<{ text: string }>('select payload::text as text from aeo_opportunity_versions')).rows[0].text
  expect(raw).not.toContain(SECRET_TEXT)
  const saved = await getSavedVersion(submitted.requestId)
  expect(saved?.presentation).toMatchObject({ version: 2, model: 'live-v1', source: { pitch: { id: 'pitch-1', name: 'Pitch One' }, setupRevision: 4, ahrefs: { requestCount: 0 } } })
  expect(saved?.presentation).toEqual(makePresentation(prospect, initial, buildReport(liveReportSource(submitted.evidence), initial, MODEL_RATES), savedSource(submitted.evidence, MODEL_RATES), BUILTIN_RATES))
  expect(await savedVersionIds()).toEqual([submitted.requestId])
})

it('refuses a tampered volume with the old token, and a missing signing secret', async () => {
  const submitted = await liveRequest(liveEvidence())
  const tampered = structuredClone(submitted.evidence)
  tampered.rows[0].profoundVolume = 999_999
  expect(await saveOpportunityVersionAction({ ...submitted, evidence: tampered })).toEqual({ ok: false, error: bad })
  expect(await saveOpportunityVersionAction({ ...submitted, token: 'a'.repeat(64) })).toEqual({ ok: false, error: bad })
  vi.stubEnv('AUTH_SECRET', '')
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: false, error: "Evidence signing isn't set up on this server. Tell engineering." })
  expect(await savedVersionIds()).toHaveLength(0)
})

it('refuses evidence 25 hours old and accepts 23 hours', async () => {
  expect(await saveOpportunityVersionAction(await liveRequest(liveEvidence('pitch-1', 25 * HOUR)))).toEqual({ ok: false, error: 'This evidence is more than a day old. Get it again.' })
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

it('still opens a version 1 row inserted as raw JSON', async () => {
  const id = randomUUID()
  const presentation = makePresentation(prospect, initial, buildReport(SAMPLE_SOURCE, initial, MODEL_RATES))
  await local.pg.query("insert into aeo_opportunity_runs (id, project, brand, domain, created_by) values ($1, 'p', 'b', 'example.test', $2)", [id, staff])
  await local.pg.query("insert into aeo_opportunity_versions (id, run_id, payload, fingerprint, saved_by, saved_at) values ($1, $1, $2::jsonb, 'f', $3, now())", [id, JSON.stringify(presentation), staff])
  expect((await getSavedVersion(id))?.presentation).toMatchObject({ version: 1, model: 'sample-v1' })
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
  expect(await savedVersionIds()).toHaveLength(0)
})

it('refuses a save reviewed on other rates with the reload message, and saves one on the accepted rates with them recorded', async () => {
  await acceptModel(sheetConfig)
  const stale = await request()
  const lines = await errorLines(async () => expect(await saveOpportunityVersionAction(stale)).toEqual({ ok: false, error: RELOAD }))
  expect(lines).toEqual(['[aeo-opportunity-model] save failed reason=model-changed'])
  expect(await savedVersionIds()).toHaveLength(0)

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
const peecPitch = { id: 'proj', name: 'Now Sports', market: 'US', ownBrand: { id: 'b', name: 'Brand', domains: ['brand.test'] }, channels: [{ id: 'c1', description: 'ChatGPT' }] }
const peecRow = (promptId: string) => ({ promptId, text: `PROMPT ${promptId}`, topic: 'T', archived: false, visibility: 0.5, visibleChats: 1, totalChats: 2 })
const visibilityOf = (rows: ReturnType<typeof peecRow>[]) => ({
  source: 'Peec', projectId: 'proj', brand: peecPitch.ownBrand,
  scope: { country: 'US', startDate: SCOPE.startDate, endDate: SCOPE.endDate, channels: peecPitch.channels },
  retrievedAt: 'x', rows, observedCount: rows.length, zeroCount: 0, meanVisibility: 0.5, competitors: { status: 'none-tracked' as const },
})
function peecReturns(rows: ReturnType<typeof peecRow>[]) {
  vi.mocked(readPeecPitch).mockResolvedValue(peecPitch as never)
  vi.mocked(readPeecVisibility).mockResolvedValue(visibilityOf(rows) as never)
}
const vendorCalls = () => [listPeecPitches, readPeecPitch, readPeecDataWindow, readPeecEnginesWithData, readPeecVisibility, readMappedDemand].reduce((n, fn) => n + vi.mocked(fn).mock.calls.length, 0)
const saveRequest = (over: Record<string, unknown> = {}) => ({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null }], ...over })

it('refuses every new action for signed-out, client, non Avenue Z and foreign-origin callers, with no vendor call', async () => {
  const calls: (() => Promise<unknown>)[] = [
    () => listPitchesAction(),
    () => openPitchAction('proj'),
    () => readPromptsAction({ projectId: 'proj', scope: SCOPE }),
    () => saveMatchesAction(saveRequest()),
    () => loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId: randomUUID(), draftRevision: 1 }),
  ]
  const setups: (() => void)[] = [
    () => vi.mocked(auth).mockResolvedValue(null as never),
    () => signIn('CLIENT_VIEWER'),
    () => signIn('CLIENT_ADMIN'),
    () => signIn('INTERNAL_ANALYST', 'staff@outside.example.test'),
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

it('names Profound, not Peec, when only the Profound month is refused, with no vendor call or save', async () => {
  const PROFOUND = 'Pick a Profound month that has already ended.'
  const thisMonth = new Date().toISOString().slice(0, 7)
  for (const profoundMonth of [thisMonth, '2099-01', '']) {
    const scope = { ...SCOPE, profoundMonth }
    expect(await readPromptsAction({ projectId: 'proj', scope })).toEqual({ ok: false, error: PROFOUND })
    expect(await saveMatchesAction(saveRequest({ scope }))).toEqual({ ok: false, error: PROFOUND })
  }
  // A Peec date problem alongside it still gets the Peec message, which names the dates.
  const both = { ...SCOPE, endDate: '2099-01-01', profoundMonth: thisMonth }
  expect(await readPromptsAction({ projectId: 'proj', scope: both })).toEqual({ ok: false, error: INVALID })
  expect(await saveMatchesAction(saveRequest({ scope: both }))).toEqual({ ok: false, error: INVALID })
  expect(vendorCalls()).toBe(0)
  expect(await readSetup('proj')).toBeNull()
})

it('asks for up to 20 engines when more than 20 are sent, with no vendor call or save', async () => {
  const PICK = 'Pick up to 20 AI engines, then Get evidence.'
  const many = Array.from({ length: 21 }, (_, i) => `c${i}`)
  const thisMonth = new Date().toISOString().slice(0, 7)
  // Too many engines alone, and too many engines with an unfinished Profound month: the engines are named first.
  for (const scope of [{ ...SCOPE, channelIds: many }, { ...SCOPE, channelIds: many, profoundMonth: thisMonth }]) {
    expect(await readPromptsAction({ projectId: 'proj', scope })).toEqual({ ok: false, error: PICK })
    expect(await saveMatchesAction(saveRequest({ scope }))).toEqual({ ok: false, error: PICK })
  }
  // Exactly 20 is allowed, so it is never refused for its engines.
  const twenty = { ...SCOPE, channelIds: many.slice(0, 20), endDate: '2099-01-01' }
  expect(await readPromptsAction({ projectId: 'proj', scope: twenty })).toEqual({ ok: false, error: INVALID })
  // A Peec date problem or a duplicate engine alongside too many engines still gets the Peec message.
  for (const scope of [{ ...SCOPE, channelIds: many, endDate: '2099-01-01' }, { ...SCOPE, channelIds: [...many, 'c0'] }]) {
    expect(await readPromptsAction({ projectId: 'proj', scope })).toEqual({ ok: false, error: INVALID })
    expect(await saveMatchesAction(saveRequest({ scope }))).toEqual({ ok: false, error: INVALID })
  }
  expect(vendorCalls()).toBe(0)
  expect(await readSetup('proj')).toBeNull()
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
  expect(await errorLines(() => loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId: randomUUID(), draftRevision: 1 })))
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
  vi.mocked(listPeecPitches).mockResolvedValue({ pitches: [{ id: 'b', name: 'Zed', market: 'GB' }, { id: 'a', name: 'alpha', market: 'US' }], leftOut: {} })
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await listPitchesAction()).toEqual({ ok: true, pitches: [{ id: 'a', name: 'alpha', market: 'US' }, { id: 'b', name: 'Zed', market: 'GB' }] })
  expect(log).not.toHaveBeenCalled()
  log.mockRestore()
  vi.mocked(listPeecPitches).mockRejectedValue(new EvidenceError('Peec', 'timeout'))
  expect(await listPitchesAction()).toEqual({ ok: false, error: 'Peec took too long. Try again.' })
})

it('logs how many ended pitches were left out for their country, by code and count only', async () => {
  vi.mocked(listPeecPitches).mockResolvedValue({ pitches: [{ id: 'a', name: 'alpha', market: 'US' }], leftOut: { DE: 2, FR: 1 } })
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  // Not an error: it happens on every list read while such a pitch exists.
  expect(await errorLines(() => listPitchesAction())).toEqual([])
  expect(info.mock.calls).toEqual([['[aeo-opportunity-model] list pitches left out countries=DE:2,FR:1']])
  info.mockRestore()
})

it("Check matches refuses a pitch whose country is no longer the draft's, and saves nothing", async () => {
  peecReturns([peecRow('p1')])
  vi.mocked(readPeecPitch).mockResolvedValue({ ...peecPitch, market: 'GB' } as never)
  const CHANGED = { ok: false, error: "This pitch's country is United Kingdom. Start a new opportunity to use it." }
  const lines = await errorLines(async () => {
    expect(await readPromptsAction({ projectId: 'proj', market: 'US', scope: SCOPE })).toEqual(CHANGED)
    expect(await saveMatchesAction(saveRequest({ market: 'US' }))).toEqual(CHANGED)
  })
  expect(lines).toEqual([
    '[aeo-opportunity-model] read prompts failed reason=country_changed',
    '[aeo-opportunity-model] save matches failed reason=country_changed',
  ])
  expect(readPeecVisibility).not.toHaveBeenCalled()
  expect(await readSetup('proj')).toBeNull()
  // The draft's own country is let through, and a tab from before this build sends none and works as it did.
  expect(await readPromptsAction({ projectId: 'proj', market: 'GB', scope: SCOPE })).toMatchObject({ ok: true })
  expect(await saveMatchesAction(saveRequest())).toMatchObject({ ok: true, revision: 1 })
  expect(await readPromptsAction({ projectId: 'proj', market: 'FR', scope: SCOPE })).toEqual({ ok: false, error: INVALID })
})

it('opens a new pitch with setup null, and a saved one with its setup', async () => {
  peecReturns([peecRow('p1')])
  expect(await openPitchAction('proj')).toEqual({
    ok: true, setup: null, defaultScope: defaultScope(['c1']),
    pitch: { id: 'proj', name: 'Now Sports', market: 'US', brand: { name: 'Brand', domains: ['brand.test'] }, channels: [{ id: 'c1', description: 'ChatGPT' }], enginesWithData: null },
  })
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [], staff })
  vi.mocked(readPeecDataWindow).mockClear()
  expect(await openPitchAction('proj')).toMatchObject({ ok: true, setup: { revision: 1, matches: [] }, defaultScope: null })
  // A saved scope is used as it is, so the pitch's data window is not read.
  expect(readPeecDataWindow).not.toHaveBeenCalled()
  vi.mocked(readPeecPitch).mockRejectedValue(new EvidenceError('Peec', 'invalid_scope'))
  expect(await openPitchAction('proj')).toEqual({ ok: false, error: "That Peec scope isn't valid for this pitch. Check the dates, engines and terms." })
})

// Click-through 2026-12-10: A Place for Mom's Peec data is from September, so 30 days ending yesterday found no prompts.
const WINDOW = { startDate: '2026-09-17', endDate: '2026-09-29' }

it("defaults a new pitch's scope to the days Peec has data for it", async () => {
  peecReturns([peecRow('p1')])
  vi.mocked(readPeecDataWindow).mockResolvedValue(WINDOW)
  expect(await openPitchAction('proj')).toMatchObject({ ok: true, setup: null, defaultScope: defaultScope(['c1'], undefined, WINDOW) })
  expect(vi.mocked(readPeecDataWindow).mock.calls[0][1]).toBe(peecPitch)
})

it('falls back to the last 30 days, with one log line, when the data window cannot be read', async () => {
  peecReturns([peecRow('p1')])
  vi.mocked(readPeecDataWindow).mockRejectedValue(new EvidenceError('Peec', 'timeout'))
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await openPitchAction('proj')).toMatchObject({ ok: true, setup: null, defaultScope: defaultScope(['c1']) })
  expect(spy.mock.calls).toEqual([['[aeo-opportunity-model] data window failed reason=timeout']])
  spy.mockRestore()
})

// Engine preselect (spec 3.2 and 4): the default scope starts on the engines that have answers.
const manyChannels = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `ch-${i}`, description: `Engine ${i}` }))
const pitchWith = (channels: { id: string; description: string }[]) => ({ ...peecPitch, channels })

it('a pitch with no setup opens with the engines that have answers', async () => {
  const channels = manyChannels(27)
  peecReturns([peecRow('p1')])
  vi.mocked(readPeecPitch).mockResolvedValue(pitchWith(channels) as never)
  vi.mocked(readPeecDataWindow).mockResolvedValue(WINDOW)
  vi.mocked(readPeecEnginesWithData).mockResolvedValue(['ch-5'])
  expect(await openPitchAction('proj')).toMatchObject({ ok: true, defaultScope: { channelIds: ['ch-5'] }, pitch: { enginesWithData: ['ch-5'] } })
  expect(vi.mocked(readPeecEnginesWithData).mock.calls[0][2]).toEqual(WINDOW)
})

it('a saved scope makes no engines read and returns enginesWithData null', async () => {
  peecReturns([peecRow('p1')])
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [], staff })
  expect(await openPitchAction('proj')).toMatchObject({ ok: true, defaultScope: null, pitch: { enginesWithData: null } })
  expect(readPeecEnginesWithData).not.toHaveBeenCalled()
})

it("a failed engines read keeps today's default, returns null, and logs one line with the pitch id", async () => {
  peecReturns([peecRow('p1')])
  vi.mocked(readPeecPitch).mockResolvedValue(pitchWith(manyChannels(27)) as never)
  vi.mocked(readPeecDataWindow).mockResolvedValue(WINDOW)
  vi.mocked(readPeecEnginesWithData).mockRejectedValue(new EvidenceError('Peec', 'timeout'))
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await openPitchAction('proj')).toMatchObject({ ok: true, defaultScope: { channelIds: [], ...WINDOW }, pitch: { enginesWithData: null } })
  expect(spy).toHaveBeenCalledTimes(1)
  const line = String(spy.mock.calls[0][0])
  expect(line.startsWith('[aeo-opportunity-model] engines with data failed reason=')).toBe(true)
  expect(line).toContain('project=proj')
  spy.mockRestore()
})

it('an engine not in the pitch fails the read, and the open still succeeds with today\'s default', async () => {
  peecReturns([peecRow('p1')])
  vi.mocked(readPeecDataWindow).mockResolvedValue(WINDOW)
  vi.mocked(readPeecEnginesWithData).mockRejectedValue(new EvidenceError('Peec', 'invalid_response'))
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await openPitchAction('proj')).toMatchObject({ ok: true, defaultScope: defaultScope(['c1'], undefined, WINDOW), pitch: { enginesWithData: null } })
  expect(String(spy.mock.calls[0][0])).toContain('invalid_response')
  spy.mockRestore()
})

it('no window found means no engines read', async () => {
  peecReturns([peecRow('p1')])
  expect(await openPitchAction('proj')).toMatchObject({ ok: true, pitch: { enginesWithData: null } })
  expect(readPeecEnginesWithData).not.toHaveBeenCalled()
})

it('suggest with no saved setup uses the same default engines', async () => {
  peecReturns([peecRow('p1')])
  vi.mocked(readPeecPitch).mockResolvedValue(pitchWith(manyChannels(27)) as never)
  vi.mocked(readPeecDataWindow).mockResolvedValue(WINDOW)
  vi.mocked(readPeecEnginesWithData).mockResolvedValue(['ch-5'])
  vi.mocked(chatJson).mockResolvedValue(answer({ p1: 'protein powder' }) as never)
  expect(await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' })).toMatchObject({ ok: true, revision: 1 })
  expect(vi.mocked(readPeecVisibility).mock.calls[0][2]).toMatchObject({ channelIds: ['ch-5'] })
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
    profound: [], ahrefs: null, profoundStats: { kept: 0, asked: 0 }, rows: kept.map((m) => ({ ...m, profoundVolume: 100, ahrefsVolume: null, ahrefsQueried: false })),
  })) as never)
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  try {
    const result = await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId: await pitchDraft(), draftRevision: 1 })
    if (!result.ok) throw new Error(result.error)
    expect(result.droppedMatches).toBe(1)
    expect(result.promptText).toMatchObject({ p1: 'PROMPT p1' })
    expect(await verifyEvidence(result.evidence, result.token)).toBe(true)
    expect(JSON.stringify(result.evidence)).not.toContain('PROMPT p1')
  } finally {
    info.mockRestore()
  }
})

it('a failed competitor call still loads, unavailable, and logs one code line with the project id only (Task 4 fix, option B)', async () => {
  peecReturns([peecRow('p1'), peecRow('p2')])
  vi.mocked(readPeecVisibility).mockResolvedValue({ ...visibilityOf([peecRow('p1'), peecRow('p2')]), competitors: { status: 'unavailable', code: 'incomplete' } } as never)
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: staff }], staff })
  vi.mocked(readMappedDemand).mockImplementation((async (kept: { promptId: string }[]) => ({
    profound: [], ahrefs: null, profoundStats: { kept: 0, asked: 0 }, rows: kept.map((m) => ({ ...m, profoundVolume: 100, ahrefsVolume: null, ahrefsQueried: false })),
  })) as never)
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  try {
    let result: Awaited<ReturnType<typeof loadOpportunityEvidenceAction>> | undefined
    const lines = await errorLines(async () => { result = await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId: await pitchDraft(), draftRevision: 1 }) })
    if (!result?.ok) throw new Error('the load should stand')
    expect(result.evidence.competitors).toEqual({ status: 'unavailable' })
    expect(lines).toEqual(['[aeo-opportunity-model] load competitors failed reason=incomplete project=proj'])
  } finally {
    info.mockRestore()
  }
})

it('checks the signing secret before any vendor call, and maps a stale revision', async () => {
  const draftId = await pitchDraft()
  vi.stubEnv('AUTH_SECRET', '')
  expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId, draftRevision: 1 })).toEqual({ ok: false, error: "Evidence signing isn't set up on this server. Tell engineering." })
  expect(vendorCalls()).toBe(0)
  vi.stubEnv('AUTH_SECRET', 'test-secret')
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId, draftRevision: 1 })).toEqual({ ok: false, error: 'These matches changed. Reload them.' })
  } finally {
    err.mockRestore()
  }
})

// ---- drafts, hub list, suggest and the draft side of load and save (spec 9 table, 5.3, 6.3) ----
const DRAFT_INPUT = 'Check the prospect details and assumptions before saving.'
const PROSPECT_COPY = 'Enter a project name, brand name, and domain such as example.com.'
const CORRUPT = "This draft can't be opened. Delete it and start again."
const DRAFT_DELETE = 'Could not delete the draft. Try again.'
const LIST_FAILED = 'Could not load the list. Try again.'
const TERMS_CHANGED = 'The matches or settings for this pitch changed after these numbers were loaded. Get evidence again to update them.'
const NO_TERMS = 'No search terms yet. Add some under Check matches, then Get evidence.'
const PICK_ENGINES = 'Pick up to 20 AI engines, then Get evidence.'
// Round A (Thomas, 2026-12-08), word for word.
const DRAFT_DELETED = 'This draft was deleted. Start a new one from the hub.'
const AUTOSAVE_INPUT = 'Check the prospect details and assumptions.'
const GET_EVIDENCE_FIRST = 'Get evidence before saving.'
const SUGGEST_FAILED = "Search terms couldn't be suggested right now. You can add them under Check matches."
const OUT_OF_CREDIT = "Search terms couldn't be suggested: this tool's ChatGPT account is out of credit. Contact Thomas to turn it back on. Until then, you can add search terms yourself under Check matches."
const KEY_BROKEN = "Search terms couldn't be suggested: this tool's ChatGPT key isn't working. Contact Thomas to fix it. Until then, you can add search terms yourself under Check matches."
const GENERIC_LOAD = 'Could not load the evidence. Try again.'
const OPPORTUNITY = '/tools/new-business/aeo-opportunity-model'
const typedProspect = { project: '  Pitch One ', brand: 'Brand', domain: 'Example.TEST', market: 'US' as const }
const typedInputs = { lifts: { Low: '10', Base: '2', High: '' }, lifetimeRevenue: '', costPerClick: '1.5', scenario: 'Base' as const }

async function pitchDraft(pitchId = 'proj', runId?: string) {
  const created = await createDraftAction({ source: { kind: 'pitch', pitchId }, prospect: typedProspect, ...(runId ? { runId } : {}) })
  if (!created.ok) throw new Error(created.error)
  return created.draftId
}
async function sampleDraft() {
  const created = await createDraftAction({ source: { kind: 'sample' }, prospect: typedProspect })
  if (!created.ok) throw new Error(created.error)
  return created.draftId
}
const revalidated = () => vi.mocked(revalidatePath).mock.calls.map((call) => call[0])
const answer = (terms: Record<string, string>) => ({ value: { terms: Object.entries(terms).map(([id, term]) => ({ id, term })) }, modelServed: 'm', requestId: null, usage: { input: 0, cached: 0, output: 0, reasoning: 0 } })
const corrupt = (id: string) => local.pg.query(`update aeo_opportunity_drafts set prospect = '{"bad":1}' where id = $1`, [id])

it('refuses every draft action without access, with no write, no vendor and no OpenAI call', async () => {
  const draftId = await pitchDraft()
  vi.mocked(revalidatePath).mockClear()
  const calls: (() => Promise<unknown>)[] = [
    () => createDraftAction({ source: { kind: 'sample' }, prospect: typedProspect }),
    () => updateDraftAction({ draftId, revision: 1, inputs: typedInputs }),
    () => deleteDraftAction({ draftId }),
    () => listOpportunitiesAction({ tab: 'all' }),
    () => suggestMatchesAction({ draftId, pitchId: 'proj' }),
    () => loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId, draftRevision: 1 }),
  ]
  const setups: (() => void)[] = [
    () => vi.mocked(auth).mockResolvedValue(null as never),
    () => signIn('CLIENT_VIEWER'),
    () => signIn('CLIENT_ADMIN'),
    () => signIn('INTERNAL_ANALYST', 'staff@outside.example.test'),
    () => { signIn(); local.origin = 'https://outside.example.test' },
  ]
  for (const setup of setups) {
    local.origin = 'https://staff.example.test'
    setup()
    for (const call of calls) expect(await call()).toEqual({ ok: false, error: 'Access denied.' })
  }
  expect(vendorCalls()).toBe(0)
  expect(chatJson).not.toHaveBeenCalled()
  expect(revalidatePath).not.toHaveBeenCalled()
  expect((await local.pg.query('select id, revision from aeo_opportunity_drafts')).rows).toEqual([{ id: draftId, revision: 1 }])
})

it('creates a draft at the prospect step from a half-typed prospect, and returns the open draft for a run that has one', async () => {
  const created = await createDraftAction({ source: { kind: 'pitch', pitchId: 'proj' }, prospect: { project: '', brand: 'Br', domain: 'exa', market: 'US' } })
  expect(created).toEqual({ ok: true, draftId: expect.any(String), revision: 1 })
  if (!created.ok) return
  expect(await getDraft(created.draftId)).toMatchObject({ runId: null, source: { kind: 'pitch', pitchId: 'proj' }, step: 'prospect', prospect: { domain: 'exa' }, revision: 1, updatedBy: staff })
  expect(revalidated()).toEqual([OPPORTUNITY, `${OPPORTUNITY}/saved`])

  const saved = await request()
  expect(await saveOpportunityVersionAction(saved)).toMatchObject({ ok: true })
  const first = await createDraftAction({ source: { kind: 'sample' }, prospect: typedProspect, runId: saved.requestId })
  const second = await createDraftAction({ source: { kind: 'sample' }, prospect: typedProspect, runId: saved.requestId })
  expect(first).toMatchObject({ ok: true, revision: 1 })
  expect(second).toEqual(first)
})

it('refuses a malformed create with the assumptions copy and writes nothing', async () => {
  for (const bad of [
    { source: { kind: 'sample' }, prospect: { ...typedProspect, market: 'UK' } },
    { source: { kind: 'pitch', pitchId: 'proj\nresult=ok' }, prospect: typedProspect },
    { source: { kind: 'other' }, prospect: typedProspect },
    { source: { kind: 'sample' }, prospect: typedProspect, runId: 'not-a-uuid' },
    { source: { kind: 'sample' }, prospect: { ...typedProspect, brand: 'b'.repeat(121) } },
    null,
  ]) expect(await createDraftAction(bad)).toEqual({ ok: false, error: DRAFT_INPUT })
  expect((await local.pg.query('select id from aeo_opportunity_drafts')).rows).toHaveLength(0)
})

it('updates a draft on its revision, answers conflict for a stale revision and deleted for a missing draft, with nothing changed', async () => {
  const draftId = await pitchDraft()
  vi.mocked(revalidatePath).mockClear()
  expect(await updateDraftAction({ draftId, revision: 1, inputs: typedInputs })).toEqual({ ok: true, revision: 2 })
  expect((await getDraft(draftId))?.inputs).toEqual(typedInputs)
  expect(revalidated()).toEqual([OPPORTUNITY, `${OPPORTUNITY}/saved`])
  expect(await updateDraftAction({ draftId, revision: 1, inputs: { ...typedInputs, costPerClick: '9' } })).toEqual({ ok: false, error: 'conflict' })
  expect(await getDraft(draftId)).toMatchObject({ inputs: typedInputs, revision: 2 })
  // C1: a draft that no longer exists answers its own copy, on the inputs path and on the step path.
  expect(await updateDraftAction({ draftId: randomUUID(), revision: 1, inputs: typedInputs })).toEqual({ ok: false, error: DRAFT_DELETED })
  expect(await updateDraftAction({ draftId: randomUUID(), revision: 1, step: 'evidence' })).toEqual({ ok: false, error: DRAFT_DELETED })
  // C2: the autosave's refusal of a malformed write.
  expect(await updateDraftAction({ draftId, revision: 2, inputs: { ...typedInputs, scenario: 'Mid' } })).toEqual({ ok: false, error: AUTOSAVE_INPUT })
  expect(await updateDraftAction({ draftId, revision: 0, inputs: typedInputs })).toEqual({ ok: false, error: AUTOSAVE_INPUT })
  expect(await updateDraftAction({ draftId, revision: 2, step: 'done' })).toEqual({ ok: false, error: AUTOSAVE_INPUT })
  expect((await getDraft(draftId))?.revision).toBe(2)
  // A draft deleted after the page loaded: the same stale-looking write now answers deleted.
  await deleteDraftAction({ draftId })
  expect(await updateDraftAction({ draftId, revision: 2, inputs: typedInputs })).toEqual({ ok: false, error: DRAFT_DELETED })
})

it('C1: a missed write whose recheck read fails answers conflict, writes nothing and logs a code only', async () => {
  const draftId = await pitchDraft()
  await corrupt(draftId)
  const lines = await errorLines(async () => {
    expect(await updateDraftAction({ draftId, revision: 7, inputs: typedInputs })).toEqual({ ok: false, error: 'conflict' })
  })
  expect(lines).toContain('[aeo-opportunity-model] update draft failed reason=draft-recheck code=draft-parse')
  for (const line of lines) expect(line).not.toMatch(/Pitch One|Brand|example|@/)
  expect((await local.pg.query<{ revision: number }>('select revision from aeo_opportunity_drafts where id = $1', [draftId])).rows).toEqual([{ revision: 1 }])
})

it('checks the whole prospect only when the draft leaves step 1, and stores it trimmed', async () => {
  const draftId = await pitchDraft()
  const half = { project: 'P', brand: '', domain: 'exa', market: 'US' as const }
  expect(await updateDraftAction({ draftId, revision: 1, prospect: half })).toEqual({ ok: true, revision: 2 })
  expect(await updateDraftAction({ draftId, revision: 2, step: 'evidence' })).toEqual({ ok: false, error: PROSPECT_COPY })
  expect(await updateDraftAction({ draftId, revision: 2, step: 'evidence', prospect: { ...typedProspect, domain: 'https://example.test/x' } })).toEqual({ ok: false, error: PROSPECT_COPY })
  expect(await getDraft(draftId)).toMatchObject({ step: 'prospect', prospect: half, revision: 2 })
  expect(await updateDraftAction({ draftId, revision: 2, step: 'evidence', prospect: typedProspect })).toEqual({ ok: true, revision: 3 })
  expect(await getDraft(draftId)).toMatchObject({ step: 'evidence', prospect: { project: 'Pitch One', brand: 'Brand', domain: 'example.test', market: 'US' } })
  // Past step 1, a prospect write is checked too, and going back to step 1 is not.
  expect(await updateDraftAction({ draftId, revision: 3, prospect: half })).toEqual({ ok: false, error: PROSPECT_COPY })
  expect(await updateDraftAction({ draftId, revision: 3, step: 'prospect', prospect: half })).toEqual({ ok: true, revision: 4 })
})

it('moving a pitch draft past Evidence compares its stored evidence with the setup revision, from the database only (R22)', async () => {
  const draftId = await pitchDraft()
  expect(await updateDraftAction({ draftId, revision: 1, step: 'evidence', prospect: typedProspect })).toEqual({ ok: true, revision: 2 })
  const evidence = liveEvidence('proj')
  expect(await setDraftEvidence({ id: draftId, revision: 2, evidence, token: await signEvidence(evidence), staff })).toEqual({ revision: 3 })
  // The evidence was loaded on setup revision 4. Someone saved matches since, so the pitch is at 5.
  await seedSetup('proj', 5)
  const lines = await errorLines(async () => {
    expect(await updateDraftAction({ draftId, revision: 3, step: 'assumptions' })).toEqual({ ok: false, error: TERMS_CHANGED })
    expect(await updateDraftAction({ draftId, revision: 3, step: 'results' })).toEqual({ ok: false, error: TERMS_CHANGED })
  })
  expect(lines).toEqual(Array(2).fill('[aeo-opportunity-model] update draft failed reason=setup-changed'))
  expect(await getDraft(draftId)).toMatchObject({ step: 'evidence', revision: 3 })
  // Matching revisions write.
  await local.pg.query('update aeo_opportunity_pitch_setups set revision = 4 where peec_project_id = $1', ['proj'])
  expect(await updateDraftAction({ draftId, revision: 3, step: 'assumptions' })).toEqual({ ok: true, revision: 4 })
  expect(await getDraft(draftId)).toMatchObject({ step: 'assumptions', revision: 4 })
  // A setup that is gone no longer matches.
  await local.pg.query('delete from aeo_opportunity_pitch_setups')
  expect(await updateDraftAction({ draftId, revision: 4, step: 'results' })).toEqual({ ok: false, error: TERMS_CHANGED })
  expect(vendorCalls()).toBe(0)
  expect(chatJson).not.toHaveBeenCalled()
})

it('a sample draft and a pitch draft with no evidence move past Evidence with no setup check', async () => {
  const sampleId = await sampleDraft()
  expect(await updateDraftAction({ draftId: sampleId, revision: 1, step: 'evidence', prospect: typedProspect })).toEqual({ ok: true, revision: 2 })
  expect(await updateDraftAction({ draftId: sampleId, revision: 2, step: 'assumptions' })).toEqual({ ok: true, revision: 3 })
  const draftId = await pitchDraft()
  expect(await updateDraftAction({ draftId, revision: 1, step: 'evidence', prospect: typedProspect })).toEqual({ ok: true, revision: 2 })
  expect(await updateDraftAction({ draftId, revision: 2, step: 'assumptions' })).toEqual({ ok: true, revision: 3 })
  expect((await local.pg.query('select 1 from aeo_opportunity_pitch_setups')).rows).toHaveLength(0)
  expect(vendorCalls()).toBe(0)
})

it('answers a corrupt draft with the plain copy on update, suggest and load, and a save still lands', async () => {
  const draftId = await pitchDraft()
  await corrupt(draftId)
  const lines = await errorLines(async () => {
    expect(await updateDraftAction({ draftId, revision: 1, step: 'evidence' })).toEqual({ ok: false, error: CORRUPT })
    expect(await suggestMatchesAction({ draftId, pitchId: 'proj' })).toEqual({ ok: false, error: CORRUPT })
    expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId, draftRevision: 1 })).toEqual({ ok: false, error: CORRUPT })
    const submitted = await liveRequest(liveEvidence(), { draftId })
    expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  })
  expect(vendorCalls()).toBe(0)
  expect(chatJson).not.toHaveBeenCalled()
  for (const line of lines) expect(line).not.toMatch(/Pitch One|Brand|example|@/)
  expect(lines).toContain(`[aeo-opportunity-model] save kept its draft reason=draft-parse draft=${draftId} run=none`)
  expect((await local.pg.query('select id from aeo_opportunity_drafts')).rows).toEqual([{ id: draftId }])
})

it('deletes a draft, again harmlessly, and refuses a malformed id', async () => {
  const draftId = await pitchDraft()
  vi.mocked(revalidatePath).mockClear()
  expect(await deleteDraftAction({ draftId })).toEqual({ ok: true })
  expect(await getDraft(draftId)).toBeNull()
  expect(await deleteDraftAction({ draftId })).toEqual({ ok: true })
  expect(revalidated()).toEqual([OPPORTUNITY, `${OPPORTUNITY}/saved`, OPPORTUNITY, `${OPPORTUNITY}/saved`])
  expect(await deleteDraftAction({ draftId: 'x' })).toEqual({ ok: false, error: DRAFT_DELETE })
  signIn('INTERNAL_ADMIN', teammate)
  const other = await pitchDraft()
  signIn()
  expect(await deleteDraftAction({ draftId: other })).toEqual({ ok: true })
})

it('lists the hub, and answers a bad request or a failed read without throwing', async () => {
  const draftId = await pitchDraft()
  const listed = await listOpportunitiesAction({ tab: 'drafts', q: 'brand' })
  expect(listed).toMatchObject({ ok: true, rows: [{ kind: 'draft', id: draftId, status: 'Draft' }], counts: { all: 1, drafts: 1, saved: 0, presented: 0 }, next: null })
  expect(await listOpportunitiesAction({ tab: 'all', before: { updatedAt: '2000-01-01T00:00:00.000Z', id: randomUUID() } })).toMatchObject({ ok: true, rows: [] })
  for (const bad of [
    { tab: 'all', before: { updatedAt: 'yesterday', id: randomUUID() } },
    { tab: 'all', before: { updatedAt: '2026-12-08T10:00:00.000Z', id: 'x' } },
    { tab: 'archived' },
    { tab: 'all', q: 5 },
    undefined,
  ]) expect(await listOpportunitiesAction(bad)).toEqual({ ok: false, error: LIST_FAILED })
  await local.pg.exec('alter table aeo_opportunity_drafts rename to aeo_opportunity_drafts_gone')
  try {
    const lines = await errorLines(async () => expect(await listOpportunitiesAction({ tab: 'all' })).toEqual({ ok: false, error: LIST_FAILED }))
    expect(lines).toEqual([expect.stringMatching(/^\[aeo-opportunity-model\] list opportunities failed reason=\S+$/)])
  } finally {
    await local.pg.exec('alter table aeo_opportunity_drafts_gone rename to aeo_opportunity_drafts')
  }
})

// suggest
it('refuses suggest for a sample draft or a draft of another pitch, with no Peec, OpenAI or setup write', async () => {
  peecReturns([peecRow('p1')])
  expect(await suggestMatchesAction({ draftId: await sampleDraft(), pitchId: 'proj' })).toEqual({ ok: false, error: INVALID })
  expect(await suggestMatchesAction({ draftId: await pitchDraft('other'), pitchId: 'proj' })).toEqual({ ok: false, error: INVALID })
  expect(await suggestMatchesAction({ draftId: 'x', pitchId: 'proj' })).toEqual({ ok: false, error: INVALID })
  expect(await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj x' })).toEqual({ ok: false, error: INVALID })
  expect(await suggestMatchesAction({ draftId: randomUUID(), pitchId: 'proj' })).toEqual({ ok: false, error: DRAFT_DELETED })
  expect(vendorCalls()).toBe(0)
  expect(chatJson).not.toHaveBeenCalled()
  expect(await readSetup('proj')).toBeNull()
})

it('Paul review fix 1: with AEO_OPPORTUNITY_SUGGEST off and no stored term, answers the no-terms copy and nothing reaches the chat', async () => {
  vi.stubEnv('AEO_OPPORTUNITY_SUGGEST', '')
  peecReturns([peecRow('p1'), peecRow('p2')])
  vi.mocked(chatJson).mockResolvedValue(answer({ p1: 'protein powder', p2: 'whey protein' }) as never)
  expect(await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' })).toEqual({ ok: false, error: NO_TERMS })
  expect(chatJson).not.toHaveBeenCalled()
  expect(await readSetup('proj')).toBeNull()
})

it('Paul review fix 1: with AEO_OPPORTUNITY_SUGGEST off, the stored terms carry the load and the rest need a term, with no chat', async () => {
  vi.stubEnv('AEO_OPPORTUNITY_SUGGEST', '0')
  peecReturns([peecRow('p1'), peecRow('p2')])
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: staff }], staff })
  expect(await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' })).toEqual({ ok: true, revision: 1, suggested: 0, checked: 1, needsTerm: 1, failed: null })
  expect(chatJson).not.toHaveBeenCalled()
  expect((await readSetup('proj'))?.revision).toBe(1)
})

it("suggest saves a new pitch's scope on the days Peec has data for it", async () => {
  peecReturns([peecRow('p1')])
  vi.mocked(readPeecDataWindow).mockResolvedValue(WINDOW)
  vi.mocked(chatJson).mockResolvedValue(answer({ p1: 'protein powder' }) as never)
  expect(await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' })).toMatchObject({ ok: true, revision: 1 })
  expect((await readSetup('proj'))?.scope).toMatchObject({ ...WINDOW, channelIds: ['c1'] })
})

it('suggests on the default scope when the pitch has no setup and returns counts only', async () => {
  peecReturns([peecRow('p1'), peecRow('p2')])
  vi.mocked(chatJson).mockResolvedValue(answer({ p1: 'protein powder', p2: 'whey protein' }) as never)
  const draftId = await pitchDraft()
  vi.mocked(revalidatePath).mockClear()
  const result = await suggestMatchesAction({ draftId, pitchId: 'proj' })
  expect(result).toEqual({ ok: true, revision: 1, suggested: 2, checked: 0, needsTerm: 0, failed: null })
  expect(JSON.stringify(result)).not.toMatch(/protein|PROMPT/)
  const setup = await readSetup('proj')
  expect(setup?.scope).toEqual(defaultScope(['c1']))
  expect(setup?.matches).toEqual([
    { promptId: 'p1', profoundTerm: 'protein powder', ahrefsKeyword: 'protein powder', status: 'suggested', checkedBy: null },
    { promptId: 'p2', profoundTerm: 'whey protein', ahrefsKeyword: 'whey protein', status: 'suggested', checkedBy: null },
  ])
  // Suggest writes the pitch's setup, not the draft, so the hub is unchanged.
  expect(revalidated()).not.toContain(OPPORTUNITY)
})

it('suggests on the saved scope when there is one', async () => {
  peecReturns([peecRow('p1')])
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [], staff })
  vi.mocked(chatJson).mockResolvedValue(answer({ p1: 'protein' }) as never)
  expect(await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' })).toMatchObject({ ok: true, revision: 2, suggested: 1 })
  expect(vi.mocked(readPeecVisibility).mock.calls[0][2]).toEqual({ startDate: SCOPE.startDate, endDate: SCOPE.endDate, channelIds: SCOPE.channelIds })
  expect((await readSetup('proj'))?.scope).toEqual(SCOPE)
})

it('on an OpenAI failure keeps the stored matches, passes the 6.3 copy through and logs the code only', async () => {
  peecReturns([peecRow('p1'), peecRow('p2')])
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: staff }], staff })
  vi.mocked(chatJson).mockRejectedValue(new OpenAiError('openai-billing', 429, null, null))
  let result: unknown
  const lines = await errorLines(async () => { result = await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' }) })
  expect(result).toEqual({ ok: true, revision: 1, suggested: 0, checked: 1, needsTerm: 1, failed: OUT_OF_CREDIT })
  expect(lines).toEqual(['[aeo-opportunity-model] suggest failed reason=openai-billing project=proj prompts=1'])
})

it('a passing OpenAI failure passes the 6.3 copy through', async () => {
  peecReturns([peecRow('p1'), peecRow('p2')])
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: staff }], staff })
  vi.mocked(chatJson).mockRejectedValue(new OpenAiError('openai-unavailable', 503, null, null))
  let result: unknown
  await errorLines(async () => { result = await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' }) })
  expect(result).toMatchObject({ ok: true, failed: SUGGEST_FAILED })
})

// A new pitch has no stored terms, so out of credit there means every prompt ends without one. The refusal must still
// say to contact Thomas, not the no-terms copy, or the person using the tool never learns why (2026-12-14).
it.each([
  ['openai-billing', 429, OUT_OF_CREDIT],
  ['openai-auth', 401, KEY_BROKEN],
] as const)('when every prompt ends without a term because of %s, answers the contact copy instead of the no-terms copy', async (code, status, message) => {
  peecReturns([peecRow('p1'), peecRow('p2')])
  vi.mocked(chatJson).mockRejectedValue(new OpenAiError(code, status, null, null))
  const lines = await errorLines(async () => expect(await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' })).toEqual({ ok: false, error: message }))
  expect(lines).toContain('[aeo-opportunity-model] suggest failed reason=no_terms')
  expect(readMappedDemand).not.toHaveBeenCalled()
})

it('when every prompt ends without a term, answers the no-terms copy so no load is made', async () => {
  peecReturns([peecRow('p1'), peecRow('p2')])
  vi.mocked(chatJson).mockRejectedValue(new OpenAiError('openai-unavailable', 503, null, null))
  await errorLines(async () => expect(await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' })).toEqual({ ok: false, error: NO_TERMS }))
  expect(readMappedDemand).not.toHaveBeenCalled()
})

it('asks for engines when the pitch has more than 20 and no saved setup, with no OpenAI call', async () => {
  const channels = Array.from({ length: 21 }, (_, i) => ({ id: `c${i}`, description: `Engine ${i}` }))
  vi.mocked(readPeecPitch).mockResolvedValue({ ...peecPitch, channels } as never)
  expect(await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' })).toEqual({ ok: false, error: PICK_ENGINES })
  expect(chatJson).not.toHaveBeenCalled()
  expect(await readSetup('proj')).toBeNull()
})

it('maps a Peec failure to its message, and a setup read or write error to the plain copy without throwing', async () => {
  vi.mocked(readPeecPitch).mockRejectedValue(new EvidenceError('Peec', 'timeout'))
  await errorLines(async () => expect(await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' })).toEqual({ ok: false, error: 'Peec took too long. Try again.' }))
  peecReturns([peecRow('p1')])
  await local.pg.exec(`insert into aeo_opportunity_pitch_setups (peec_project_id, scope, matches, revision, updated_by, updated_at) values ('proj', '{"bad":1}', '[]', 1, 'x', now())`)
  const lines = await errorLines(async () => expect(await suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' })).toEqual({ ok: false, error: GENERIC_LOAD }))
  expect(lines).toEqual(['[aeo-opportunity-model] suggest failed reason=ZodError'])
  expect(chatJson).not.toHaveBeenCalled()
})

it('runs its OpenAI calls together, so a slow OpenAI costs one call, not three', async () => {
  peecReturns(Array.from({ length: 120 }, (_, i) => peecRow(`p${i}`)))
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let started = 0
  vi.mocked(chatJson).mockImplementation((async (o: { user: { questions: { id: string }[] } }) => {
    started++
    await gate
    return answer(Object.fromEntries(o.user.questions.map((q) => [q.id, 'protein powder'])))
  }) as never)
  const pending = suggestMatchesAction({ draftId: await pitchDraft(), pitchId: 'proj' })
  await vi.waitFor(() => expect(started).toBe(3))
  release()
  expect(await pending).toMatchObject({ ok: true, suggested: 120, needsTerm: 0 })
})

// load
it('loads evidence into the draft and returns its new revision', async () => {
  peecReturns([peecRow('p1')])
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: staff }], staff })
  vi.mocked(readMappedDemand).mockImplementation((async (kept: { promptId: string }[]) => ({
    profound: [], ahrefs: null, profoundStats: { kept: 0, asked: 0 }, rows: kept.map((m) => ({ ...m, profoundVolume: 100, ahrefsVolume: null, ahrefsQueried: false })),
  })) as never)
  const draftId = await pitchDraft()
  vi.mocked(revalidatePath).mockClear()
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  try {
    const result = await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId, draftRevision: 1 })
    if (!result.ok) throw new Error(result.error)
    expect(result.revision).toBe(2)
    const draft = await getDraft(draftId)
    expect(draft).toMatchObject({ evidence: result.evidence, token: result.token, revision: 2, updatedBy: staff })
    expect(JSON.stringify(draft?.evidence)).not.toContain('PROMPT')
    expect(revalidated()).toEqual([OPPORTUNITY, `${OPPORTUNITY}/saved`])
  } finally {
    info.mockRestore()
  }
})

// Countries (spec 2026-12-15-aeo-opportunity-horizon-market-design.md, section 4).
it('a UK pitch loads, saves and reopens as the UK, and a tampered country is refused', async () => {
  peecReturns([peecRow('p1')])
  vi.mocked(readPeecPitch).mockResolvedValue({ ...peecPitch, market: 'GB' } as never)
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: staff }], staff })
  vi.mocked(readMappedDemand).mockImplementation((async (kept: { promptId: string }[]) => ({
    profound: [], ahrefs: null, profoundStats: { kept: 0, asked: 0 }, rows: kept.map((m) => ({ ...m, profoundVolume: 100, ahrefsVolume: null, ahrefsQueried: false })),
  })) as never)
  const uk = { ...prospect, market: 'GB' as const }
  const created = await createDraftAction({ source: { kind: 'pitch', pitchId: 'proj' }, prospect: uk })
  if (!created.ok) throw new Error(created.error)
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  const loaded = await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId: created.draftId, draftRevision: 1 })
  info.mockRestore()
  if (!loaded.ok) throw new Error(loaded.error)
  expect(vi.mocked(readMappedDemand).mock.calls[0][1]).toEqual({ market: 'GB', month: SCOPE.profoundMonth })
  const request = async (market: 'US' | 'GB') => {
    const named = { ...prospect, market }
    const built = makePresentation(named, initial, buildReport(liveReportSource(loaded.evidence), initial, MODEL_RATES), savedSource(loaded.evidence, MODEL_RATES), BUILTIN_RATES)
    return { requestId: randomUUID(), prospect: named, inputs: initial, reviewed: await presentationFingerprint(built), evidence: loaded.evidence, token: loaded.token, modelId: BUILTIN_RATES.id }
  }
  const wrong = await request('US')
  const lines = await errorLines(async () => expect(await saveOpportunityVersionAction(wrong)).toMatchObject({ ok: false }))
  expect(lines.join()).toContain('market')
  expect(await savedVersionIds()).toEqual([])
  const right = await request('GB')
  expect(await saveOpportunityVersionAction(right)).toEqual({ ok: true, id: right.requestId })
  expect((await getSavedVersion(right.requestId))?.presentation).toMatchObject({ prospect: uk, report: { market: 'United Kingdom' }, source: { profound: { region: 'UK' } } })
})

it("suggest and load refuse a pitch that is no longer in the draft's country, before any paid call", async () => {
  peecReturns([peecRow('p1')])
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: staff }], staff })
  const draftId = await pitchDraft()
  vi.mocked(readPeecPitch).mockResolvedValue({ ...peecPitch, market: 'CA' } as never)
  const error = "This pitch's country is Canada. Start a new opportunity to use it."
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  const lines = await errorLines(async () => {
    expect(await suggestMatchesAction({ draftId, pitchId: 'proj' })).toEqual({ ok: false, error })
    expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId, draftRevision: 1 })).toEqual({ ok: false, error })
  })
  info.mockRestore()
  expect(lines).toHaveLength(2)
  expect(lines[0]).toBe('[aeo-opportunity-model] suggest failed reason=country_changed')
  expect(lines[1]).toMatch(/^\[aeo-opportunity-model\] load project=proj .* result=country_changed$/)
  expect(chatJson).not.toHaveBeenCalled()
  expect(readMappedDemand).not.toHaveBeenCalled()
  expect(await getDraft(draftId)).toMatchObject({ revision: 1, evidence: null })
})

it("a sample draft's load, a draft of another pitch and a missing draft make no vendor call", async () => {
  const sample = await sampleDraft()
  expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId: sample, draftRevision: 1 })).toEqual({ ok: false, error: INVALID })
  expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId: await pitchDraft('other'), draftRevision: 1 })).toEqual({ ok: false, error: INVALID })
  expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId: randomUUID(), draftRevision: 1 })).toEqual({ ok: false, error: DRAFT_DELETED })
  expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId: 'x', draftRevision: 1 })).toEqual({ ok: false, error: INVALID })
  expect(vendorCalls()).toBe(0)
  expect(await getDraft(sample)).toMatchObject({ evidence: null, token: null, revision: 1 })
})

it('answers conflict and writes no evidence when the draft changed during the load', async () => {
  peecReturns([peecRow('p1')])
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: staff }], staff })
  const draftId = await pitchDraft()
  vi.mocked(readMappedDemand).mockImplementation((async (kept: { promptId: string }[]) => {
    await local.pg.query('update aeo_opportunity_drafts set revision = revision + 1 where id = $1', [draftId])
    return { profound: [], ahrefs: null, profoundStats: { kept: 0, asked: 0 }, rows: kept.map((m) => ({ ...m, profoundVolume: 100, ahrefsVolume: null, ahrefsQueried: false })) }
  }) as never)
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  try {
    const lines = await errorLines(async () => expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId, draftRevision: 1 })).toEqual({ ok: false, error: 'conflict' }))
    expect(lines).toEqual([`[aeo-opportunity-model] load evidence failed reason=draft-conflict draft=${draftId}`])
  } finally {
    info.mockRestore()
  }
  expect(await getDraft(draftId)).toMatchObject({ evidence: null, token: null, revision: 2 })
})

it('Paul review fix 3 and #728: a tab behind the draft gets a conflict before any vendor call, and the current tab writes at its revision', async () => {
  peecReturns([peecRow('p1')])
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: staff }], staff })
  vi.mocked(readMappedDemand).mockImplementation((async (kept: { promptId: string }[]) => ({
    profound: [], ahrefs: null, profoundStats: { kept: 0, asked: 0 }, rows: kept.map((m) => ({ ...m, profoundVolume: 100, ahrefsVolume: null, ahrefsQueried: false })),
  })) as never)
  const draftId = await pitchDraft()
  // Another tab moved the draft to 5. This tab still holds 4. The setup's revision (1) is a different number and stays.
  await local.pg.query('update aeo_opportunity_drafts set revision = 5 where id = $1', [draftId])
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  try {
    const lines = await errorLines(async () => expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId, draftRevision: 4 })).toEqual({ ok: false, error: 'conflict' }))
    // #728: refused on the revision read with the draft, before loadEvidence, so no Peec, Profound or Ahrefs read ran.
    expect(lines).toEqual([`[aeo-opportunity-model] load evidence failed reason=draft-behind draft=${draftId}`])
    expect(vendorCalls()).toBe(0)
    expect(await getDraft(draftId)).toMatchObject({ evidence: null, token: null, revision: 5 })
    const current = await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId, draftRevision: 5 })
    expect(current).toMatchObject({ ok: true, revision: 6 })
  } finally {
    info.mockRestore()
  }
})

it('C1: a draft deleted during the load answers deleted, writes no evidence and logs the code with the draft id', async () => {
  peecReturns([peecRow('p1')])
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: staff }], staff })
  const draftId = await pitchDraft()
  vi.mocked(readMappedDemand).mockImplementation((async (kept: { promptId: string }[]) => {
    await local.pg.query('delete from aeo_opportunity_drafts where id = $1', [draftId])
    return { profound: [], ahrefs: null, profoundStats: { kept: 0, asked: 0 }, rows: kept.map((m) => ({ ...m, profoundVolume: 100, ahrefsVolume: null, ahrefsQueried: false })) }
  }) as never)
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  try {
    const lines = await errorLines(async () => expect(await loadOpportunityEvidenceAction({ projectId: 'proj', revision: 1, draftId, draftRevision: 1 })).toEqual({ ok: false, error: DRAFT_DELETED }))
    expect(lines).toEqual([`[aeo-opportunity-model] load evidence failed reason=draft-deleted draft=${draftId}`])
  } finally {
    info.mockRestore()
  }
  expect(await getDraft(draftId)).toBeNull()
})

// save
it('refuses a save while the lifts fail liftsSchema, and writes nothing', async () => {
  const submitted = await request()
  for (const lifts of [{ Low: 30, Base: 20, High: 40 }, { Low: 10, Base: null, High: 30 }, { Low: 10, Base: 20, High: 101 }]) {
    expect(await saveOpportunityVersionAction({ ...submitted, inputs: { ...initial, lifts } })).toEqual({ ok: false, error: DRAFT_INPUT })
  }
  expect(await savedVersionIds()).toHaveLength(0)
})

it("refuses a save when the pitch's setup revision moved since the evidence was loaded", async () => {
  const submitted = await liveRequest(liveEvidence())
  await local.pg.exec("update aeo_opportunity_pitch_setups set revision = 5 where peec_project_id = 'pitch-1'")
  const lines = await errorLines(async () => expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: false, error: TERMS_CHANGED }))
  expect(lines).toEqual(['[aeo-opportunity-model] save failed reason=setup-changed'])
  await local.pg.exec("delete from aeo_opportunity_pitch_setups where peec_project_id = 'pitch-1'")
  await errorLines(async () => expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: false, error: TERMS_CHANGED }))
  expect(await savedVersionIds()).toHaveLength(0)
})

it("a save clears its own draft on both paths and revalidates the hub and saved pages", async () => {
  const draftId = await pitchDraft('pitch-1')
  vi.mocked(revalidatePath).mockClear()
  const first = await liveRequest(liveEvidence(), { draftId })
  expect(await saveOpportunityVersionAction(first)).toEqual({ ok: true, id: first.requestId })
  expect(await getDraft(draftId)).toBeNull()
  expect(revalidated()).toEqual([OPPORTUNITY, `${OPPORTUNITY}/saved`])

  const versionDraft = await pitchDraft('pitch-1', first.requestId)
  const next = await liveRequest(liveEvidence(), { draftId: versionDraft, previousVersionId: first.requestId })
  expect(await saveOpportunityVersionAction(next)).toEqual({ ok: true, id: next.requestId })
  expect(await getDraft(versionDraft)).toBeNull()
})

it("a save never clears a draft that is not its own, still saves, and logs ids only", async () => {
  const saved = await request()
  expect(await saveOpportunityVersionAction(saved)).toMatchObject({ ok: true })
  const ofRun = await pitchDraft('pitch-1', saved.requestId)
  const newOne = await pitchDraft('pitch-1')

  // A first save handed the draft of a saved run.
  const first = await liveRequest(liveEvidence(), { draftId: ofRun })
  const firstLines = await errorLines(async () => expect(await saveOpportunityVersionAction(first)).toEqual({ ok: true, id: first.requestId }))
  expect(firstLines).toEqual([`[aeo-opportunity-model] save kept its draft reason=draft-mismatch draft=${ofRun} run=none`])

  // A new version handed a new opportunity's draft, and a draft that does not exist.
  const next = await liveRequest(liveEvidence(), { draftId: newOne, previousVersionId: first.requestId })
  const nextLines = await errorLines(async () => expect(await saveOpportunityVersionAction(next)).toEqual({ ok: true, id: next.requestId }))
  expect(nextLines).toEqual([`[aeo-opportunity-model] save kept its draft reason=draft-mismatch draft=${newOne} run=${first.requestId}`])
  const gone = randomUUID()
  const last = await liveRequest(liveEvidence(), { draftId: gone, previousVersionId: first.requestId })
  const lastLines = await errorLines(async () => expect(await saveOpportunityVersionAction(last)).toEqual({ ok: true, id: last.requestId }))
  expect(lastLines).toEqual([`[aeo-opportunity-model] save kept its draft reason=draft-mismatch draft=${gone} run=${first.requestId}`])

  expect((await local.pg.query('select id from aeo_opportunity_drafts order by id')).rows.map((r) => (r as { id: string }).id).sort()).toEqual([ofRun, newOne].sort())
  expect(await saveOpportunityVersionAction({ ...await request(), draftId: 'x', draftRevision: 1 })).toEqual({ ok: false, error: DRAFT_INPUT })
  expect(await saveOpportunityVersionAction({ ...await request(), draftId: newOne })).toEqual({ ok: false, error: DRAFT_INPUT })
})

it('Paul review fix 2: a save keeps its own draft when another tab moved it on, still saves, and logs ids only', async () => {
  const draftId = await pitchDraft('pitch-1')
  await local.pg.query('update aeo_opportunity_drafts set revision = 2 where id = $1', [draftId])
  const stale = await liveRequest(liveEvidence(), { draftId, draftRevision: 1 })
  const lines = await errorLines(async () => expect(await saveOpportunityVersionAction(stale)).toEqual({ ok: true, id: stale.requestId }))
  expect(lines).toEqual([`[aeo-opportunity-model] save kept its draft reason=draft-moved draft=${draftId} run=none`])
  expect((await getDraft(draftId))?.revision).toBe(2)
  const current = await liveRequest(liveEvidence(), { draftId, draftRevision: 2 })
  expect(await saveOpportunityVersionAction(current)).toEqual({ ok: true, id: current.requestId })
  expect(await getDraft(draftId)).toBeNull()
})

it('marking a version presented revalidates the hub as well as the saved pages', async () => {
  const saved = await request()
  expect(await saveOpportunityVersionAction(saved)).toMatchObject({ ok: true })
  vi.mocked(revalidatePath).mockClear()
  expect(await markOpportunityPresentedAction(saved.requestId)).toEqual({ ok: true })
  expect(revalidated()).toEqual([OPPORTUNITY, `${OPPORTUNITY}/saved`, `${OPPORTUNITY}/saved/${saved.requestId}`])
})

// ---- fix round 1 (R16 and minors 1 to 4, 6) ----
const NO_PROMPTS = 'This pitch has no observed prompts for that scope.'
const unobserved = (promptId: string) => ({ ...peecRow(promptId), visibility: null })

it('refuses with the no-terms copy after a scope change leaves the only matches on prompts no longer observed', async () => {
  vi.mocked(readPeecPitch).mockResolvedValue(peecPitch as never)
  vi.mocked(readPeecVisibility).mockResolvedValue(visibilityOf([unobserved('p1'), peecRow('p2')] as never) as never)
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null, status: 'checked', checkedBy: staff }], staff })
  vi.mocked(chatJson).mockRejectedValue(new OpenAiError('openai-unavailable', 503, null, null))
  const draftId = await pitchDraft()
  const lines = await errorLines(async () => expect(await suggestMatchesAction({ draftId, pitchId: 'proj' })).toEqual({ ok: false, error: NO_TERMS }))
  expect(lines).toEqual([
    '[aeo-opportunity-model] suggest failed reason=openai-unavailable project=proj prompts=1',
    '[aeo-opportunity-model] suggest failed reason=no_terms',
  ])
  expect(readMappedDemand).not.toHaveBeenCalled()
})

it('answers the load no-prompts copy when the pitch has no observed prompt, with no OpenAI call', async () => {
  vi.mocked(readPeecPitch).mockResolvedValue(peecPitch as never)
  vi.mocked(readPeecVisibility).mockResolvedValue(visibilityOf([unobserved('p1')] as never) as never)
  const draftId = await pitchDraft()
  const lines = await errorLines(async () => expect(await suggestMatchesAction({ draftId, pitchId: 'proj' })).toEqual({ ok: false, error: NO_PROMPTS }))
  expect(lines).toEqual(['[aeo-opportunity-model] suggest failed reason=no_prompts'])
  expect(chatJson).not.toHaveBeenCalled()
  expect(await readSetup('proj')).toBeNull()
})

it('logs a code for every refusal made inside suggest, never text', async () => {
  await saveSetup({ projectId: 'proj', expectedRevision: null, scope: SCOPE, matches: [], staff })
  vi.mocked(readPeecPitch).mockResolvedValue(peecPitch as never)
  vi.mocked(readPeecVisibility).mockRejectedValue(new EvidenceError('Peec', 'timeout'))
  const draftId = await pitchDraft()
  const timeout = await errorLines(async () => expect(await suggestMatchesAction({ draftId, pitchId: 'proj' })).toEqual({ ok: false, error: 'Peec took too long. Try again.' }))
  expect(timeout).toEqual(['[aeo-opportunity-model] suggest failed reason=timeout'])

  peecReturns(Array.from({ length: 201 }, (_, i) => peecRow(`p${i}`)))
  vi.mocked(chatJson).mockImplementation((async (o: { user: { questions: { id: string }[] } }) => answer(Object.fromEntries(o.user.questions.map((q) => [q.id, `term ${q.id}`])))) as never)
  const tooMany = await errorLines(async () => expect(await suggestMatchesAction({ draftId, pitchId: 'proj' })).toEqual({
    ok: false, error: 'This pitch has too many different questions to suggest terms for. Add them under Check matches.',
  }))
  expect(tooMany).toEqual(['[aeo-opportunity-model] suggest failed reason=too_many_terms'])
  for (const line of [...timeout, ...tooMany]) expect(line).not.toMatch(/PROMPT|term p|@/)
})

it('counts the no-setup pitch read inside the one 60 second Peec deadline', async () => {
  peecReturns([peecRow('p1')])
  vi.mocked(chatJson).mockResolvedValue(answer({ p1: 'protein' }) as never)
  const draftId = await pitchDraft()
  vi.mocked(peecEvidenceClient).mockClear()
  const before = Date.now()
  expect(await suggestMatchesAction({ draftId, pitchId: 'proj' })).toMatchObject({ ok: true })
  const deadlines = vi.mocked(peecEvidenceClient).mock.calls.map((call) => (call[0] as { deadline?: number } | undefined)?.deadline)
  expect(deadlines).toHaveLength(2)
  expect(new Set(deadlines).size).toBe(1)
  expect(deadlines[0]).toBeGreaterThanOrEqual(before + 60_000)
  expect(deadlines[0]).toBeLessThanOrEqual(Date.now() + 60_000)
})

it('a draft stored with a pitch source still reads under the shared source rule, and create refuses what read would', async () => {
  const id = randomUUID()
  await local.pg.query(
    `insert into aeo_opportunity_drafts (id, source, prospect, step, inputs, created_by, updated_by) values ($1, '{"kind":"pitch","pitchId":"pitch-1"}', $2::jsonb, 'prospect', $3::jsonb, 'x', 'x')`,
    [id, JSON.stringify(typedProspect), JSON.stringify(typedInputs)],
  )
  expect((await getDraft(id))?.source).toEqual({ kind: 'pitch', pitchId: 'pitch-1' })
  await local.pg.query(`update aeo_opportunity_drafts set source = '{"kind":"pitch","pitchId":"pitch 1"}' where id = $1`, [id])
  await errorLines(async () => { await expect(getDraft(id)).rejects.toThrow('draft-parse') })
  expect(await createDraftAction({ source: { kind: 'pitch', pitchId: 'pitch 1' }, prospect: typedProspect })).toEqual({ ok: false, error: DRAFT_INPUT })
})

// ---- the result gate in the save (spec 10, Task 16) ----
const CAVEAT = 'Modeled value at stake, not guaranteed traffic, customers, or revenue.'

it('runs the gate on what it is about to save, with the caveat, the three panel groups and the suggested label', async () => {
  const submitted = await liveRequest(liveEvidence())
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  const input = gate.last as { caveat: string; panel: { group: string }[]; suggestedLabel: boolean; evidence: unknown; inputs: unknown; prospect: unknown }
  expect(input.caveat).toBe(CAVEAT)
  expect(new Set(input.panel.map((e) => e.group))).toEqual(new Set(['observed', 'entered', 'fixed']))
  expect(input.suggestedLabel).toBe(false)
  expect(input.evidence).toEqual(submitted.evidence)
  expect(input.inputs).toEqual(initial)
  expect(input.prospect).toEqual(prospect)
  const sample = await request()
  expect(await saveOpportunityVersionAction(sample)).toMatchObject({ ok: true })
  expect((gate.last as { evidence: unknown }).evidence).toBe('sample')
})

it('refuses a save the gate fails with the missing line, logs codes only and inserts nothing, but a warning alone saves', async () => {
  const draftId = await sampleDraft()
  gate.override = () => [{ code: 'caveat', severity: 'error', where: 'presentation.caveat' }, { code: 'coverage', severity: 'warning', where: 'evidence.coverage' }, { code: 'caveat', severity: 'error', where: 'x' }]
  const submitted = { ...await request(), draftId, draftRevision: 1 }
  const lines = await errorLines(async () => expect(await saveOpportunityVersionAction(submitted))
    .toEqual({ ok: false, error: 'This result is missing caveat. Tell engineering.' }))
  expect(lines).toEqual(['[aeo-opportunity-model] save failed reason=gate codes=caveat'])
  expect(await savedVersionIds()).toHaveLength(0)
  expect(await getDraft(draftId)).not.toBeNull()

  gate.override = () => [{ code: 'coverage', severity: 'warning', where: 'evidence.coverage' }]
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  expect(await getDraft(draftId)).toBeNull()
})

// Audit finding 4: LTV and CPC are required, so the real gate refuses a new save with either one null (user_inputs).
it.each([
  ['LTV', { lifetimeRevenue: null }],
  ['CPC', { costPerClick: null }],
])('audit finding 4: refuses a new save with a null %s, logs the code and inserts nothing', async (_name, blank) => {
  const submitted = await request({ ...initial, ...blank })
  const lines = await errorLines(async () => expect(await saveOpportunityVersionAction(submitted))
    .toEqual({ ok: false, error: 'This result is missing user_inputs. Tell engineering.' }))
  expect(lines).toEqual(['[aeo-opportunity-model] save failed reason=gate codes=user_inputs'])
  expect(await savedVersionIds()).toHaveLength(0)
})

it('refuses to save a pitch draft with no evidence as the sample, keeps the draft and logs the code', async () => {
  const draftId = await pitchDraft('pitch-1')
  const submitted = { ...await request(), draftId, draftRevision: 1 }
  // C3: the refusal says what to do.
  const lines = await errorLines(async () => expect(await saveOpportunityVersionAction(submitted))
    .toEqual({ ok: false, error: GET_EVIDENCE_FIRST }))
  expect(lines).toEqual(['[aeo-opportunity-model] save failed reason=draft-no-evidence'])
  expect(await savedVersionIds()).toHaveLength(0)
  expect(await getDraft(draftId)).not.toBeNull()
})

it('refuses a no-evidence save when the draft cannot be read, logs a code only, inserts nothing and keeps the draft', async () => {
  const draftId = await sampleDraft()
  await corrupt(draftId)
  const submitted = { ...await request(), draftId, draftRevision: 1 }
  const lines = await errorLines(async () => expect(await saveOpportunityVersionAction(submitted))
    .toEqual({ ok: false, error: 'Could not save the draft. Try again.' }))
  expect(lines.filter((l) => l.startsWith('[aeo-opportunity-model] save failed'))).toEqual(['[aeo-opportunity-model] save failed reason=draft-read code=draft-parse'])
  expect(await savedVersionIds()).toHaveLength(0)
  expect((await local.pg.query('select 1 from aeo_opportunity_drafts where id = $1', [draftId])).rows).toHaveLength(1)
})

it('C1: a no-evidence save whose draft is gone answers deleted, logs the code and inserts nothing', async () => {
  const draftId = await sampleDraft()
  await deleteDraftAction({ draftId })
  const submitted = { ...await request(), draftId, draftRevision: 1 }
  const lines = await errorLines(async () => expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: false, error: DRAFT_DELETED }))
  expect(lines).toEqual(['[aeo-opportunity-model] save failed reason=draft-deleted'])
  expect(await savedVersionIds()).toHaveLength(0)
})

const UNCONFIRMED = 'This save could not be confirmed. Open All opportunities or reload before trying again.'

// A lost answer: the save landed and cleared its draft, then Save was clicked again with the same request id.
it('a sample save retried after it landed answers with the version it saved, first and later versions alike', async () => {
  const first = { ...await request(), draftId: await sampleDraft(), draftRevision: 1 }
  expect(await saveOpportunityVersionAction(first)).toEqual({ ok: true, id: first.requestId })
  expect(await getDraft(first.draftId)).toBeNull()
  const landed = await getSavedVersion(first.requestId)
  expect(await saveOpportunityVersionAction(first)).toEqual({ ok: true, id: first.requestId })

  const again = await createDraftAction({ source: { kind: 'sample' }, prospect: typedProspect, runId: first.requestId })
  if (!again.ok) throw new Error(again.error)
  const second = { ...await request(), previousVersionId: first.requestId, draftId: again.draftId, draftRevision: 1 }
  expect(await saveOpportunityVersionAction(second)).toEqual({ ok: true, id: second.requestId })
  expect(await getDraft(again.draftId)).toBeNull()
  expect(await saveOpportunityVersionAction(second)).toEqual({ ok: true, id: second.requestId })

  expect((await savedVersionIds()).toSorted()).toEqual([first.requestId, second.requestId].toSorted())
  expect(await getSavedVersion(first.requestId)).toEqual(landed)
})

it('a retry that is not the save that landed is never answered as saved and changes nothing', async () => {
  const landed = { ...await request(), draftId: await sampleDraft(), draftRevision: 1 }
  expect(await saveOpportunityVersionAction(landed)).toEqual({ ok: true, id: landed.requestId })
  const before = await getSavedVersion(landed.requestId)
  const other = { ...await request({ ...initial, scenario: 'Base' }), requestId: landed.requestId, draftId: landed.draftId, draftRevision: 1 }
  await errorLines(async () => expect(await saveOpportunityVersionAction(other)).toEqual({ ok: false, error: UNCONFIRMED }))
  signIn('INTERNAL_ANALYST', teammate)
  await errorLines(async () => expect(await saveOpportunityVersionAction(landed)).toEqual({ ok: false, error: UNCONFIRMED }))
  expect(await savedVersionIds()).toEqual([landed.requestId])
  expect(await getSavedVersion(landed.requestId)).toEqual(before)
})

it('C2: only the autosave refusal changes, create and save keep the before saving copy', async () => {
  expect(await createDraftAction(null)).toEqual({ ok: false, error: DRAFT_INPUT })
  expect(await saveOpportunityVersionAction(null)).toEqual({ ok: false, error: DRAFT_INPUT })
  expect(await updateDraftAction(null)).toEqual({ ok: false, error: AUTOSAVE_INPUT })
})

// ---- The review a PDF needs (docs/superpowers/specs/2026-12-16-aeo-opportunity-review-follow-ups-design.md, 4.2) ----

const UNAVAILABLE = 'The saved version is unavailable.'
const REVIEW_FAILED = 'Could not record the review. Try again.'
async function savedLive(status: 'checked' | 'suggested' = 'checked') {
  const evidence = liveEvidence()
  evidence.rows[0].matchStatus = status
  const submitted = await liveRequest(evidence)
  expect(await saveOpportunityVersionAction(submitted)).toEqual({ ok: true, id: submitted.requestId })
  return submitted.requestId
}
const reviewOf = async (id: string) => {
  const saved = await getSavedVersion(id)
  return [saved?.reviewedBy, saved?.reviewedAt]
}

it('records who reviewed a version from the session, and the first reviewer stays', async () => {
  const id = await savedLive()
  const before = await getSavedVersion(id)
  signIn('INTERNAL_ANALYST', teammate)
  // A request that also names someone else: the session decides.
  const asSent = reviewOpportunityVersionAction as (...sent: unknown[]) => ReturnType<typeof reviewOpportunityVersionAction>
  const first = await asSent(id, 'someone.else@avenuez.com')
  expect(first).toEqual({ ok: true, reviewedBy: teammate, reviewedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/) })
  signIn()
  expect(await reviewOpportunityVersionAction(id)).toEqual(first)
  expect(await getSavedVersion(id)).toEqual({ ...before, reviewedBy: teammate, reviewedAt: expect.any(Date) })
  expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith(`/tools/new-business/aeo-opportunity-model/saved/${id}`)
})

it('refuses to review a version with unchecked matches, one that does not say, and a sample, and writes nothing', async () => {
  const unchecked = await savedLive('suggested')
  const silent = await savedLive()
  await local.pg.query("update aeo_opportunity_versions set payload = payload #- '{source,suggestedCount}' where id = $1", [silent])
  for (const id of [unchecked, silent]) expect(await reviewOpportunityVersionAction(id)).toEqual({ ok: false, error: 'Check the matches before making a PDF.' })
  const sample = await request()
  await saveOpportunityVersionAction(sample)
  expect(await reviewOpportunityVersionAction(sample.requestId)).toEqual({ ok: false, error: "This version can't be reviewed." })
  for (const id of [unchecked, silent, sample.requestId]) expect(await reviewOf(id)).toEqual([null, null])
})

it('refuses a review with no access, from another origin, with a bad id or for a version that is not there', async () => {
  const id = await savedLive()
  for (const bad of ['nope', null, { id }, randomUUID()]) expect(await reviewOpportunityVersionAction(bad)).toEqual({ ok: false, error: UNAVAILABLE })
  signIn('CLIENT_ADMIN')
  expect(await reviewOpportunityVersionAction(id)).toMatchObject({ ok: false, error: 'Access denied.' })
  signIn()
  local.origin = 'https://outside.example.test'
  expect(await reviewOpportunityVersionAction(id)).toMatchObject({ ok: false, error: 'Access denied.' })
  expect(await reviewOf(id)).toEqual([null, null])
})

it('a failed read and a failed write both say so, and the log names the version and never the person', async () => {
  const id = await savedLive()
  await local.pg.exec('alter table aeo_opportunity_versions rename to versions_gone')
  let lines: string[]
  try {
    lines = await errorLines(async () => expect(await reviewOpportunityVersionAction(id)).toEqual({ ok: false, error: REVIEW_FAILED }))
  } finally {
    await local.pg.exec('alter table versions_gone rename to aeo_opportunity_versions')
  }
  await local.pg.exec("create function no_write() returns trigger language plpgsql as $$ begin raise exception 'no'; end $$; create trigger no_write before update on aeo_opportunity_versions for each row execute function no_write()")
  try {
    lines.push(...await errorLines(async () => expect(await reviewOpportunityVersionAction(id)).toEqual({ ok: false, error: REVIEW_FAILED })))
  } finally {
    await local.pg.exec('drop trigger no_write on aeo_opportunity_versions; drop function no_write()')
  }
  expect(lines).toHaveLength(2)
  for (const line of lines) expect(line).toMatch(new RegExp(`^\\[aeo-opportunity-model\\] mark reviewed failed version=${id} reason=\\w+$`))
  expect(lines.join()).not.toContain('@')
  expect(await reviewOpportunityVersionAction(id)).toMatchObject({ ok: true })
})
