// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { KEEP_DAYS, keepVolume, readKeptVolumes, volumeStore } from './profound-volume-store'

const local = vi.hoisted(() => ({ pg: null as unknown as PGlite, db: null as unknown as ReturnType<typeof drizzle>, used: 0 }))
vi.mock('@/lib/db/client', () => ({
  db: new Proxy({}, { get: (_target, key) => { local.used++; return Reflect.get(local.db, key) } }),
}))

const DAY = 24 * 60 * 60 * 1000
const now = new Date('2026-12-14T12:00:00.000Z')

beforeAll(async () => {
  local.pg = new PGlite()
  await local.pg.exec((await readFile('drizzle/0039_aeo_opportunity_profound_volumes.sql', 'utf8')).replaceAll('--> statement-breakpoint', ''))
  local.db = drizzle(local.pg)
})
beforeEach(async () => { await local.pg.exec('truncate aeo_opportunity_profound_volumes'); local.used = 0 })
afterAll(async () => local.pg.close())

describe('profound volume store', () => {
  it('exposes KEEP_DAYS and the store pair', () => {
    expect(KEEP_DAYS).toBe(30)
    expect(volumeStore).toEqual({ readKept: readKeptVolumes, keep: keepVolume })
  })

  it('keeps a volume and reads it back for that key and month only', async () => {
    const fetchedAt = new Date(now.getTime() - DAY)
    await keepVolume({ keywordKey: 'running shoes', month: '2026-11', volume: 462842, fetchedAt })
    const got = await readKeptVolumes(['running shoes', 'hair loss'], '2026-11', now)
    expect(got).toEqual(new Map([['running shoes', { volume: 462842, fetchedAt: fetchedAt.toISOString() }]]))
    expect((await readKeptVolumes(['running shoes'], '2026-10', now)).size).toBe(0)
  })

  it('a second keep for the same key and month replaces volume and fetched_at', async () => {
    const first = new Date(now.getTime() - 5 * DAY)
    const second = new Date(now.getTime() - DAY)
    await keepVolume({ keywordKey: 'k', month: '2026-11', volume: 1, fetchedAt: first })
    await keepVolume({ keywordKey: 'k', month: '2026-11', volume: 2, fetchedAt: second })
    expect(await readKeptVolumes(['k'], '2026-11', now)).toEqual(new Map([['k', { volume: 2, fetchedAt: second.toISOString() }]]))
    const count = await local.pg.query('select count(*)::int as n from aeo_opportunity_profound_volumes')
    expect((count.rows[0] as { n: number }).n).toBe(1)
  })

  it('a row older than KEEP_DAYS reads as missing', async () => {
    await keepVolume({ keywordKey: 'old', month: '2026-11', volume: 5, fetchedAt: new Date(now.getTime() - KEEP_DAYS * DAY - 1) })
    await keepVolume({ keywordKey: 'fresh', month: '2026-11', volume: 6, fetchedAt: new Date(now.getTime() - 29 * DAY) })
    const got = await readKeptVolumes(['old', 'fresh'], '2026-11', now)
    expect([...got.keys()]).toEqual(['fresh'])
  })

  it('a row with a negative or non-finite volume reads as missing', async () => {
    const at = new Date(now.getTime() - DAY).toISOString()
    for (const [k, v] of [['neg', '-1'], ['nan', "'NaN'"], ['inf', "'Infinity'"], ['ok', '0']]) {
      await local.pg.exec(`insert into aeo_opportunity_profound_volumes values ('${k}', '2026-11', ${v}, '${at}')`)
    }
    const got = await readKeptVolumes(['neg', 'nan', 'inf', 'ok'], '2026-11', now)
    expect([...got.keys()]).toEqual(['ok'])
  })

  it('an empty key list makes no query and returns an empty Map', async () => {
    expect(await readKeptVolumes([], '2026-11', now)).toEqual(new Map())
    expect(local.used).toBe(0)
  })
})
