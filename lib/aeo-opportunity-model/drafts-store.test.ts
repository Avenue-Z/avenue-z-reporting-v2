// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { evidenceSchema } from './evidence'
import { createDraft, deleteDraft, deleteDraftQuery, getDraft, setDraftEvidence, updateDraft, type DraftInputs } from './drafts-store'

const local = vi.hoisted(() => ({ pg: null as unknown as PGlite, db: null as unknown as ReturnType<typeof drizzle> }))
vi.mock('@/lib/db/client', () => ({ db: new Proxy({}, { get: (_target, key) => Reflect.get(local.db, key) }) }))

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const RUN = '33333333-3333-4333-8333-333333333333'
const prospect = { project: 'proj', brand: 'Brand', domain: 'brand.com', market: 'US' as const }
const source = { kind: 'pitch' as const, pitchId: 'pitch-1' }
const inputs: DraftInputs = { lifts: { Low: '1', Base: '2', High: '3' }, lifetimeRevenue: '1200.50', costPerClick: '', scenario: 'High' }
const evidence = evidenceSchema.parse({
  version: 2, pitch: { id: 'pitch-1', name: 'Pitch One' }, brandName: 'Brand', setupRevision: 3, loadedAt: '2026-12-08T10:00:00.000Z',
  peec: { startDate: '2026-11-01', endDate: '2026-11-30', engines: ['ChatGPT'] },
  profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
  ahrefs: { retrievedAt: null, units: null, requests: [] },
  observed: { promptCount: 1, zeroCount: 0, meanVisibility: 0.5, visibleChats: 1, totalChats: 2 },
  competitors: { status: 'none-tracked' },
  rows: [{ promptId: 'p1', topic: 'Care', visibility: 0.5, profoundTerm: 't', profoundVolume: 10, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: 'checked' }],
})

beforeAll(async () => {
  local.pg = new PGlite()
  await local.pg.exec((await readFile('drizzle/0035_aeo_opportunity_versions.sql', 'utf8')).replaceAll('--> statement-breakpoint', ''))
  await local.pg.exec((await readFile('drizzle/0038_aeo_opportunity_drafts.sql', 'utf8')).replaceAll('--> statement-breakpoint', ''))
  local.db = drizzle(local.pg)
})
beforeEach(async () => { await local.pg.exec('truncate aeo_opportunity_drafts; truncate aeo_opportunity_versions, aeo_opportunity_runs cascade') })
afterEach(() => vi.restoreAllMocks())
afterAll(async () => local.pg.close())

describe('drafts store', () => {
  it('creates at revision 1 on the prospect step and reads it back', async () => {
    expect(await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })).toEqual({ id: A, revision: 1 })
    expect(await getDraft(A)).toMatchObject({
      id: A, runId: null, source, prospect, step: 'prospect', evidence: null, token: null, revision: 1, updatedBy: 's@x',
      inputs: { lifts: { Low: '', Base: '', High: '' }, lifetimeRevenue: '', costPerClick: '', scenario: 'Base' },
    })
  })
  it('creates with the inputs given, checked by the same input rule (ruling R17)', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x', inputs })
    expect(await getDraft(A)).toMatchObject({ step: 'prospect', revision: 1, inputs })
    await expect(createDraft({ id: B, source, prospect, runId: null, staff: 's@x', inputs: { ...inputs, costPerClick: 'x'.repeat(201) } })).rejects.toThrow()
    expect(await getDraft(B)).toBeNull()
  })
  it('creates at the step given, checked by the step rule (ruling R18)', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x', step: 'evidence' })
    expect(await getDraft(A)).toMatchObject({ step: 'evidence', revision: 1 })
    await expect(createDraft({ id: B, source, prospect, runId: null, staff: 's@x', step: 'review' as never })).rejects.toThrow()
    expect(await getDraft(B)).toBeNull()
  })
  it('reads null for an unknown id', async () => {
    expect(await getDraft(B)).toBeNull()
  })
  it('accepts the sample source', async () => {
    await createDraft({ id: A, source: { kind: 'sample' }, prospect, runId: null, staff: 's@x' })
    expect((await getDraft(A))?.source).toEqual({ kind: 'sample' })
  })
  it('updates, adds 1 to the revision and records who wrote it', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    expect(await updateDraft({ id: A, revision: 1, step: 'assumptions', inputs, staff: 't@x' })).toEqual({ revision: 2 })
    expect(await getDraft(A)).toMatchObject({ step: 'assumptions', inputs, prospect, revision: 2, updatedBy: 't@x' })
  })
  it('accepts every step', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    let revision = 1
    for (const step of ['evidence', 'assumptions', 'results', 'prospect'] as const) {
      expect(await updateDraft({ id: A, revision, step, staff: 's@x' })).toEqual({ revision: ++revision })
    }
  })
  it('a stale revision returns conflict and changes nothing', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    await updateDraft({ id: A, revision: 1, step: 'evidence', staff: 's@x' })
    expect(await updateDraft({ id: A, revision: 1, step: 'results', inputs, staff: 't@x' })).toBe('conflict')
    expect(await setDraftEvidence({ id: A, revision: 1, evidence, token: 'tok', staff: 't@x' })).toBe('conflict')
    expect(await getDraft(A)).toMatchObject({ step: 'evidence', revision: 2, updatedBy: 's@x', evidence: null, token: null })
  })
  it('keeps the forecast length, and stores a 12 as no field', async () => {
    const stored = async () => (await local.pg.query<{ inputs: Record<string, unknown> }>('select inputs from aeo_opportunity_drafts')).rows[0].inputs
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x', inputs })
    expect((await getDraft(A))?.inputs.horizonMonths).toBeUndefined()
    await updateDraft({ id: A, revision: 1, inputs: { ...inputs, horizonMonths: 24 }, staff: 's@x' })
    expect((await getDraft(A))?.inputs.horizonMonths).toBe(24)
    await updateDraft({ id: A, revision: 2, inputs: { ...inputs, horizonMonths: 12 }, staff: 's@x' })
    expect((await getDraft(A))?.inputs.horizonMonths).toBeUndefined()
    expect(Object.keys(await stored())).not.toContain('horizonMonths')
  })
  it('a tab that opened the draft before the length changed cannot erase it', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x', inputs })
    await updateDraft({ id: A, revision: 1, inputs: { ...inputs, horizonMonths: 24 }, staff: 's@x' })
    expect(await updateDraft({ id: A, revision: 1, inputs, staff: 't@x' })).toBe('conflict')
    expect((await getDraft(A))?.inputs.horizonMonths).toBe(24)
  })
  it.each([0, 7, 12.5, 36, '24', null])('refuses a length of %j and changes nothing', async (horizonMonths) => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x', inputs })
    await expect(updateDraft({ id: A, revision: 1, inputs: { ...inputs, horizonMonths } as never, staff: 's@x' })).rejects.toThrow()
    expect(await getDraft(A)).toMatchObject({ revision: 1, inputs })
  })
  it('an unknown id is a conflict', async () => {
    expect(await updateDraft({ id: B, revision: 1, step: 'results', staff: 's@x' })).toBe('conflict')
  })
  it('two writes at the same revision: one wins, one conflicts', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    const results = await Promise.all([
      updateDraft({ id: A, revision: 1, step: 'evidence', staff: 's@x' }),
      updateDraft({ id: A, revision: 1, step: 'results', staff: 't@x' }),
    ])
    expect(results.filter((r) => r === 'conflict')).toHaveLength(1)
    expect((await getDraft(A))?.revision).toBe(2)
  })
  it('stores evidence and token together and reads them back', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    expect(await setDraftEvidence({ id: A, revision: 1, evidence, token: 'tok', staff: 's@x' })).toEqual({ revision: 2 })
    expect(await getDraft(A)).toMatchObject({ evidence, token: 'tok', revision: 2 })
  })
  it('the database refuses evidence without a token and a token without evidence', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    await expect(local.pg.exec(`update aeo_opportunity_drafts set evidence_token = 'x' where id = '${A}'`)).rejects.toThrow(/evidence_pair/)
    await expect(local.pg.exec(`update aeo_opportunity_drafts set evidence = '{}'::jsonb where id = '${A}'`)).rejects.toThrow(/evidence_pair/)
  })
  it('the database refuses an unknown step', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    await expect(local.pg.exec(`update aeo_opportunity_drafts set step = 'done' where id = '${A}'`)).rejects.toThrow(/drafts_step/)
  })
  describe('one draft per run', () => {
    beforeEach(async () => {
      await local.pg.exec(`insert into aeo_opportunity_runs (id, project, brand, domain, created_by) values ('${RUN}', 'p', 'b', 'b.com', 's')`)
    })
    it('a second create for the same runId returns the first and changes nothing', async () => {
      await createDraft({ id: A, source, prospect, runId: RUN, staff: 's@x' })
      await updateDraft({ id: A, revision: 1, step: 'results', staff: 's@x' })
      expect(await createDraft({ id: B, source, prospect, runId: RUN, staff: 't@x' })).toEqual({ id: A, revision: 2 })
      expect(await getDraft(B)).toBeNull()
      expect(await getDraft(A)).toMatchObject({ runId: RUN, step: 'results', updatedBy: 's@x' })
    })
    it('a second create with inputs for the same runId leaves the open draft and its inputs alone', async () => {
      await createDraft({ id: A, source, prospect, runId: RUN, staff: 's@x' })
      expect(await createDraft({ id: B, source, prospect, runId: RUN, staff: 't@x', inputs })).toEqual({ id: A, revision: 1 })
      expect(await getDraft(A)).toMatchObject({ inputs: { lifts: { Low: '', Base: '', High: '' }, lifetimeRevenue: '', costPerClick: '', scenario: 'Base' } })
    })
    it('a second create at another step for the same runId leaves the open draft where it was', async () => {
      await createDraft({ id: A, source, prospect, runId: RUN, staff: 's@x' })
      await updateDraft({ id: A, revision: 1, step: 'results', staff: 's@x' })
      expect(await createDraft({ id: B, source, prospect, runId: RUN, staff: 't@x', step: 'evidence' })).toEqual({ id: A, revision: 2 })
      expect(await getDraft(A)).toMatchObject({ step: 'results' })
    })
    it('two creates racing for one runId leave one draft', async () => {
      const [x, y] = await Promise.all([
        createDraft({ id: A, source, prospect, runId: RUN, staff: 's@x' }),
        createDraft({ id: B, source, prospect, runId: RUN, staff: 't@x' }),
      ])
      expect(x.id).toBe(y.id)
      expect((await local.pg.query('select count(*)::int as n from aeo_opportunity_drafts')).rows).toEqual([{ n: 1 }])
    })
    it('drafts without a runId are not limited', async () => {
      await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
      expect(await createDraft({ id: B, source, prospect, runId: null, staff: 's@x' })).toEqual({ id: B, revision: 1 })
    })
    it('a repeated id with no runId returns that draft', async () => {
      await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
      expect(await createDraft({ id: A, source, prospect, runId: null, staff: 't@x' })).toEqual({ id: A, revision: 1 })
    })
  })
  it('a stored draft that no longer parses throws and logs only the id and a code', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await local.pg.exec(`insert into aeo_opportunity_drafts (id, source, prospect, step, inputs, created_by, updated_by)
      values ('${A}', '{"kind":"nope"}', '{"project":"SECRET PROSPECT"}', 'prospect', '{}', 'staff@secret.com', 'staff@secret.com')`)
    await expect(getDraft(A)).rejects.toThrow('draft-parse')
    expect(log).toHaveBeenCalledTimes(1)
    const line = String(log.mock.calls[0]?.[0])
    expect(line).toContain(A)
    expect(line).toContain('draft-parse')
    expect(line).not.toMatch(/SECRET|staff@/)
  })
  it('long typed inputs and a half-filled prospect are written and read back', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    const long = '1'.repeat(41)
    const half = { project: '', brand: '', domain: 'brand', market: 'US' as const }
    const typedInputs: DraftInputs = { lifts: { Low: long, Base: '', High: '' }, lifetimeRevenue: long, costPerClick: '', scenario: 'Base' }
    expect(await updateDraft({ id: A, revision: 1, prospect: half, inputs: typedInputs, staff: 's@x' })).toEqual({ revision: 2 })
    expect(await getDraft(A)).toMatchObject({ prospect: half, inputs: typedInputs })
  })
  it('a UK draft keeps its country, and a country the tool does not cover is refused', async () => {
    const uk = { ...prospect, market: 'GB' as const }
    await createDraft({ id: A, source, prospect: uk, runId: null, staff: 's@x' })
    expect((await getDraft(A))?.prospect).toEqual(uk)
    await expect(updateDraft({ id: A, revision: 1, prospect: { ...prospect, market: 'DE' } as never, staff: 's@x' })).rejects.toThrow()
    expect(await getDraft(A)).toMatchObject({ revision: 1, prospect: uk })
  })
  it('a 201 character input string throws on write and changes nothing', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    await expect(updateDraft({ id: A, revision: 1, inputs: { ...inputs, lifetimeRevenue: '1'.repeat(201) }, staff: 's@x' })).rejects.toThrow()
    expect((await getDraft(A))?.revision).toBe(1)
  })
  it('an invalid payload throws on every write path', async () => {
    await expect(createDraft({ id: A, source: { kind: 'pitch', pitchId: '' }, prospect, runId: null, staff: 's@x' })).rejects.toThrow()
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    await expect(setDraftEvidence({ id: A, revision: 1, evidence: { ...evidence, version: 3 } as never, token: 't', staff: 's@x' })).rejects.toThrow()
  })
  it('an update with no optional field still bumps the revision', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    expect(await updateDraft({ id: A, revision: 1, staff: 't@x' })).toEqual({ revision: 2 })
  })
  it('when the id and the runId match different rows, the id wins', async () => {
    await local.pg.exec(`insert into aeo_opportunity_runs (id, project, brand, domain, created_by) values ('${RUN}', 'p', 'b', 'b.com', 's')`)
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    await createDraft({ id: B, source, prospect, runId: RUN, staff: 's@x' })
    for (let i = 0; i < 5; i++) expect(await createDraft({ id: A, source, prospect, runId: RUN, staff: 't@x' })).toMatchObject({ id: A })
  })
  it('deleteDraft removes it and a missing id is harmless', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    await deleteDraft(A)
    expect(await getDraft(A)).toBeNull()
    await expect(deleteDraft(A)).resolves.toBeUndefined()
  })
  it('deleteDraftQuery is a query that deletes only that draft when awaited', async () => {
    await createDraft({ id: A, source, prospect, runId: null, staff: 's@x' })
    await createDraft({ id: B, source, prospect, runId: null, staff: 's@x' })
    await deleteDraftQuery(A)
    expect(await getDraft(A)).toBeNull()
    expect(await getDraft(B)).not.toBeNull()
  })
})
