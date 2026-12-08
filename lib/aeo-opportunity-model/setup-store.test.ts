// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultScope, keepCurrentMatches, matchesSchema, scopeSchema, type Match, type SetupScope } from './setup'
import { readSetup, saveSetup } from './setup-store'

const local = vi.hoisted(() => ({ pg: null as unknown as PGlite, db: null as unknown as ReturnType<typeof drizzle> }))
vi.mock('@/lib/db/client', () => ({ db: new Proxy({}, { get: (_target, key) => Reflect.get(local.db, key) }) }))

const scope: SetupScope = { startDate: '2026-11-01', endDate: '2026-11-30', channelIds: ['chatgpt'], profoundMonth: '2026-11' }
const matches: Match[] = [{ promptId: 'p1', profoundTerm: 'term', ahrefsKeyword: null }]

beforeAll(async () => {
  local.pg = new PGlite()
  await local.pg.exec(await readFile('drizzle/0036_aeo_opportunity_pitch_setups.sql', 'utf8'))
  local.db = drizzle(local.pg)
})
beforeEach(async () => { await local.pg.exec('truncate aeo_opportunity_pitch_setups') })
afterAll(async () => local.pg.close())

describe('setup store', () => {
  it('inserts at revision 1 and reads it back', async () => {
    expect(await saveSetup({ projectId: 'a', expectedRevision: null, scope, matches, staff: 's@x' })).toEqual({ revision: 1 })
    const read = await readSetup('a')
    expect(read).toMatchObject({ projectId: 'a', scope, matches, revision: 1, updatedBy: 's@x' })
  })
  it('updates at revision 1 to 2', async () => {
    await saveSetup({ projectId: 'a', expectedRevision: null, scope, matches, staff: 's@x' })
    expect(await saveSetup({ projectId: 'a', expectedRevision: 1, scope, matches: [], staff: 't@x' })).toEqual({ revision: 2 })
    expect((await readSetup('a'))?.matches).toEqual([])
  })
  it('refuses a stale revision and leaves the row unchanged', async () => {
    await saveSetup({ projectId: 'a', expectedRevision: null, scope, matches, staff: 's@x' })
    await saveSetup({ projectId: 'a', expectedRevision: 1, scope, matches, staff: 's@x' })
    expect(await saveSetup({ projectId: 'a', expectedRevision: 1, scope, matches: [], staff: 't@x' })).toBeNull()
    expect(await readSetup('a')).toMatchObject({ revision: 2, matches, updatedBy: 's@x' })
  })
  it('refuses a second insert', async () => {
    await saveSetup({ projectId: 'a', expectedRevision: null, scope, matches, staff: 's@x' })
    expect(await saveSetup({ projectId: 'a', expectedRevision: null, scope, matches: [], staff: 't@x' })).toBeNull()
    expect((await readSetup('a'))?.matches).toEqual(matches)
  })
  it('reads null for an unknown id', async () => {
    expect(await readSetup('missing')).toBeNull()
  })
  it('throws on a malformed stored row', async () => {
    await local.pg.exec(`insert into aeo_opportunity_pitch_setups values ('bad','{}','[{"promptId":""}]',1,'s',now())`)
    await expect(readSetup('bad')).rejects.toThrow()
  })
})

describe('setup', () => {
  const row = (promptId: string, profoundTerm: string | null = 't', ahrefsKeyword: string | null = null): Match => ({ promptId, profoundTerm, ahrefsKeyword })
  it('refuses an Ahrefs-only row with the exact message', () => {
    const result = matchesSchema.safeParse([row('p1', null, 'kw')])
    expect(result.success).toBe(false)
    expect(result.error?.issues[0].message).toBe('Add a Profound term, or remove the Ahrefs keyword.')
  })
  it('refuses 501 matches and duplicate prompt ids', () => {
    expect(matchesSchema.safeParse(Array.from({ length: 501 }, (_, i) => row(`p${i}`))).success).toBe(false)
    expect(matchesSchema.safeParse(Array.from({ length: 500 }, (_, i) => row(`p${i}`))).success).toBe(true)
    expect(matchesSchema.safeParse([row('p1'), row('p1')]).success).toBe(false)
  })
  it('refuses a comma in an Ahrefs keyword', () => {
    expect(matchesSchema.safeParse([row('p1', 't', 'a,b')]).success).toBe(false)
  })
  it('keeps current matches and counts the dropped', () => {
    const all = ['a', 'b', 'c', 'd', 'e'].map((id) => row(id))
    const { kept, dropped } = keepCurrentMatches(all, new Set(['a', 'c', 'e']))
    expect(kept.map((m) => m.promptId)).toEqual(['a', 'c', 'e'])
    expect(dropped).toBe(2)
  })
  it('defaults to the last 30 days ending yesterday and the previous month', () => {
    const d = defaultScope(['x'], new Date('2027-01-01T02:00:00Z'))
    expect(d).toEqual({ startDate: '2026-12-02', endDate: '2026-12-31', channelIds: ['x'], profoundMonth: '2026-12' })
  })
  it('checks every engine up to the 20 the scope allows, and none past it', () => {
    const now = new Date('2026-12-08T12:00:00Z')
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `ch-${i}`)
    expect(defaultScope(ids(20), now).channelIds).toEqual(ids(20))
    expect(defaultScope(ids(21), now).channelIds).toEqual([])
    expect(scopeSchema(now).safeParse(defaultScope(ids(20), now)).success).toBe(true)
  })
  it('refuses an end date after today and the current month', () => {
    const now = new Date('2026-12-08T12:00:00Z')
    const schema = scopeSchema(now)
    expect(schema.safeParse({ ...scope, endDate: '2026-12-09', profoundMonth: '2026-11' }).success).toBe(false)
    expect(schema.safeParse({ ...scope, profoundMonth: '2026-12' }).success).toBe(false)
    expect(schema.safeParse({ ...scope, endDate: '2026-12-08' }).success).toBe(true)
    expect(schema.safeParse({ ...scope, startDate: '2026-12-01', endDate: '2026-11-30' }).success).toBe(false)
    expect(schema.safeParse({ ...scope, channelIds: ['a', 'a'] }).success).toBe(false)
    expect(schema.safeParse({ ...scope, channelIds: [] }).success).toBe(false)
  })
})
