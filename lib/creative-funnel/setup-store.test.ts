// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { account, loadId, testSetup, view } from './setup-fixtures'

const t = testSetup()
vi.mock('@/lib/db/client', () => ({ db: t.db }))
let store: typeof import('./setup-store')
beforeAll(async () => { await t.setup(); store = await import('./setup-store') }, 30_000)
beforeEach(() => t.reset())
afterAll(async () => { await t.pg.close() })

const B = '1000000000000002'
const other = '00000000-0000-4000-8000-000000000002'

test("one client's page never holds anything of another's", async () => {
  await t.client('ready', { draft_view: view })
  await t.client('ready', { draft_view: view }, { account: B, slug: 'b', name: 'Client B' })
  await t.request('add', 'done', '9 minutes', { result: { goal: 'purchases', no_counts: ['checkouts'] } })
  await t.request('check', 'failed', '8 minutes', { code: 'access' })
  // Client B's are all newer.
  await t.request('add', 'done', '3 minutes', { account: B, result: { goal: null, no_counts: ['adds_to_cart'] } })
  await t.request('view', 'waiting', '2 minutes', { account: B })
  const mine = await t.pages('creative_funnel_previews', 'a')
  const theirs = await t.pages('creative_funnel_previews', 'b', 1, other)
  const a = await store.readSetup(account), b = await store.readSetup(B)
  expect(a).toMatchObject({ client: { name: 'Client A' }, request: { kind: 'check', code: 'access' }, found: { goal: 'purchases', noCounts: ['checkouts'] }, preview: { loadId } })
  expect(a.preview!.ranges.map((r) => r.id)).toEqual(mine)
  expect(b).toMatchObject({ client: { name: 'Client B' }, request: { kind: 'view' }, found: { goal: null, noCounts: ['adds_to_cart'] }, preview: { loadId: other } })
  expect(b.preview!.ranges.map((r) => r.id)).toEqual(theirs)
  expect((await store.getPreviewPage(theirs[0]))!.client.accountId).toBe(B)
})
test('only an add or a check says what was found', async () => {
  await t.client('checking', {})
  await t.request('add', 'done', '9 minutes', { result: { goal: 'purchases', no_counts: ['checkouts'] } })
  await t.request('compare', 'done', '1 minute', { result: { matched: true } })
  expect((await store.readSetup(account)).found).toEqual({ goal: 'purchases', noCounts: ['checkouts'] })
})
test('a preview of an older setup is not there', async () => {
  await t.client('ready', { draft_view: { ...view, revision: 2 } }, { revision: 2 })
  const [old] = await t.pages('creative_funnel_previews', 'a', 1)
  expect((await store.readSetup(account)).preview).toBeNull()
  expect(await store.getPreviewPage(old)).toBeNull()
})
test('two loads of one setup never mix', async () => {
  await t.client('ready', { draft_view: view })
  await t.pages('creative_funnel_previews', 'a', 1, other)
  await t.pg.exec(`update creative_funnel_previews set saved_at = now() - interval '1 hour'`)
  const newer = await t.pages('creative_funnel_previews', 'a', 1, loadId)
  const { preview } = await store.readSetup(account)
  expect(preview!.loadId).toBe(loadId)
  expect(preview!.ranges.map((r) => r.id)).toEqual(newer)
})
test('a row is dead after 3 hours waiting, or 5 minutes with no sign of life', async () => {
  const cases = [['waiting', '179 minutes', null, 'waiting'], ['waiting', '181 minutes', null, 'failed'], ['running', '4 minutes', null, 'running'],
    ['running', '6 minutes', null, 'failed'], ['running', '6 minutes', '1 minute', 'running'], ['running', '9 minutes', '6 minutes', 'failed']] as const
  for (const [status, age, beat, after] of cases) {
    await t.reset()
    await t.request('check', status, age, beat ? { beat } : {})
    await store.closeDead(B)  // another account's
    expect((await t.rows())[0].status).toBe(status)
    await store.closeDead(account)
    expect((await t.rows())[0].status, `${status} ${age} ${beat}`).toBe(after)
  }
})
test("a match counts by the database's clock, with a little room for the job's", async () => {
  // This database runs in the same process, so its clock can't be moved apart from ours. What each statement asks for can be checked.
  await t.client('ready', { draft_view: view, compare: { matched: true, goal: 'purchases', at: new Date(Date.now() + 60_000).toISOString(), by: 'x@avenuez.com' } })
  const [id] = await t.pages('creative_funnel_previews')
  expect((await store.readSetup(account)).preview!.opens).toBe(true)
  t.queries.length = 0
  expect((await store.getPreviewPage(id))!.opens).toBe(true)
  expect(t.queries).toHaveLength(1)
  expect(t.queries[0]).toContain('now()')
})
test('no statement names what the dashboard must never read', async () => {
  await t.client('ready', { draft_view: view })
  const [id] = await t.pages('creative_funnel_previews')
  t.queries.length = 0
  await Promise.all([store.readSetup(account), store.getPreviewPage(id), store.listClients(), store.history(account), store.openRequest(account)])
  expect(t.queries.length).toBeGreaterThan(5)
  expect(t.queries.join('\n')).not.toMatch(/signature|totals|\*(?! interval)(?! 1000)/)
})
