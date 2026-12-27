// @vitest-environment node
import { readdir, readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { markUninstalled, purgeRedacted, queueMissedRedacts, recordOpen, requestRedact, shopForClient } from './installs'

const local = vi.hoisted(() => ({ pg: null as unknown as PGlite, db: null as unknown as ReturnType<typeof drizzle> }))
vi.mock('@/lib/db/client', () => ({ db: new Proxy({}, { get: (_target, key) => Reflect.get(local.db, key) }) }))

const T = (h: number) => new Date(Date.UTC(2026, 11, 20, 0) + h * 3_600_000)
const SHOP = 'test-store.myshopify.com'
const OTHER = 'other-store.myshopify.com'
const CLIENT = '11111111-1111-4111-8111-111111111111'
const CLIENT2 = '22222222-2222-4222-8222-222222222222'

type Row = { installed_at: Date; last_opened_at: Date; uninstalled_at: Date | null; redact_requested_at: Date | null; client_id: string | null }
const row = async (shop = SHOP) =>
  (await local.pg.query<Row>('select * from shopify_installs where shop_domain = $1', [shop])).rows[0]

beforeAll(async () => {
  local.pg = new PGlite()
  // The foreign key needs only the clients id column.
  await local.pg.exec('create table clients (id uuid primary key)')
  // Found by its name, not its number, so renumbering the migration does not break this.
  const file = (await readdir('drizzle')).find((f) => f.endsWith('_shopify_installs.sql'))
  await local.pg.exec((await readFile(`drizzle/${file}`, 'utf8')).replaceAll('--> statement-breakpoint', ''))
  local.db = drizzle(local.pg)
})
beforeEach(async () => {
  await local.pg.exec('truncate shopify_installs; truncate clients cascade')
  await local.pg.exec(`insert into clients (id) values ('${CLIENT}'), ('${CLIENT2}')`)
})
afterAll(async () => local.pg.close())

describe('shopify installs', () => {
  it('opening twice keeps the first install date and moves last_opened_at', async () => {
    await recordOpen(SHOP, T(0))
    await recordOpen(SHOP, T(5))
    const r = await row()
    expect(r.installed_at).toEqual(T(0))
    expect(r.last_opened_at).toEqual(T(5))
  })
  it('an older open never moves last_opened_at back', async () => {
    await recordOpen(SHOP, T(5))
    await recordOpen(SHOP, T(2))
    expect((await row()).last_opened_at).toEqual(T(5))
  })
  it('opening reports linked only when client_id is set', async () => {
    expect(await recordOpen(SHOP, T(0))).toEqual({ linked: false })
    await local.pg.query('update shopify_installs set client_id = $1 where shop_domain = $2', [CLIENT, SHOP])
    expect(await recordOpen(SHOP, T(1))).toEqual({ linked: true })
  })
  it('uninstall then reopen clears uninstalled_at and sets a new installed_at', async () => {
    await recordOpen(SHOP, T(0))
    await markUninstalled(SHOP, T(1))
    expect((await row()).uninstalled_at).toEqual(T(1))
    await recordOpen(SHOP, T(2))
    const r = await row()
    expect(r.uninstalled_at).toBeNull()
    expect(r.installed_at).toEqual(T(2))
  })
  it('a late uninstall from before the last open is ignored', async () => {
    await recordOpen(SHOP, T(5))
    await markUninstalled(SHOP, T(1))
    expect((await row()).uninstalled_at).toBeNull()
  })
  it('a repeated uninstall keeps the first time', async () => {
    await recordOpen(SHOP, T(0))
    await markUninstalled(SHOP, T(1))
    await markUninstalled(SHOP, T(3))
    expect((await row()).uninstalled_at).toEqual(T(1))
  })
  it('uninstall for a store never seen changes nothing', async () => {
    await markUninstalled(OTHER, T(1))
    expect(await requestRedact(OTHER, T(60))).toBe(false)
    expect(await row(OTHER)).toBeUndefined()
  })
  it('redact with a lost uninstall webhook: a last open 50h before applies, and the row reads as uninstalled', async () => {
    await recordOpen(SHOP, T(0))
    expect(await requestRedact(SHOP, T(50))).toBe(true)
    const r = await row()
    expect(r.redact_requested_at).toEqual(T(50))
    expect(r.uninstalled_at).toEqual(T(50))
  })
  it('redact keeps an uninstall time already recorded and the first redact time', async () => {
    await recordOpen(SHOP, T(0))
    await markUninstalled(SHOP, T(1))
    expect(await requestRedact(SHOP, T(49))).toBe(true)
    expect(await requestRedact(SHOP, T(50))).toBe(true)
    const r = await row()
    expect(r.uninstalled_at).toEqual(T(1))
    expect(r.redact_requested_at).toEqual(T(49))
  })
  it('redact is ignored when the store reopened after uninstalling', async () => {
    await recordOpen(SHOP, T(0))
    await markUninstalled(SHOP, T(1))
    await recordOpen(SHOP, T(10))
    expect(await requestRedact(SHOP, T(49))).toBe(false)
    expect((await row()).redact_requested_at).toBeNull()
  })
  it('a store that uninstalls and reopens 30 minutes later stays live and linked after the redact at 48h', async () => {
    await recordOpen(SHOP, T(0))
    await local.pg.query('update shopify_installs set client_id = $1', [CLIENT])
    await markUninstalled(SHOP, T(1))
    await recordOpen(SHOP, T(1.5))
    expect(await requestRedact(SHOP, T(49))).toBe(false)
    expect(await row()).toMatchObject({ uninstalled_at: null, redact_requested_at: null, client_id: CLIENT })
    expect(await shopForClient(CLIENT)).toBe(SHOP)
  })
  it('a recorded uninstall is proof: the redact at 48h applies even when the app was open just before it', async () => {
    await recordOpen(SHOP, T(0.9))
    await markUninstalled(SHOP, T(1))
    expect(await requestRedact(SHOP, T(49))).toBe(true)
    expect(await row()).toMatchObject({ uninstalled_at: T(1), redact_requested_at: T(49) })
  })
  it.each([['exactly 49h before', T(49)], ['at the same moment', T(0)]])(
    'with no recorded uninstall, a last open %s the redact protects the store', async (_n, at) => {
      await recordOpen(SHOP, T(0))
      expect(await requestRedact(SHOP, at)).toBe(false)
      expect(await row()).toMatchObject({ uninstalled_at: null, redact_requested_at: null })
      expect(await requestRedact(SHOP, new Date(T(49).getTime() + 1))).toBe(true)
    })
  it('an uninstall at the moment of the last open is ignored, 1 ms later it counts', async () => {
    await recordOpen(SHOP, T(0))
    await markUninstalled(SHOP, T(0))
    expect((await row()).uninstalled_at).toBeNull()
    await markUninstalled(SHOP, new Date(T(0).getTime() + 1))
    expect((await row()).uninstalled_at).toEqual(new Date(T(0).getTime() + 1))
  })
  it.each([['just before', T(0.999)], ['at', T(1)]])('an open issued %s the uninstall but recorded after it does not clear it', async (_n, at) => {
    await recordOpen(SHOP, T(0))
    await markUninstalled(SHOP, T(1))
    await requestRedact(SHOP, T(49))
    await recordOpen(SHOP, at)
    expect(await row()).toMatchObject({ uninstalled_at: T(1), redact_requested_at: T(49), installed_at: T(0), last_opened_at: at })
  })
  it('after a redact with no recorded uninstall, an open issued before the request does not clear it and a later one does', async () => {
    await recordOpen(SHOP, T(0))
    await requestRedact(SHOP, T(50))
    await recordOpen(SHOP, T(49.9))
    expect(await row()).toMatchObject({ uninstalled_at: T(50), redact_requested_at: T(50), installed_at: T(0) })
    await recordOpen(SHOP, T(50.1))
    expect(await row()).toMatchObject({ uninstalled_at: null, redact_requested_at: null, installed_at: T(50.1) })
  })
  it('uninstall, reinstall, second uninstall, then both redacts: deleted on the first request', async () => {
    await recordOpen(SHOP, T(0))
    await markUninstalled(SHOP, T(1))
    await recordOpen(SHOP, T(1.5))
    await markUninstalled(SHOP, T(2))
    expect(await requestRedact(SHOP, T(49))).toBe(true)
    expect(await requestRedact(SHOP, T(50))).toBe(true)
    expect(await row()).toMatchObject({ uninstalled_at: T(2), redact_requested_at: T(49), installed_at: T(1.5) })
  })
  it('reopening after a redact request clears it', async () => {
    await recordOpen(SHOP, T(0))
    await requestRedact(SHOP, T(50))
    await recordOpen(SHOP, T(60))
    const r = await row()
    expect(r.redact_requested_at).toBeNull()
    expect(r.uninstalled_at).toBeNull()
    expect(r.installed_at).toEqual(T(60))
  })
  it('purge removes rows whose request is over 14 days old and no others', async () => {
    const day = 24
    await recordOpen(SHOP, T(0))
    await requestRedact(SHOP, T(50))
    await recordOpen(OTHER, T(0))
    await requestRedact(OTHER, T(50 + 10 * day))
    await recordOpen('third-store.myshopify.com', T(0))
    expect(await purgeRedacted(T(50 + 14 * day))).toBe(0)
    expect(await purgeRedacted(T(50 + 14 * day + 1))).toBe(1)
    expect(await row(SHOP)).toBeUndefined()
    expect(await row(OTHER)).toBeDefined()
    expect(await row('third-store.myshopify.com')).toBeDefined()
  })
  it('queues a deletion for a store uninstalled over 3 days ago whose shop/redact never came', async () => {
    await recordOpen(SHOP, T(0))
    await markUninstalled(SHOP, T(1))
    expect(await queueMissedRedacts(T(73))).toBe(0)
    expect((await row()).redact_requested_at).toBeNull()
    const now = new Date(T(73).getTime() + 1)
    expect(await queueMissedRedacts(now)).toBe(1)
    expect(await row()).toMatchObject({ uninstalled_at: T(1), redact_requested_at: now })
  })
  it('queueing leaves a live store alone and keeps the first time of one already queued', async () => {
    await recordOpen(SHOP, T(0))
    await recordOpen(OTHER, T(0))
    await markUninstalled(OTHER, T(1))
    await requestRedact(OTHER, T(49))
    expect(await queueMissedRedacts(T(1000))).toBe(0)
    expect(await row()).toMatchObject({ uninstalled_at: null, redact_requested_at: null })
    expect((await row(OTHER)).redact_requested_at).toEqual(T(49))
  })
  it('with no shop/redact at all, daily runs delete the row under 30 days after the uninstall', async () => {
    await recordOpen(SHOP, T(0))
    await markUninstalled(SHOP, T(1))
    let day = 0
    // The worst phase: each run lands just as its limit is reached, so it has to wait for the next one.
    for (; day < 40 && (await row()); day++) {
      await queueMissedRedacts(T(1 + day * 24))
      await purgeRedacted(T(1 + day * 24))
    }
    expect(day - 1).toBe(19)
  })
  it('deleting a client keeps the install and unlinks it', async () => {
    await recordOpen(SHOP, T(0))
    await local.pg.query('update shopify_installs set client_id = $1', [CLIENT])
    await local.pg.query('delete from clients where id = $1', [CLIENT])
    expect((await row()).client_id).toBeNull()
  })
  it('a client has one store: linking a second store to it is refused', async () => {
    await recordOpen(SHOP, T(0))
    await recordOpen(OTHER, T(0))
    await local.pg.query('update shopify_installs set client_id = $1 where shop_domain = $2', [CLIENT, SHOP])
    await expect(local.pg.query('update shopify_installs set client_id = $1 where shop_domain = $2', [CLIENT, OTHER])).rejects.toThrow()
  })
  it('shopForClient finds the installed store, and null once uninstalled or when none', async () => {
    expect(await shopForClient(CLIENT)).toBeNull()
    await recordOpen(SHOP, T(0))
    await local.pg.query('update shopify_installs set client_id = $1', [CLIENT])
    expect(await shopForClient(CLIENT)).toBe(SHOP)
    expect(await shopForClient(CLIENT2)).toBeNull()
    await markUninstalled(SHOP, T(1))
    expect(await shopForClient(CLIENT)).toBeNull()
  })
  it('the shop is lowercased, and anything that is not a myshopify.com domain is refused', async () => {
    await recordOpen('Test-Store.MyShopify.com', T(0))
    expect(await row()).toBeDefined()
    for (const bad of ['', 'evil.com', 'a.myshopify.com.evil.com', "x'; drop table t;--.myshopify.com", `${'a'.repeat(300)}.myshopify.com`]) {
      await expect(recordOpen(bad, T(0))).rejects.toThrow()
    }
  })
  it('an invalid date is refused before any write', async () => {
    await expect(recordOpen(SHOP, new Date('nope'))).rejects.toThrow()
    expect(await row()).toBeUndefined()
  })
})
