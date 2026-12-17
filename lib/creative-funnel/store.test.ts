// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { NewPage } from './store'

let pg: PGlite
let store: typeof import('./store')
vi.mock('@/lib/db/client', () => ({ db: drizzle(pg) }))

beforeAll(async () => {
  const files = readdirSync('drizzle').filter((name) => name.endsWith('_creative_funnel_pages.sql'))
  expect(files).toHaveLength(1)
  pg = new PGlite()
  await pg.exec(readFileSync(join('drizzle', files[0]), 'utf8'))
  store = await import('./store')
})

beforeEach(async () => { await pg.exec('TRUNCATE creative_funnel_pages') })
afterAll(async () => { await pg.close() })

// Several PGlite statements can share a clock tick. Only the tie test should depend on load id.
async function nextTick() {
  await vi.waitFor(async () => {
    const result = await pg.query('SELECT now() > max(saved_at) AS later FROM creative_funnel_pages')
    expect(result.rows[0]).toEqual({ later: true })
  }, { interval: 2 })
}

const pulledAt = new Date('2026-12-15T14:00:00Z')
function load(slug: string, ...keys: string[]): NewPage[] {
  const loadId = randomUUID()
  return keys.map((rangeKey, position) => ({
    loadId, position, clientSlug: slug, clientName: `Client ${slug.toUpperCase()}`,
    rangeKey, label: `Range ${rangeKey}`, since: '2026-12-08', until: '2026-12-14', pulledAt,
    html: `<p>${rangeKey}</p>`, sha256: String(position).repeat(64), savedBy: 'me@example.com',
  }))
}

test('lists nothing from an empty table', async () => {
  expect(await store.listReports()).toEqual([])
})

test('lists both clients in order by name, then slug, then position', async () => {
  const first = load('z', 'week', 'month').map((p) => ({ ...p, clientName: 'Client A' }))
  const second = load('a', 'month').map((p) => ({ ...p, clientName: 'Client B' }))
  await store.saveLoad(second)
  await store.saveLoad([...first].reverse())
  const reports = await store.listReports()
  expect(reports.map((r) => [r.clientSlug, r.rangeKey])).toEqual([['z', 'week'], ['z', 'month'], ['a', 'month']])
  expect(reports[0]).toEqual({
    id: expect.any(String), clientSlug: 'z', clientName: 'Client A', rangeKey: 'week', label: 'Range week',
    since: '2026-12-08', until: '2026-12-14', pulledAt,
  })
  expect(reports[0].pulledAt).toBeInstanceOf(Date)
  await nextTick()
  await store.saveLoad(load('a', 'week'))
  expect((await store.listReports()).map((r) => r.clientSlug)).toEqual(['a', 'z', 'z'])
})

test('the list never reads a page', () => {
  expect(store.listQuery().toSQL().sql).not.toMatch(/html|sha256/i)
})

test('gives a page back exactly and returns null for an unknown id', async () => {
  const html = '<p>Café 🌿</p><script></script>\n'
  await store.saveLoad([{ ...load('a', 'week')[0], html }])
  const [report] = await store.listReports()
  expect(await store.getPage(report.id)).toBe(html)
  expect(await store.getPage(randomUUID())).toBeNull()
})

test('the newest load wins and ranges never mix, but old ids still work', async () => {
  await store.saveLoad(load('a', 'old', 'month', 'week'))
  const [old] = await store.listReports()
  await nextTick()
  await store.saveLoad(load('a', 'week', 'month'))
  expect((await store.listReports()).map((r) => r.rangeKey)).toEqual(['week', 'month'])
  expect(await store.getPage(old.id)).toBe('<p>old</p>')
})

test('highest load id wins if the database clock gives both loads the same time', async () => {
  // now() is fixed for a transaction. Keep savedAt under database control.
  await pg.exec('BEGIN')
  try {
    const [low, high] = [randomUUID(), randomUUID()].sort()
    await store.saveLoad([{ ...load('a', 'week')[0], loadId: high }])
    await store.saveLoad([{ ...load('a', 'month')[0], loadId: low }])
    expect((await store.listReports()).map((r) => r.rangeKey)).toEqual(['week'])
    expect((await store.currentLoad('a')).map((r) => r.rangeKey)).toEqual(['week'])
  } finally {
    await pg.exec('ROLLBACK')
  }
})

test('currentLoad gives the newest load only, in order, for the requested client', async () => {
  await store.saveLoad(load('a', 'old'))
  await store.saveLoad(load('b', 'other'))
  const pages = load('a', 'week', 'month')
  await nextTick()
  await store.saveLoad([...pages].reverse())
  expect(await store.currentLoad('a')).toEqual(pages.map(({ rangeKey, sha256, pulledAt }) => ({ rangeKey, sha256, pulledAt })))
  expect(await store.currentLoad('missing')).toEqual([])
})

test('a bad page saves nothing', async () => {
  await store.saveLoad(load('a', 'old'))
  const before = await store.listReports()
  const pages = load('a', 'week', 'month', 'year')
  pages[2].html = ''
  await expect(store.saveLoad(pages)).rejects.toThrow()
  expect(await store.listReports()).toEqual(before)
  expect((await pg.query('SELECT id FROM creative_funnel_pages')).rows).toHaveLength(1)
})

test('the database refuses oversized pages, repeated ranges and reversed dates', async () => {
  const [page] = load('a', 'week')
  await expect(store.saveLoad([{ ...page, html: 'é'.repeat(2_000_000) + 'a' }])).rejects.toThrow()
  await expect(store.saveLoad([page, page])).rejects.toThrow()
  await expect(store.saveLoad([{ ...page, until: '2026-12-07' }])).rejects.toThrow()
  expect(await store.listReports()).toEqual([])
})
