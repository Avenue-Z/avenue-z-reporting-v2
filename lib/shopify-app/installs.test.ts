// @vitest-environment node
import { readdir, readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { markUninstalled, purgeRedacted, recordOpen, requestRedact, shopForClient } from './installs'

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
    await requestRedact(OTHER, T(60))
    expect(await row(OTHER)).toBeUndefined()
  })
  it('redact 48h after an uninstall is recorded, even if the uninstall webhook never came', async () => {
    await recordOpen(SHOP, T(0))
    await requestRedact(SHOP, T(49))
    const r = await row()
    expect(r.redact_requested_at).toEqual(T(49))
    expect(r.uninstalled_at).toEqual(T(49))
  })
  it('redact keeps an uninstall time already recorded and the first redact time', async () => {
    await recordOpen(SHOP, T(0))
    await markUninstalled(SHOP, T(1))
    await requestRedact(SHOP, T(49))
    await requestRedact(SHOP, T(50))
    const r = await row()
    expect(r.uninstalled_at).toEqual(T(1))
    expect(r.redact_requested_at).toEqual(T(49))
  })
  it('redact is ignored when the store reopened after uninstalling', async () => {
    await recordOpen(SHOP, T(0))
    await markUninstalled(SHOP, T(1))
    await recordOpen(SHOP, T(10))
    await requestRedact(SHOP, T(49))
    expect((await row()).redact_requested_at).toBeNull()
  })
  it('reopening after a redact request clears it', async () => {
    await recordOpen(SHOP, T(0))
    await requestRedact(SHOP, T(49))
    await recordOpen(SHOP, T(60))
    const r = await row()
    expect(r.redact_requested_at).toBeNull()
    expect(r.uninstalled_at).toBeNull()
    expect(r.installed_at).toEqual(T(60))
  })
  it('purge removes rows whose request is over 14 days old and no others', async () => {
    const day = 24
    await recordOpen(SHOP, T(0))
    await requestRedact(SHOP, T(49))
    await recordOpen(OTHER, T(0))
    await requestRedact(OTHER, T(49 + 10 * day))
    await recordOpen('third-store.myshopify.com', T(0))
    expect(await purgeRedacted(T(49 + 14 * day))).toBe(0)
    expect(await purgeRedacted(T(49 + 14 * day + 1))).toBe(1)
    expect(await row(SHOP)).toBeUndefined()
    expect(await row(OTHER)).toBeDefined()
    expect(await row('third-store.myshopify.com')).toBeDefined()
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
