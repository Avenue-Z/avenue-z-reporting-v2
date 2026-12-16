// @vitest-environment node
// The store's SQL against a real Postgres engine (PGlite, in memory) with the real migrations 0035, 0038 and 0040. `db.batch`
// (neon-http, one transaction) runs here inside one PGlite transaction, so a failed statement rolls the batch back.
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MODEL_RATES } from './model'
import { buildReport, makePresentation, type Assumptions, type Prospect } from './presentation'
import { SAMPLE_SOURCE } from './preview-example'
import { BUILTIN_MODEL_ID } from './sheet/config'
import { createDraft } from './drafts-store'
import { getSavedVersion, latestRunModelId, listOpportunities, recordPresented, recordReviewed, saveVersion } from './store'

const local = vi.hoisted(() => ({
  pg: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  batches: [] as string[][],
}))
vi.mock('@/lib/db/client', () => ({
  db: new Proxy({}, {
    get: (_target, key) => key === 'batch'
      ? async (statements: { toSQL: () => { sql: string; params: unknown[] } }[]) => {
        local.batches.push(statements.map((s) => s.toSQL().sql))
        // Each statement's rows, in order, as drizzle's neon-http batch answers (session.js:131-132).
        return local.pg.transaction(async (tx) => {
          const results: unknown[] = []
          for (const statement of statements) {
            const { sql, params } = statement.toSQL()
            results.push((await tx.query(sql, params)).rows)
          }
          return results
        })
      }
      : Reflect.get(local.db, key),
  }),
}))

const RUN = '11111111-1111-4111-8111-111111111111'
const V2 = '22222222-2222-4222-8222-222222222222'
const DRAFT = '33333333-3333-4333-8333-333333333333'
const OTHER_DRAFT = '44444444-4444-4444-8444-444444444444'
const prospect: Prospect = { project: 'Walkthrough', brand: 'Example Brand', domain: 'example.test', market: 'US' }
const inputs: Assumptions = { scenario: 'High', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: 0 }
const presentation = makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES), undefined, { id: BUILTIN_MODEL_ID, rates: MODEL_RATES })
const draftSource = { kind: 'pitch' as const, pitchId: 'pitch-1' }
const draftProspect = { project: 'p', brand: 'b', domain: 'b.com', market: 'US' as const }

beforeAll(async () => {
  local.pg = new PGlite()
  await local.pg.exec((await readFile('drizzle/0035_aeo_opportunity_versions.sql', 'utf8')).replaceAll('--> statement-breakpoint', ''))
  await local.pg.exec((await readFile('drizzle/0038_aeo_opportunity_drafts.sql', 'utf8')).replaceAll('--> statement-breakpoint', ''))
  await local.pg.exec((await readFile('drizzle/0040_aeo_opportunity_version_review.sql', 'utf8')).replaceAll('--> statement-breakpoint', ''))
  local.db = drizzle(local.pg)
})
beforeEach(async () => {
  local.batches = []
  await local.pg.exec('truncate aeo_opportunity_drafts; truncate aeo_opportunity_versions, aeo_opportunity_runs cascade')
})
afterEach(() => vi.restoreAllMocks())
afterAll(async () => local.pg.close())

const count = async (table: string) => (await local.pg.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]?.n
const uuidV = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const draftExists = async (id: string) => (await local.pg.query(`select 1 from aeo_opportunity_drafts where id = $1`, [id])).rows.length === 1

describe('saveVersion deletes the draft in the same batch', () => {
  it('a new opportunity batches run, version and draft delete', async () => {
    await createDraft({ id: DRAFT, source: draftSource, prospect: draftProspect, runId: null, staff: 's@x' })
    await createDraft({ id: OTHER_DRAFT, source: draftSource, prospect: draftProspect, runId: null, staff: 's@x' })
    expect(await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: { id: DRAFT, revision: 1 } })).toBe(RUN)
    expect(local.batches).toHaveLength(1)
    expect(local.batches[0]).toEqual([
      expect.stringMatching(/^insert into "aeo_opportunity_runs"/),
      expect.stringMatching(/^insert into "aeo_opportunity_versions"/),
      expect.stringMatching(/^delete from "aeo_opportunity_drafts"/),
    ])
    expect(await draftExists(DRAFT)).toBe(false)
    expect(await draftExists(OTHER_DRAFT)).toBe(true)
    expect(await count('aeo_opportunity_versions')).toBe(1)
  })
  it('a new version batches version and draft delete', async () => {
    await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: null })
    await createDraft({ id: DRAFT, source: draftSource, prospect: draftProspect, runId: RUN, staff: 's@x' })
    local.batches = []
    expect(await saveVersion({ id: V2, runId: RUN, presentation, fingerprint: 'f2', staff: 's@x', draft: { id: DRAFT, revision: 1 } })).toBe(V2)
    expect(local.batches).toEqual([[
      expect.stringMatching(/^insert into "aeo_opportunity_versions"/),
      expect.stringMatching(/^delete from "aeo_opportunity_drafts"/),
    ]])
    expect(await draftExists(DRAFT)).toBe(false)
    expect(await count('aeo_opportunity_versions')).toBe(2)
  })
  it('with no draft id there is no delete in either batch', async () => {
    await createDraft({ id: DRAFT, source: draftSource, prospect: draftProspect, runId: null, staff: 's@x' })
    await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: null })
    await saveVersion({ id: V2, runId: RUN, presentation, fingerprint: 'f2', staff: 's@x', draft: null })
    expect(local.batches.flat().some((s) => s.startsWith('delete'))).toBe(false)
    expect(local.batches.map((b) => b.length)).toEqual([2, 1])
    expect(await draftExists(DRAFT)).toBe(true)
  })
  it('a collision that is not a replay rolls the batch back and keeps the draft', async () => {
    await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: null })
    await createDraft({ id: DRAFT, source: draftSource, prospect: draftProspect, runId: RUN, staff: 's@x' })
    expect(await saveVersion({ id: RUN, runId: RUN, presentation, fingerprint: 'other', staff: 's@x', draft: { id: DRAFT, revision: 1 } })).toBeNull()
    expect(await draftExists(DRAFT)).toBe(true)
  })
  it('the duplicate id replay returns the id and deletes the draft', async () => {
    await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: null })
    await createDraft({ id: DRAFT, source: draftSource, prospect: draftProspect, runId: null, staff: 's@x' })
    expect(await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: { id: DRAFT, revision: 1 } })).toBe(RUN)
    expect(await draftExists(DRAFT)).toBe(false)
    expect(await count('aeo_opportunity_versions')).toBe(1)
  })
  it('a new version with the draft id of another run saves and leaves that draft in place', async () => {
    const OTHER_RUN = '55555555-5555-4555-8555-555555555555'
    await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: null })
    await saveVersion({ id: OTHER_RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: null })
    await createDraft({ id: DRAFT, source: draftSource, prospect: draftProspect, runId: OTHER_RUN, staff: 's@x' })
    await createDraft({ id: OTHER_DRAFT, source: draftSource, prospect: draftProspect, runId: null, staff: 's@x' })
    expect(await saveVersion({ id: V2, runId: RUN, presentation, fingerprint: 'f2', staff: 's@x', draft: { id: DRAFT, revision: 1 } })).toBe(V2)
    expect(await saveVersion({ id: uuidV(6), runId: RUN, presentation, fingerprint: 'f3', staff: 's@x', draft: { id: OTHER_DRAFT, revision: 1 } })).toBe(uuidV(6))
    expect(await draftExists(DRAFT)).toBe(true)
    expect(await draftExists(OTHER_DRAFT)).toBe(true)
    expect(await count('aeo_opportunity_versions')).toBe(4)
  })
  it('a first save with the draft id of a draft on a run saves and leaves that draft in place', async () => {
    await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: null })
    await createDraft({ id: DRAFT, source: draftSource, prospect: draftProspect, runId: RUN, staff: 's@x' })
    expect(await saveVersion({ id: V2, runId: null, presentation, fingerprint: 'f2', staff: 's@x', draft: { id: DRAFT, revision: 1 } })).toBe(V2)
    expect(await draftExists(DRAFT)).toBe(true)
  })
  it('a replay with the draft id of another opportunity leaves that draft in place', async () => {
    await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: null })
    await createDraft({ id: DRAFT, source: draftSource, prospect: draftProspect, runId: RUN, staff: 's@x' })
    expect(await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: { id: DRAFT, revision: 1 } })).toBe(RUN)
    expect(await draftExists(DRAFT)).toBe(true)
  })
  // Paul review fix 2: the delete matches the revision the saving tab holds, so another tab's newer edits are never lost.
  const setRevision = (id: string, revision: number) => local.pg.query('update aeo_opportunity_drafts set revision = $2 where id = $1', [id, revision])
  const revisionOf = async (id: string) => (await local.pg.query<{ revision: number }>('select revision from aeo_opportunity_drafts where id = $1', [id])).rows[0]?.revision
  const KEPT = `[aeo-opportunity-model] save kept its draft reason=draft-moved draft=${DRAFT} run=none`
  it('Paul review fix 2: a draft that moved past the saved revision is kept, the version saves, and one line says so', async () => {
    await createDraft({ id: DRAFT, source: draftSource, prospect: draftProspect, runId: null, staff: 's@x' })
    await setRevision(DRAFT, 7)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: { id: DRAFT, revision: 6 } })).toBe(RUN)
    expect(await count('aeo_opportunity_versions')).toBe(1)
    expect(await revisionOf(DRAFT)).toBe(7)
    expect(log.mock.calls.map((c) => c.join(' '))).toEqual([KEPT])
  })
  it('Paul review fix 2: a draft still at the saved revision is deleted, with no line', async () => {
    await createDraft({ id: DRAFT, source: draftSource, prospect: draftProspect, runId: null, staff: 's@x' })
    await setRevision(DRAFT, 7)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: { id: DRAFT, revision: 7 } })).toBe(RUN)
    expect(await draftExists(DRAFT)).toBe(false)
    expect(log).not.toHaveBeenCalled()
  })
  it('Paul review fix 2: the replay deletes only at the saved revision too', async () => {
    await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: null })
    await createDraft({ id: DRAFT, source: draftSource, prospect: draftProspect, runId: null, staff: 's@x' })
    await setRevision(DRAFT, 7)
    expect(await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: { id: DRAFT, revision: 6 } })).toBe(RUN)
    expect(await revisionOf(DRAFT)).toBe(7)
    expect(await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: { id: DRAFT, revision: 7 } })).toBe(RUN)
    expect(await draftExists(DRAFT)).toBe(false)
    expect(await count('aeo_opportunity_versions')).toBe(1)
  })
  it('a replay whose draft is already gone is harmless', async () => {
    await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: { id: DRAFT, revision: 1 } })
    expect(await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: { id: DRAFT, revision: 1 } })).toBe(RUN)
  })
})

// Fixtures written as SQL, so each test sets exactly the fields the hub reads.
type VersionFixture = { id: string; runId: string; savedAt: string; savedBy?: string; presented?: boolean; payload: unknown }
async function run(id: string, fields: { project?: string; brand?: string; domain?: string } = {}) {
  await local.pg.query('insert into aeo_opportunity_runs (id, project, brand, domain, created_by) values ($1, $2, $3, $4, $5)',
    [id, fields.project ?? 'Proj', fields.brand ?? 'Brand', fields.domain ?? 'brand.com', 's@x'])
}
async function version(v: VersionFixture) {
  await local.pg.query(
    `insert into aeo_opportunity_versions (id, run_id, payload, fingerprint, saved_by, saved_at, presented_by, presented_at)
     values ($1, $2, $3::jsonb, 'f', $4, $5, $6, $7)`,
    [v.id, v.runId, JSON.stringify(v.payload), v.savedBy ?? 's@x', v.savedAt, v.presented ? 's@x' : null, v.presented ? v.savedAt : null],
  )
}
async function draft(d: { id: string; runId?: string | null; source?: unknown; prospect?: unknown; step?: string; evidence?: unknown; updatedAt: string; updatedBy?: string }) {
  await local.pg.query(
    `insert into aeo_opportunity_drafts (id, run_id, source, prospect, step, inputs, evidence, evidence_token, created_by, updated_by, updated_at)
     values ($1, $2, $3::jsonb, $4::jsonb, $5, '{}'::jsonb, $6::jsonb, $7, 's@x', $8, $9)`,
    [d.id, d.runId ?? null, JSON.stringify(d.source ?? draftSource), JSON.stringify(d.prospect ?? draftProspect), d.step ?? 'prospect',
      d.evidence === undefined ? null : JSON.stringify(d.evidence), d.evidence === undefined ? null : 'tok', d.updatedBy ?? 's@x', d.updatedAt],
  )
}
const live = (scenario: string, headline: { label: string; value: string }, suggestedCount?: number) => ({
  version: 2, model: 'live-v1', inputs: { scenario },
  report: { results: { [scenario]: { headline } } },
  source: suggestedCount === undefined ? {} : { suggestedCount },
})
const sample = (headline: { label: string; value: string }) => ({ version: 1, model: 'sample-v1', inputs: { scenario: 'Base' }, report: { results: { Base: { headline } } } })
const rows = (...statuses: (string | null)[]) => ({ rows: statuses.map((matchStatus, i) => ({ promptId: `p${i}`, matchStatus })) })
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

describe('listOpportunities', () => {
  it('reads the real saved headline through the scenario that was shown', async () => {
    await saveVersion({ id: RUN, runId: null, presentation, fingerprint: 'f1', staff: 's@x', draft: null })
    const { rows: [row] } = await listOpportunities({ tab: 'all' })
    expect(row).toMatchObject({
      kind: 'run', id: RUN, runId: RUN, brand: 'Example Brand', domain: 'example.test', status: 'Saved', versionCount: 1,
      headline: { scenario: 'High', label: presentation.report.results.High.headline.label, value: presentation.report.results.High.headline.value },
      matches: 'Sample data', draftInProgress: false, step: null, evidenceLoaded: false, updatedBy: 's@x',
    })
  })

  it('never selects the evidence column or the whole payload', async () => {
    const query = vi.spyOn(local.pg, 'query')
    await listOpportunities({ tab: 'all', q: 'x', before: { updatedAt: '2026-12-08T10:00:00.000Z', id: RUN } })
    const sent = query.mock.calls.map((c) => String(c[0]))
    expect(sent.length).toBeGreaterThan(0)
    for (const text of sent) {
      // Evidence is only tested for presence or by a path test, never read out.
      for (const m of text.matchAll(/\bevidence\b(.{0,12})/g)) expect(m[1]).toMatch(/^\s*(is null|is not null|@\?)/)
      // Payload is only read through a JSON path operator.
      for (const m of text.matchAll(/\bpayload\b(.{0,4})/g)) expect(m[1]).toMatch(/^\s*(->|#>)/)
      expect(text).not.toMatch(/select\s+\*/i)
    }
  })

  it('status follows spec 9, and a run with an open draft is one row with draft in progress', async () => {
    const [saved, presented, withDraft, newDraft, runDraft] = [uuid(1), uuid(2), uuid(3), uuid(4), uuid(5)]
    await run(saved); await version({ id: saved, runId: saved, savedAt: '2026-12-01T10:00:00Z', payload: live('Base', { label: 'L', value: 'V' }) })
    await run(presented)
    await version({ id: presented, runId: presented, savedAt: '2026-12-02T10:00:00Z', payload: live('Base', { label: 'L', value: 'V' }) })
    await version({ id: uuid(20), runId: presented, savedAt: '2026-12-02T11:00:00Z', presented: true, payload: live('Base', { label: 'L', value: 'V' }) })
    await run(withDraft); await version({ id: withDraft, runId: withDraft, savedAt: '2026-12-03T10:00:00Z', payload: live('Base', { label: 'L', value: 'V' }) })
    await draft({ id: runDraft, runId: withDraft, updatedAt: '2026-12-01T09:00:00Z' })
    await draft({ id: newDraft, updatedAt: '2026-12-04T10:00:00Z' })
    const { rows: list, counts } = await listOpportunities({ tab: 'all' })
    expect(list.map((r) => [r.kind, r.id, r.status, r.draftInProgress])).toEqual([
      ['draft', newDraft, 'Draft', false],
      ['run', withDraft, 'Saved', true],
      ['run', presented, 'Presented', false],
      ['run', saved, 'Saved', false],
    ])
    expect(list.find((r) => r.id === presented)?.versionCount).toBe(2)
    expect(counts).toEqual({ all: 4, drafts: 1, saved: 2, presented: 1 })
    expect((await listOpportunities({ tab: 'drafts' })).rows.map((r) => r.id)).toEqual([newDraft])
    expect((await listOpportunities({ tab: 'saved' })).rows.map((r) => r.id)).toEqual([withDraft, saved])
    expect((await listOpportunities({ tab: 'presented' })).rows.map((r) => r.id)).toEqual([presented])
  })

  it('a draft row carries its step, whether evidence is loaded, and its prospect', async () => {
    await draft({ id: DRAFT, step: 'assumptions', evidence: rows('checked'), prospect: { project: 'P', brand: 'Acme', domain: 'acme.com', market: 'US' }, updatedAt: '2026-12-04T10:00:00.123Z', updatedBy: 'd@x' })
    await draft({ id: OTHER_DRAFT, step: 'prospect', updatedAt: '2026-12-03T10:00:00Z' })
    const { rows: [first, second] } = await listOpportunities({ tab: 'drafts' })
    expect(first).toEqual({
      kind: 'draft', id: DRAFT, runId: null, brand: 'Acme', domain: 'acme.com', status: 'Draft', draftInProgress: false,
      step: 'assumptions', evidenceLoaded: true, headline: null, versionCount: 0, matches: 'Checked',
      updatedAt: '2026-12-04T10:00:00.123Z', updatedBy: 'd@x', latestVersionId: null, draftId: DRAFT, market: 'US',
    })
    expect(second).toMatchObject({ step: 'prospect', evidenceLoaded: false, matches: 'None yet' })
  })

  it('matches: a version reads suggestedCount, with none reading Checked, a sample reading Sample data', async () => {
    const ids = [uuid(1), uuid(2), uuid(3), uuid(4)]
    const payloads = [live('Base', { label: 'L', value: 'V' }, 3), live('Base', { label: 'L', value: 'V' }, 0), live('Base', { label: 'L', value: 'V' }), sample({ label: 'S', value: '1' })]
    for (const [i, id] of ids.entries()) {
      await run(id); await version({ id, runId: id, savedAt: `2026-12-0${i + 1}T10:00:00Z`, payload: payloads[i] })
    }
    const byId = new Map((await listOpportunities({ tab: 'all' })).rows.map((r) => [r.id, r.matches]))
    expect(ids.map((id) => byId.get(id))).toEqual(['Suggested', 'Checked', 'Checked', 'Sample data'])
  })

  it('matches: a draft reads its evidence rows, None yet without evidence, Sample data on the sample', async () => {
    await draft({ id: uuid(1), evidence: rows('checked', 'suggested', null), updatedAt: '2026-12-01T10:00:00Z' })
    await draft({ id: uuid(2), evidence: rows('checked', null), updatedAt: '2026-12-02T10:00:00Z' })
    await draft({ id: uuid(3), updatedAt: '2026-12-03T10:00:00Z' })
    await draft({ id: uuid(4), source: { kind: 'sample' }, updatedAt: '2026-12-04T10:00:00Z' })
    const byId = new Map((await listOpportunities({ tab: 'all' })).rows.map((r) => [r.id, r.matches]))
    expect([1, 2, 3, 4].map((n) => byId.get(uuid(n)))).toEqual(['Suggested', 'Checked', 'None yet', 'Sample data'])
  })

  it('a run shows its newest version: headline, saved by and time, unless its open draft changed later', async () => {
    await run(RUN)
    await version({ id: uuid(1), runId: RUN, savedAt: '2026-12-01T10:00:00Z', savedBy: 'old@x', payload: live('Low', { label: 'Old', value: '1' }) })
    await version({ id: uuid(2), runId: RUN, savedAt: '2026-12-02T10:00:00Z', savedBy: 'new@x', payload: live('High', { label: 'New', value: '2' }) })
    expect((await listOpportunities({ tab: 'all' })).rows[0]).toMatchObject({
      headline: { scenario: 'High', label: 'New', value: '2' }, versionCount: 2, updatedAt: '2026-12-02T10:00:00.000Z', updatedBy: 'new@x',
    })
    await draft({ id: DRAFT, runId: RUN, updatedAt: '2026-12-05T10:00:00Z', updatedBy: 'drafter@x' })
    expect((await listOpportunities({ tab: 'all' })).rows[0]).toMatchObject({
      headline: { label: 'New', value: '2' }, draftInProgress: true, updatedAt: '2026-12-05T10:00:00.000Z', updatedBy: 'drafter@x',
    })
  })

  it('a run reads the forecast length of its newest version, and a version that stores none reads 12', async () => {
    const at = (months?: number) => {
      const payload = live('Base', { label: 'L', value: 'V' })
      return months === undefined ? payload : { ...payload, report: { ...payload.report, months } }
    }
    const months = async () => (await listOpportunities({ tab: 'all' })).rows[0].headline?.months
    await run(RUN)
    await version({ id: uuid(1), runId: RUN, savedAt: '2026-12-01T10:00:00Z', payload: at() })
    expect(await months()).toBe(12)
    await version({ id: uuid(2), runId: RUN, savedAt: '2026-12-02T10:00:00Z', payload: at(24) })
    expect(await months()).toBe(24)
    await version({ id: uuid(3), runId: RUN, savedAt: '2026-12-03T10:00:00Z', payload: at(12) })
    expect(await months()).toBe(12)
  })

  it("a run reads its newest version's country, a draft its own, and one that stores none reads the U.S.", async () => {
    const at = (market?: string) => ({ ...live('Base', { label: 'L', value: 'V' }), ...(market ? { prospect: { project: 'p', brand: 'b', domain: 'b.com', market } } : {}) })
    const markets = async () => Object.fromEntries((await listOpportunities({ tab: 'all' })).rows.map((r) => [r.id, r.market]))
    await run(RUN)
    await version({ id: uuid(1), runId: RUN, savedAt: '2026-12-01T10:00:00Z', payload: at() })
    await draft({ id: DRAFT, prospect: { project: 'P', brand: 'B', domain: 'b.ca', market: 'CA' }, updatedAt: '2026-12-01T09:00:00Z' })
    expect(await markets()).toEqual({ [RUN]: 'US', [DRAFT]: 'CA' })
    await version({ id: uuid(2), runId: RUN, savedAt: '2026-12-02T10:00:00Z', payload: at('GB') })
    expect(await markets()).toEqual({ [RUN]: 'GB', [DRAFT]: 'CA' })
  })

  it('a run carries its newest version id to open, and its open draft id when it has one (ruling R17)', async () => {
    await run(RUN)
    await version({ id: uuid(1), runId: RUN, savedAt: '2026-12-01T10:00:00Z', payload: live('Base', { label: 'Old', value: '1' }) })
    await version({ id: uuid(2), runId: RUN, savedAt: '2026-12-02T10:00:00Z', payload: live('Base', { label: 'New', value: '2' }) })
    expect((await listOpportunities({ tab: 'all' })).rows[0]).toMatchObject({ id: RUN, latestVersionId: uuid(2), draftId: null })
    await draft({ id: DRAFT, runId: RUN, updatedAt: '2026-12-01T09:00:00Z' })
    expect((await listOpportunities({ tab: 'all' })).rows[0]).toMatchObject({ id: RUN, latestVersionId: uuid(2), draftId: DRAFT, draftInProgress: true })
  })

  it('an older version presented and a newer one not reads Presented', async () => {
    await run(RUN)
    await version({ id: uuid(1), runId: RUN, savedAt: '2026-12-01T10:00:00Z', presented: true, payload: live('Base', { label: 'L', value: 'V' }) })
    await version({ id: uuid(2), runId: RUN, savedAt: '2026-12-02T10:00:00Z', payload: live('Base', { label: 'L', value: 'V' }) })
    expect((await listOpportunities({ tab: 'all' })).rows).toEqual([expect.objectContaining({ id: RUN, status: 'Presented', versionCount: 2 })])
  })

  it('a draft whose evidence rows all have no match reads Checked, as a version with suggestedCount 0 does', async () => {
    await draft({ id: uuid(1), evidence: rows(null, null), updatedAt: '2026-12-01T10:00:00Z' })
    expect((await listOpportunities({ tab: 'all' })).rows[0]?.matches).toBe('Checked')
  })

  it('q matches brand, domain, project and the last editor, case-insensitively, and counts follow q', async () => {
    await run(uuid(1), { brand: 'Zeta Foods' }); await version({ id: uuid(1), runId: uuid(1), savedAt: '2026-12-01T10:00:00Z', payload: live('Base', { label: 'L', value: 'V' }) })
    await run(uuid(2), { domain: 'zebra.com' }); await version({ id: uuid(2), runId: uuid(2), savedAt: '2026-12-02T10:00:00Z', payload: live('Base', { label: 'L', value: 'V' }) })
    await draft({ id: uuid(3), prospect: { project: 'ZED project', brand: 'b', domain: 'b.com', market: 'US' }, updatedAt: '2026-12-03T10:00:00Z' })
    await draft({ id: uuid(4), updatedBy: 'zelda@avenuez.com', updatedAt: '2026-12-04T10:00:00Z' })
    await draft({ id: uuid(5), updatedAt: '2026-12-05T10:00:00Z' })
    const found = await listOpportunities({ tab: 'all', q: 'ZE' })
    expect(found.rows.map((r) => r.id)).toEqual([uuid(4), uuid(3), uuid(2), uuid(1)])
    expect(found.counts).toEqual({ all: 4, drafts: 2, saved: 2, presented: 0 })
    expect((await listOpportunities({ tab: 'all', q: 'zelda' })).rows.map((r) => r.id)).toEqual([uuid(4)])
  })

  it('q escapes % and _ so they match literally', async () => {
    await draft({ id: uuid(1), prospect: { project: '100% juice', brand: 'b', domain: 'b.com', market: 'US' }, updatedAt: '2026-12-01T10:00:00Z' })
    await draft({ id: uuid(2), prospect: { project: 'plain', brand: 'b', domain: 'b.com', market: 'US' }, updatedAt: '2026-12-02T10:00:00Z' })
    await draft({ id: uuid(3), prospect: { project: 'snake_case', brand: 'b', domain: 'b.com', market: 'US' }, updatedAt: '2026-12-03T10:00:00Z' })
    expect((await listOpportunities({ tab: 'all', q: '%' })).rows.map((r) => r.id)).toEqual([uuid(1)])
    expect((await listOpportunities({ tab: 'all', q: '_' })).rows.map((r) => r.id)).toEqual([uuid(3)])
  })

  it('pages 50 at a time on updated_at then id, newest first, across drafts and runs', async () => {
    // 51 rows: 48 drafts, then three runs sharing one time, so the page ends inside the tie and the id breaks it.
    for (let n = 1; n <= 48; n++) await draft({ id: uuid(n), updatedAt: new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString() })
    for (const n of [51, 52, 53]) {
      await run(uuid(n)); await version({ id: uuid(n), runId: uuid(n), savedAt: '2026-10-01T00:00:00Z', payload: live('Base', { label: 'L', value: 'V' }) })
    }
    const first = await listOpportunities({ tab: 'all' })
    expect(first.rows).toHaveLength(50)
    expect(first.rows[0]?.id).toBe(uuid(48))
    expect(first.rows.slice(47).map((r) => [r.kind, r.id])).toEqual([['draft', uuid(1)], ['run', uuid(53)], ['run', uuid(52)]])
    expect(first.next).toEqual({ updatedAt: '2026-10-01T00:00:00.000Z', id: uuid(52) })
    expect(first.counts.all).toBe(51)
    const second = await listOpportunities({ tab: 'all', before: first.next! })
    expect(second.rows.map((r) => r.id)).toEqual([uuid(51)])
    expect(second.next).toBeNull()
    expect(second.counts.all).toBe(51)
  })

  it('q matches a backslash literally', async () => {
    await draft({ id: uuid(1), prospect: { project: 'a\\b', brand: 'b', domain: 'b.com', market: 'US' }, updatedAt: '2026-12-01T10:00:00Z' })
    await draft({ id: uuid(2), prospect: { project: 'ab', brand: 'b', domain: 'b.com', market: 'US' }, updatedAt: '2026-12-02T10:00:00Z' })
    expect((await listOpportunities({ tab: 'all', q: '\\' })).rows.map((r) => r.id)).toEqual([uuid(1)])
    expect((await listOpportunities({ tab: 'all', q: 'a\\b' })).rows.map((r) => r.id)).toEqual([uuid(1)])
  })

  it('a draft and a run tied on updated_at across the page boundary: no duplicate, no gap', async () => {
    for (let n = 1; n <= 49; n++) await draft({ id: uuid(n), updatedAt: new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString() })
    await draft({ id: uuid(60), updatedAt: '2026-10-01T00:00:00Z' })
    await run(uuid(61)); await version({ id: uuid(61), runId: uuid(61), savedAt: '2026-10-01T00:00:00Z', payload: live('Base', { label: 'L', value: 'V' }) })
    const first = await listOpportunities({ tab: 'all' })
    expect(first.rows.at(-1)).toMatchObject({ kind: 'run', id: uuid(61) })
    expect(first.next).toEqual({ updatedAt: '2026-10-01T00:00:00.000Z', id: uuid(61) })
    const second = await listOpportunities({ tab: 'all', before: first.next! })
    expect(second.rows.map((r) => [r.kind, r.id])).toEqual([['draft', uuid(60)]])
    expect(second.next).toBeNull()
    const ids = [...first.rows, ...second.rows].map((r) => r.id)
    expect(new Set(ids).size).toBe(51)
    expect(ids).toHaveLength(51)
  })

  it('a cursor at millisecond precision never skips a row whose time has microseconds', async () => {
    await draft({ id: uuid(1), updatedAt: '2026-12-01T10:00:00.123999Z' })
    await draft({ id: uuid(2), updatedAt: '2026-12-01T10:00:00.123456Z' })
    const { rows: [top] } = await listOpportunities({ tab: 'all' })
    expect(top).toMatchObject({ id: uuid(2), updatedAt: '2026-12-01T10:00:00.123Z' })
    expect((await listOpportunities({ tab: 'all', before: { updatedAt: top!.updatedAt, id: top!.id } })).rows.map((r) => r.id)).toEqual([uuid(1)])
  })

  it('exactly 50 rows is one page with no next', async () => {
    for (let n = 1; n <= 50; n++) await draft({ id: uuid(n), updatedAt: new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString() })
    expect((await listOpportunities({ tab: 'all' })).next).toBeNull()
  })

  it('an empty hub returns no rows, zero counts and no next', async () => {
    expect(await listOpportunities({ tab: 'all' })).toEqual({ rows: [], counts: { all: 0, drafts: 0, saved: 0, presented: 0 }, next: null })
  })

  it('refuses a malformed cursor', async () => {
    await expect(listOpportunities({ tab: 'all', before: { updatedAt: 'yesterday', id: RUN } })).rejects.toThrow()
    await expect(listOpportunities({ tab: 'all', before: { updatedAt: '2026-12-01T00:00:00.000Z', id: 'nope' } })).rejects.toThrow()
  })
})

describe('latestRunModelId (Task 16 fix round 1, ruling R25)', () => {
  it('reads the rates id of the run\'s latest version, the built-in id when it recorded none, and null for no version', async () => {
    expect(await latestRunModelId(RUN)).toBeNull()
    const old = makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES))
    await saveVersion({ id: RUN, runId: null, presentation: old, fingerprint: 'f1', staff: 's@x', draft: null })
    expect(await latestRunModelId(RUN)).toBe(BUILTIN_MODEL_ID)
    const newer = makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES), undefined, { id: 'b'.repeat(64), rates: MODEL_RATES })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(Date.now() + 60_000))
    await saveVersion({ id: V2, runId: RUN, presentation: newer, fingerprint: 'f2', staff: 's@x', draft: null })
    vi.useRealTimers()
    expect(await latestRunModelId(RUN)).toBe('b'.repeat(64))
  })
})

describe('recordReviewed (docs/superpowers/specs/2026-12-16-aeo-opportunity-review-follow-ups-design.md, 4.2)', () => {
  const save = (id = RUN, runId: string | null = null) => saveVersion({ id, runId, presentation, fingerprint: `f-${id}`, staff: 's@x', draft: null })

  it('a new version has no review, and so does a new version of a reviewed one', async () => {
    await save()
    expect(await getSavedVersion(RUN)).toMatchObject({ reviewedBy: null, reviewedAt: null })
    await recordReviewed(RUN, 'first@x')
    await save(V2, RUN)
    expect(await getSavedVersion(V2)).toMatchObject({ reviewedBy: null, reviewedAt: null })
  })
  it('keeps the first reviewer, and answers a second call with the first', async () => {
    await save()
    const first = await recordReviewed(RUN, 'first@x')
    expect(first).toEqual({ reviewedBy: 'first@x', reviewedAt: expect.any(Date) })
    expect(await recordReviewed(RUN, 'second@x')).toEqual(first)
    expect(await getSavedVersion(RUN)).toMatchObject(first!)
  })
  it('two people at once both get the one that was stored', async () => {
    await save()
    const [a, b] = await Promise.all([recordReviewed(RUN, 'a@x'), recordReviewed(RUN, 'b@x')])
    expect(a).toEqual(b)
    expect(await getSavedVersion(RUN)).toMatchObject(a!)
  })
  it('an unknown version is null', async () => {
    expect(await recordReviewed(RUN, 'first@x')).toBeNull()
  })
  it('the database refuses half a review', async () => {
    await save()
    for (const half of [`reviewed_by = 'a@x'`, 'reviewed_at = now()']) {
      await expect(local.pg.query(`update aeo_opportunity_versions set ${half} where id = '${RUN}'`)).rejects.toThrow('aeo_opportunity_versions_review_pair')
    }
  })
  it('a review and a presentation never change each other, the payload or its fingerprint', async () => {
    await save()
    const before = await getSavedVersion(RUN)
    const review = await recordReviewed(RUN, 'first@x')
    expect(await getSavedVersion(RUN)).toEqual({ ...before, ...review })
    await recordPresented(RUN, 'later@x')
    expect(await getSavedVersion(RUN)).toEqual({ ...before, ...review, presentedBy: 'later@x', presentedAt: expect.any(Date) })
  })
})
