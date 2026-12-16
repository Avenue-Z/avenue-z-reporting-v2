// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { EARLY_DAYS, EARLY_KEEP_DAYS, KEEP_DAYS, keepVolume, readKeptVolumes, volumeStore } from './profound-volume-store'
import { profoundSettingsKey } from './vendors/profound'

const local = vi.hoisted(() => ({ pg: null as unknown as PGlite, db: null as unknown as ReturnType<typeof drizzle>, used: 0 }))
vi.mock('@/lib/db/client', () => ({
  db: new Proxy({}, { get: (_target, key) => { local.used++; return Reflect.get(local.db, key) } }),
}))

const DAY = 24 * 60 * 60 * 1000
const now = new Date('2026-12-14T12:00:00.000Z')
// Today's Profound request settings: USA, chatgpt.com, phrase_match, no organization.
const S = profoundSettingsKey('US')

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
    expect(EARLY_DAYS).toBe(7)
    expect(EARLY_KEEP_DAYS).toBe(1)
    expect(volumeStore).toEqual({ readKept: readKeptVolumes, keep: keepVolume })
  })

  it('keeps a volume and reads it back for that key and month only', async () => {
    const fetchedAt = new Date(now.getTime() - DAY)
    await keepVolume({ keywordKey: 'running shoes', month: '2026-11', settingsKey: S, volume: 462842, fetchedAt })
    const got = await readKeptVolumes(['running shoes', 'hair loss'], '2026-11', S, now)
    expect(got).toEqual(new Map([['running shoes', { volume: 462842, fetchedAt: fetchedAt.toISOString() }]]))
    expect((await readKeptVolumes(['running shoes'], '2026-10', S, now)).size).toBe(0)
  })

  it('a second keep for the same key and month replaces volume and fetched_at', async () => {
    const first = new Date(now.getTime() - 5 * DAY)
    const second = new Date(now.getTime() - DAY)
    await keepVolume({ keywordKey: 'k', month: '2026-11', settingsKey: S, volume: 1, fetchedAt: first })
    await keepVolume({ keywordKey: 'k', month: '2026-11', settingsKey: S, volume: 2, fetchedAt: second })
    expect(await readKeptVolumes(['k'], '2026-11', S, now)).toEqual(new Map([['k', { volume: 2, fetchedAt: second.toISOString() }]]))
    const count = await local.pg.query('select count(*)::int as n from aeo_opportunity_profound_volumes')
    expect((count.rows[0] as { n: number }).n).toBe(1)
  })

  it('a row older than KEEP_DAYS reads as missing', async () => {
    // October rows: fetched on Nov 14 and 15, after October's first EARLY_DAYS, so the 30-day rule applies. (These rows
    // were November's before the early rule, fetched mid-November, which profound.ts:34 never allows.)
    await keepVolume({ keywordKey: 'old', month: '2026-10', settingsKey: S, volume: 5, fetchedAt: new Date(now.getTime() - KEEP_DAYS * DAY - 1) })
    await keepVolume({ keywordKey: 'fresh', month: '2026-10', settingsKey: S, volume: 6, fetchedAt: new Date(now.getTime() - 29 * DAY) })
    const got = await readKeptVolumes(['old', 'fresh'], '2026-10', S, now)
    expect([...got.keys()]).toEqual(['fresh'])
  })

  it('a row with a negative or non-finite volume reads as missing', async () => {
    const at = new Date(now.getTime() - DAY).toISOString()
    for (const [k, v] of [['neg', '-1'], ['nan', "'NaN'"], ['inf', "'Infinity'"], ['ok', '0']]) {
      await local.pg.exec(`insert into aeo_opportunity_profound_volumes (keyword_key, month, settings_key, volume, fetched_at) values ('${k}', '2026-11', '${S}', ${v}, '${at}')`)
    }
    const got = await readKeptVolumes(['neg', 'nan', 'inf', 'ok'], '2026-11', S, now)
    expect([...got.keys()]).toEqual(['ok'])
  })

  // Issue #757: the answer depends on the request settings, so a row kept under other settings is never served.
  it('a row kept under other request settings is not served, and both can be kept side by side', async () => {
    const at = new Date(now.getTime() - DAY)
    const others = [
      profoundSettingsKey('US', '3f1c2b4a-1111-4222-8333-444455556666'),
      'GBR|chatgpt.com|phrase_match|-', 'USA|perplexity.ai|phrase_match|-', 'USA|chatgpt.com|exact_match|-',
    ]
    for (const [i, other] of others.entries()) await keepVolume({ keywordKey: 'k', month: '2026-11', settingsKey: other, volume: i + 1, fetchedAt: at })
    expect((await readKeptVolumes(['k'], '2026-11', S, now)).size).toBe(0)
    await keepVolume({ keywordKey: 'k', month: '2026-11', settingsKey: S, volume: 99, fetchedAt: at })
    expect(await readKeptVolumes(['k'], '2026-11', S, now)).toEqual(new Map([['k', { volume: 99, fetchedAt: at.toISOString() }]]))
    expect(await readKeptVolumes(['k'], '2026-11', others[0], now)).toEqual(new Map([['k', { volume: 1, fetchedAt: at.toISOString() }]]))
  })

  // Paul's review of #755: Profound does not say whether a finished month is revised, so an answer fetched in the month's
  // first EARLY_DAYS after it ends (UTC, as profoundMonthWindow counts months) is asked again after EARLY_KEEP_DAYS.
  it.each([
    ['fetched Dec 3, read 11 days later', '2026-12-03T00:00:00.000Z', '2026-12-14T12:00:00.000Z', false],
    ['fetched in the last ms of the early days, read 12 hours later', '2026-12-07T23:59:59.999Z', '2026-12-08T11:59:59.999Z', true],
    ['fetched in the last ms of the early days, read just over a day later', '2026-12-07T23:59:59.999Z', '2026-12-09T00:00:00.000Z', false],
    ['fetched exactly when the early days end, read 29 days later', '2026-12-08T00:00:00.000Z', '2027-01-06T00:00:00.000Z', true],
    ['fetched exactly when the early days end, read just over 30 days later', '2026-12-08T00:00:00.000Z', '2027-01-07T00:00:00.001Z', false],
  ])('November %s: served %s', async (_what, fetched, readAt, served) => {
    await keepVolume({ keywordKey: 'k', month: '2026-11', settingsKey: S, volume: 7, fetchedAt: new Date(fetched) })
    expect((await readKeptVolumes(['k'], '2026-11', S, new Date(readAt))).has('k')).toBe(served)
  })

  it('a December answer fetched Jan 2 uses the early keep: the year rolls over', async () => {
    await keepVolume({ keywordKey: 'k', month: '2026-12', settingsKey: S, volume: 7, fetchedAt: new Date('2027-01-02T00:00:00.000Z') })
    expect((await readKeptVolumes(['k'], '2026-12', S, new Date('2027-01-02T23:00:00.000Z'))).has('k')).toBe(true)
    expect((await readKeptVolumes(['k'], '2026-12', S, new Date('2027-01-03T00:00:00.001Z'))).has('k')).toBe(false)
  })

  it('an empty key list makes no query and returns an empty Map', async () => {
    expect(await readKeptVolumes([], '2026-11', S, now)).toEqual(new Map())
    expect(local.used).toBe(0)
  })
})
