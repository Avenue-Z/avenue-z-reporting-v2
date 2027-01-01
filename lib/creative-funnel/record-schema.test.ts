// @vitest-environment node
import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { entries } from '@/drizzle/meta/_journal.json'

const pg = new PGlite()
const columns = `select table_name, column_name, data_type from information_schema.columns
  where table_schema = 'public' and table_name <> 'creative_funnel_record' order by 1, 2`
let before: unknown[]

beforeAll(async () => {
  const mine = entries.filter(({ tag }) => tag.endsWith('_creative_funnel_record'))
  expect(mine).toHaveLength(1)
  for (const { tag } of entries) {
    const ddl = readFileSync(`drizzle/${tag}.sql`, 'utf8')
    if (tag === mine[0].tag) {
      before = (await pg.query(columns)).rows
      expect(ddl).not.toMatch(/alter|drop|references|update|delete/i)
      expect(ddl.match(/create/gi)).toHaveLength(1)
    }
    await pg.exec(ddl)
    if (tag === mine[0].tag) break
  }
}, 60_000)
afterAll(async () => { await pg.close() })
beforeEach(async () => { await pg.exec('truncate creative_funnel_record') })

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const numbers = '{"ads":[{"id":"1","name":"Café 😀"}]}'
const month = {
  account_id: '1000000000000001', client_slug: 'client-a', kind: 'month', since: '2026-11-01', until: '2026-11-30', route: 'direct',
  pulled_at: '2026-12-08T13:00:00Z', numbers, sha256: sha(numbers), fingerprint: 'b'.repeat(64),
}
const week = { ...month, kind: 'week', since: '2026-11-30', until: '2026-12-06', pulled_at: '2026-12-14T13:00:00Z' }
const add = (row: Record<string, unknown>) => pg.query(
  `insert into creative_funnel_record (${Object.keys(row).join(', ')}) values (${Object.keys(row).map((_, i) => `$${i + 1}`).join(', ')}) returning *`,
  Object.values(row),
)
const refused = (row: Record<string, unknown>) => expect(add(row)).rejects.toMatchObject({ code: '23514' })

test('adds one table and changes no other', async () => {
  expect(before.length).toBeGreaterThan(0)
  expect((await pg.query(columns)).rows).toEqual(before)
})

test('keeps a finished month and week as they were given, not copied yet', async () => {
  for (const row of [month, week]) {
    expect((await add(row)).rows[0]).toMatchObject({ numbers, recorded_at: expect.any(Date), copied_at: null })
  }
  await add({ ...month, since: '2028-02-01', until: '2028-02-29', pulled_at: '2028-03-08T13:00:00Z' })
  // Day 8 has started in an account that's a day ahead of UTC.
  await add({ ...month, since: '2026-12-01', until: '2026-12-31', pulled_at: '2027-01-07T00:00:00Z' })
})

test('one row for each account and period, whatever the route', async () => {
  await add(month)
  await expect(add({ ...month, route: 'glean' })).rejects.toMatchObject({ code: '23505' })
  await add({ ...month, account_id: '1000000000000002', client_slug: 'client-b' })
})

test.each([
  ['a month that is not whole', { ...month, until: '2026-11-29' }],
  ['a month that starts late', { ...month, since: '2026-11-02' }],
  ['two months', { ...month, since: '2026-10-01' }],
  ['a week of eight days', { ...week, until: '2026-12-07' }],
  ['a week of six days', { ...week, until: '2026-12-05' }],
  ['another kind', { ...month, kind: 'day' }],
  ['another route', { ...month, route: 'other' }],
  ['an account that is not a number', { ...month, account_id: 'act_1' }],
  ['a name that is not a short name', { ...month, client_slug: 'Client A' }],
  ['a pull from before it was final', { ...month, pulled_at: '2026-12-06T23:59:59Z' }],
])('refuses %s', async (_, row) => { await refused(row) })

test("the hash has to be the numbers' own, so a figure changed by hand is refused", async () => {
  await refused({ ...month, sha256: sha('{}') })
  await add(month)
  await expect(pg.query("update creative_funnel_record set numbers = replace(numbers, '1', '2')")).rejects.toMatchObject({ code: '23514' })
  await refused({ ...week, fingerprint: 'short' })
  await refused({ ...week, numbers: '', sha256: sha('') })
  const big = 'x'.repeat(8_000_001)
  await refused({ ...week, numbers: big, sha256: sha(big) })
})

test('numbers that were replaced count as not copied until they are copied again', async () => {
  await add(month)
  await pg.query('update creative_funnel_record set copied_at = now()')
  const next = '{"ads":[]}'
  const replace = (more: string) => pg.query(
    `update creative_funnel_record set numbers = $1, sha256 = $2, recorded_at = now() + interval '1 second'${more}`, [next, sha(next)])
  await expect(replace('')).rejects.toMatchObject({ code: '23514' })
  await replace(', copied_at = null')
})
