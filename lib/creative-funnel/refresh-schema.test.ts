// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { entries } from '@/drizzle/meta/_journal.json'

const pg = new PGlite()
const pages = 'select id, load_id, html, saved_at from creative_funnel_pages'
let before: unknown[]

beforeAll(async () => {
  const migrations = entries.filter(({ tag }) => tag.endsWith('_creative_funnel_refreshes'))
  expect(migrations).toHaveLength(1)
  for (const { tag } of entries) {
    const ddl = readFileSync(`drizzle/${tag}.sql`, 'utf8')
    if (tag === migrations[0].tag) {
      await pg.exec(`insert into creative_funnel_pages
        (client_slug, client_name, load_id, position, range_key, label, since, until, pulled_at, html, sha256, saved_by)
        values ('a', 'Client A', gen_random_uuid(), 0, 'week', 'Week', current_date, current_date, now(),
          '<p>Example</p>', repeat('a',64), 'me@example.com')`)
      before = (await pg.query(pages)).rows
      expect(ddl).not.toMatch(/alter|drop|references|update|delete|creative_funnel_pages/i)
      await pg.exec(ddl)
      break
    }
    await pg.exec(ddl)
  }
}, 30_000)
afterAll(async () => { await pg.close() })

test('adds an empty table alongside intact saved pages', async () => {
  expect(before).toHaveLength(1)
  expect((await pg.query(pages)).rows).toEqual(before)
  expect((await pg.query('select id from creative_funnel_refreshes')).rows).toEqual([])
})

const add = (client: string, status: string, kind = 'numbers') => pg.query(
  `insert into creative_funnel_refreshes (client_slug, status, kind, requested_by)
   values ($1, $2, $3, 'me@example.com') returning id, requested_at`, [client, status, kind],
)

test('checks kind and status and supplies an id and request time', async () => {
  await expect(add('a', 'done', 'other')).rejects.toMatchObject({ code: '23514' })
  await expect(add('a', 'other')).rejects.toMatchObject({ code: '23514' })
  expect((await add('a', 'done', 'full')).rows[0]).toEqual({ id: expect.any(String), requested_at: expect.any(Date) })
  await add('a', 'failed')
})

test('allows multiple clients to wait, one open row per client and only one runner in all', async () => {
  await add('a', 'waiting')
  await add('b', 'waiting')
  await expect(add('a', 'waiting')).rejects.toMatchObject({ code: '23505' })
  await expect(add('a', 'running')).rejects.toMatchObject({ code: '23505' })
  await add('c', 'running', 'full')
  await expect(add('c', 'waiting')).rejects.toMatchObject({ code: '23505' })
  await expect(add('d', 'running')).rejects.toMatchObject({ code: '23505' })
  await add('c', 'done')
  await add('a', 'failed')
})
