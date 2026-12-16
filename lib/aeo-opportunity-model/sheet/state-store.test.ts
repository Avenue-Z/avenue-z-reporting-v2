// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILTIN_CONFIG } from './config'
import { markPosted, readSheetState, releaseLease, takeLease, writeCheck } from './state-store'

const local = vi.hoisted(() => ({ pg: null as unknown as PGlite, db: null as unknown as ReturnType<typeof drizzle> }))
vi.mock('@/lib/db/client', () => ({ db: new Proxy({}, { get: (_target, key) => Reflect.get(local.db, key) }) }))

const T0 = new Date('2026-12-08T15:00:00.000Z')
const plus = (ms: number) => new Date(T0.getTime() + ms)
const MIN = 60_000

beforeAll(async () => {
  local.pg = new PGlite()
  await local.pg.exec(await readFile('drizzle/0037_aeo_model_sheet_state.sql', 'utf8'))
  local.db = drizzle(local.pg)
})
beforeEach(async () => { await local.pg.exec('truncate aeo_model_sheet_state') })
afterAll(async () => local.pg.close())

describe('sheet state store', () => {
  it('reads null before the first check', async () => {
    expect(await readSheetState()).toBeNull()
  })

  it('takes the lease once, refuses a second before it expires, and takes it again after', async () => {
    expect(await takeLease(T0)).toEqual(plus(2 * MIN))
    expect(await takeLease(plus(1 * MIN))).toBeNull()
    expect(await takeLease(plus(3 * MIN))).toEqual(plus(5 * MIN))
  })

  it('the first lease creates the row with empty defaults', async () => {
    await takeLease(T0)
    expect(await readSheetState()).toEqual({
      config: null,
      modelId: null,
      acceptedAt: null,
      checkedAt: null,
      okAt: null,
      consecutiveFailures: 0,
      leaseUntil: plus(2 * MIN),
      structureHash: null,
      problems: [],
      postedProblemsHash: null,
      postedConfig: null,
    })
  })

  it('a stale release leaves the newer lease in place, and its own release frees it', async () => {
    const first = await takeLease(T0)
    const second = await takeLease(plus(3 * MIN))
    expect(first).not.toBeNull()
    await releaseLease(first as Date)
    expect((await readSheetState())?.leaseUntil).toEqual(second)
    expect(await takeLease(plus(4 * MIN))).toBeNull()
    await releaseLease(second as Date)
    expect((await readSheetState())?.leaseUntil).toBeNull()
    expect(await takeLease(plus(4 * MIN))).toEqual(plus(6 * MIN))
  })

  it('writeCheck then readSheetState round trips and leaves the lease and posted markers alone', async () => {
    const lease = await takeLease(T0)
    await markPosted({ postedProblemsHash: 'h1', postedConfig: BUILTIN_CONFIG })
    const next = {
      config: BUILTIN_CONFIG,
      modelId: 'abc',
      acceptedAt: plus(1000),
      checkedAt: plus(2000),
      okAt: plus(3000),
      consecutiveFailures: 2,
      structureHash: 'sh',
      problems: [{ kind: 'value' as const, key: 'k', message: 'm', detail: 'd' }],
    }
    await writeCheck(next)
    expect(await readSheetState()).toEqual({
      ...next,
      leaseUntil: lease,
      postedProblemsHash: 'h1',
      postedConfig: BUILTIN_CONFIG,
    })
  })

  it('markPosted sets only the fields it is given', async () => {
    await takeLease(T0)
    await markPosted({ postedProblemsHash: 'h1' })
    expect(await readSheetState()).toMatchObject({ postedProblemsHash: 'h1', postedConfig: null })
    await markPosted({ postedConfig: BUILTIN_CONFIG })
    expect(await readSheetState()).toMatchObject({ postedProblemsHash: 'h1', postedConfig: BUILTIN_CONFIG })
  })

  it('refuses a second row', async () => {
    await expect(local.pg.exec(`insert into aeo_model_sheet_state (id) values (2)`)).rejects.toThrow()
  })

  it('throws on a malformed stored config', async () => {
    await local.pg.exec(`insert into aeo_model_sheet_state (id, config) values (1, '{"rates":{}}')`)
    await expect(readSheetState()).rejects.toThrow()
  })

  it('throws on malformed stored problems', async () => {
    await local.pg.exec(`insert into aeo_model_sheet_state (id, problems) values (1, '[{"kind":"other"}]')`)
    await expect(readSheetState()).rejects.toThrow()
  })

  it('throws when the table is missing (migration not applied)', async () => {
    const saved = local.db
    const bare = new PGlite()
    try {
      local.db = drizzle(bare)
      await expect(readSheetState()).rejects.toThrow()
    } finally {
      local.db = saved
      await bare.close()
    }
  })
})
