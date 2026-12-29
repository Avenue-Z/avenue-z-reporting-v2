// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { entries } from '@/drizzle/meta/_journal.json'

const pg = new PGlite()
let before: unknown[]
const pages = 'select id, load_id, html, saved_at from creative_funnel_pages'

beforeAll(async () => {
  const mine = entries.filter(({ tag }) => tag.endsWith('_creative_funnel_setup'))
  expect(mine).toHaveLength(1)
  for (const { tag } of entries) {
    const ddl = readFileSync(`drizzle/${tag}.sql`, 'utf8')
    if (tag === mine[0].tag) {
      await pg.exec(`insert into creative_funnel_pages
        (client_slug, client_name, load_id, position, range_key, label, since, until, pulled_at, html, sha256, saved_by)
        values ('a', 'Client A', gen_random_uuid(), 0, 'week', 'Week', current_date, current_date, now(), '<p>x</p>', repeat('a', 64), 'me@example.com')`)
      before = (await pg.query(pages)).rows
      // Five new tables and their indexes, nothing else.
      expect(ddl).not.toMatch(/alter|drop|references|update |delete|"creative_funnel_pages"/i)
      expect(ddl.match(/CREATE TABLE/g)).toHaveLength(5)
      await pg.exec(ddl)
      break
    }
    await pg.exec(ddl)
  }
}, 30_000)
afterAll(async () => { await pg.close() })

const bad = (sql: string, code = '23514') => expect(pg.query(sql), sql).rejects.toMatchObject({ code })
const client = (account: string, slug: string, name: string, state = 'live') => `insert into creative_funnel_clients
  (account_id, client_slug, display_name, state, revision, record, signature) values ('${account}', '${slug}', '${name}', '${state}', 1, '{}', 'x')`
const request = (account: string, status: string, kind = 'check', revision: string = '1') => `insert into creative_funnel_setup
  (account_id, kind, status, revision, payload, requested_by) values ('${account}', '${kind}', '${status}', ${revision}, '{}', 'me@example.com')`

test('leaves the saved pages as they were', async () => {
  expect(before).toHaveLength(1)
  expect((await pg.query(pages)).rows).toEqual(before)
})

test('a client needs a digits only account, a short name of its own and a real state', async () => {
  await pg.query(client('1', 'a', 'Client A'))
  await bad(client('act_2', 'b', 'Client B'))
  await bad(client('2', 'B b', 'Client B'))
  await bad(client('2', 'b'.repeat(41), 'Client B'))
  await bad(client('2', 'b', ''))
  await bad(client('2', 'b', 'x'.repeat(61)))
  await bad(client('2', 'b', 'Client B', 'other'))
  await bad(client('1', 'b', 'Client B'), '23505')
  await bad(client('2', 'a', 'Client B'), '23505')
  await bad(client('2', 'b', 'Client A'), '23505')
})

test('one open request per account, any number of finished ones', async () => {
  await pg.query(request('1', 'waiting'))
  await bad(request('1', 'waiting'), '23505')
  await bad(request('1', 'running'), '23505')
  await pg.query(request('1', 'done'))
  await pg.query(request('1', 'failed'))
  await pg.query(request('2', 'running'))
  await bad(request('3', 'other'))
  await bad(request('3', 'done', 'other'))
  await bad(request('x', 'done'))
})

test('only an add comes without a revision', async () => {
  await pg.query(request('3', 'done', 'add', 'null'))
  await bad(request('3', 'done', 'add', '1'))
  await bad(request('3', 'done', 'check', 'null'))
})

test('previews keep the same checks as pages', async () => {
  const preview = (html: string, since = 'current_date', key = 'week') => `insert into creative_funnel_previews
    (client_slug, client_name, load_id, position, range_key, label, since, until, pulled_at, html, sha256, saved_by, view_revision)
    values ('a', 'Client A', '00000000-0000-4000-8000-000000000001', 0, '${key}', 'Week', ${since}, current_date, now(), ${html}, repeat('a', 64), 'refresh', 1)`
  await pg.query(preview(`'x'`))
  await bad(preview(`'x'`), '23505')
  await bad(preview(`''`, 'current_date', 'b'))
  await bad(preview(`repeat('x', 4000001)`, 'current_date', 'c'))
  await bad(preview(`'x'`, 'current_date + 1', 'd'))
})

test('the people list is one row', async () => {
  const row = (id: boolean) => `insert into creative_funnel_people values (${id}, '[]', now(), 'me@example.com')`
  await pg.query(row(true))
  await bad(row(true), '23505')
  await bad(row(false))
})
