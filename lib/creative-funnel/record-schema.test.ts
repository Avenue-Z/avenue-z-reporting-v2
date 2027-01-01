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
  // Not UTC, so a check that leans on the connection's own time zone shows.
  await pg.exec("set time zone 'America/Los_Angeles'")
}, 60_000)
afterAll(async () => { await pg.close() })
beforeEach(async () => { await pg.exec('truncate creative_funnel_record') })

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const holding = (numbers: string) => ({ numbers, sha256: sha(numbers) })
const numbers = JSON.stringify({ ads: [{ id: '1', name: 'Café "50% off" \\ 😀' }] })
const month = {
  account_id: '1', client_slug: 'client-a', kind: 'month', since: '2026-11-01', until: '2026-11-30', route: 'direct',
  pulled_at: '2026-12-08T13:00:00Z', recorded_at: '2026-12-08T13:05:00Z', ...holding(numbers), fingerprint: 'b'.repeat(64),
}
const week = { ...month, kind: 'week', since: '2026-11-30', until: '2026-12-06', pulled_at: '2026-12-14T13:00:00Z', recorded_at: '2026-12-14T13:05:00Z' }
const add = async (row: Record<string, unknown>) => (await pg.query<Record<string, unknown>>(
  `insert into creative_funnel_record (${Object.keys(row).join(', ')}) values (${Object.keys(row).map((_, i) => `$${i + 1}`).join(', ')}) returning *`,
  Object.values(row),
)).rows[0]
const set = (columns: string, ...values: unknown[]) => pg.query(`update creative_funnel_record set ${columns}`, values)
/** Refused by this check and no other. */
const refusal = (check: string) => ({ code: '23514', constraint: `creative_funnel_record_${check}` })

test('adds one table and changes no other', async () => {
  expect(before.length).toBeGreaterThan(0)
  expect((await pg.query(columns)).rows).toEqual(before)
})

test('keeps a finished month and week as they were given, not copied yet', async () => {
  expect(await add(month)).toMatchObject({ numbers, copied_sha256: null })
  expect(await add(week)).toMatchObject({ numbers, copied_sha256: null })
})

test.each([
  ['a leap February', { since: '2028-02-01', until: '2028-02-29', pulled_at: '2028-03-08T13:00:00Z' }],
  ['a December, on day 8 in an account a day ahead of UTC', { since: '2026-12-01', until: '2026-12-31', pulled_at: '2027-01-07T00:00:00Z' }],
  ['a week across New Year', { kind: 'week', since: '2026-12-28', until: '2027-01-03', pulled_at: '2027-01-11T13:00:00Z' }],
  ['the longest account number and name', { account_id: '9'.repeat(30), client_slug: `a${'-b'.repeat(19)}c` }],
  ['the other route', { route: 'glean' }],
  ['the smallest numbers', holding('{}')],
  ['the largest numbers', holding('x'.repeat(20_000_000))],
  ['a clock that runs a little behind', { recorded_at: '2026-12-08T12:30:00Z' }],
])('takes %s', async (_, more) => {
  const row = { ...month, ...more }
  await add('since' in more ? { ...row, recorded_at: row.pulled_at } : row)
})

test('one row for each account and period, whatever the route', async () => {
  const february = { ...month, since: '2027-02-01', until: '2027-02-28', pulled_at: '2027-03-08T13:00:00Z', recorded_at: '2027-03-08T13:00:00Z' }
  await add(february)
  await expect(add({ ...february, route: 'glean' })).rejects.toMatchObject({ code: '23505' })
  await add({ ...february, account_id: '2', client_slug: 'client-b' })
  // A week can start on the same day as a month.
  await add({ ...february, kind: 'week', until: '2027-02-07' })
})

test.each([
  ['a month that is not whole', 'period', { until: '2026-11-29' }],
  ['a month from the 15th to the 14th', 'period', { since: '2026-10-15', until: '2026-11-14' }],
  ['two months', 'period', { since: '2026-10-01' }],
  ['a week of eight days', 'period', { ...week, until: '2026-12-07' }],
  ['a week of six days', 'period', { ...week, until: '2026-12-05' }],
  ['another kind', 'period', { kind: 'day' }],
  ['a period without a date', 'period', { since: '-infinity', until: '-infinity' }],
  ['another route', 'route', { route: 'other' }],
  ['an account that is not a number', 'account', { account_id: 'act_1' }],
  ['an account number that is too long', 'account', { account_id: '9'.repeat(31) }],
  ['a name that is not a short name', 'slug', { client_slug: 'client-a b' }],
  ['a pull from before it was final', 'final', { pulled_at: '2026-12-06T23:59:59Z' }],
  ['a pull from the future', 'pulled', { pulled_at: '2099-01-01T00:00:00Z' }],
  ['a fingerprint that is not one', 'fingerprint', { fingerprint: 'B'.repeat(64) }],
  ['no numbers', 'size', holding('x')],
  ['numbers that are too large', 'size', holding('x'.repeat(20_000_001))],
  ["another text's hash", 'sha256', { sha256: sha('{}') }],
])('refuses %s', async (_, check, more) => {
  await expect(add({ ...month, ...more })).rejects.toMatchObject(refusal(check))
})

test('a figure changed by hand is refused', async () => {
  await add(month)
  await expect(set("numbers = replace(numbers, '50', '60')")).rejects.toMatchObject(refusal('sha256'))
})

test('only the numbers that were copied count as copied', async () => {
  const next = holding('{"ads":[]}')
  await add({ ...month, copied_sha256: month.sha256 })
  // Replaced while the mark stays.
  await expect(set('numbers = $1, sha256 = $2', next.numbers, next.sha256)).rejects.toMatchObject(refusal('copied'))
  await set('numbers = $1, sha256 = $2, copied_sha256 = null', next.numbers, next.sha256)
  // A copy of the old numbers that finishes late.
  await expect(set('copied_sha256 = $1', month.sha256)).rejects.toMatchObject(refusal('copied'))
  await set('copied_sha256 = $1', next.sha256)
})
