// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { account, adder, clientLogin, job, owner, testSetup, view, viewer } from '@/lib/creative-funnel/setup-fixtures'

const t = testSetup()
const auth = vi.fn(), refusal = vi.fn()
vi.mock('@/lib/db/client', () => ({ db: t.db }))
vi.mock('@/auth', () => ({ auth }))
vi.mock('@/lib/auth/log-id', () => ({ refusalLine: refusal }))
let setup: typeof import('./route').GET, preview: typeof import('../previews/[id]/route').GET
beforeAll(async () => {
  await t.setup()
  setup = (await import('./route')).GET
  preview = (await import('../previews/[id]/route')).GET
}, 30_000)
beforeEach(async () => {
  await t.reset()
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', job)
  vi.stubEnv('CREATIVE_FUNNEL_OWNERS', 'owner@avenuez.com')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  auth.mockResolvedValue(adder)
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.resetAllMocks() })
afterAll(async () => { await t.pg.close() })

const get = (id: string | null = account) => setup(new Request(`https://example.com/api/creative-funnel/setup${id === null ? '' : `?account=${encodeURIComponent(id)}`}`))
const open = (id: string) => preview(new Request('https://example.com'), { params: Promise.resolve({ id }) })
const match = (goal = 'purchases', ago = 0) => ({ matched: true, goal, at: new Date(Date.now() - ago - 1000).toISOString(), by: 'adder@avenuez.com' })

test('the state is for adders and owners', async () => {
  await t.client('live', { view })
  for (const who of [adder, owner]) { auth.mockResolvedValue(who); expect((await get()).status).toBe(200) }
  for (const who of [null, clientLogin, viewer]) { auth.mockResolvedValue(who); expect((await get()).status).toBe(403) }
  auth.mockResolvedValue(adder)
  for (const id of [null, '', 'x', '1 or 1']) expect((await get(id)).status).toBe(404)
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', '')
  expect((await get()).status).toBe(404)
})
test('answers what the page shows, never cached', async () => {
  await t.client('checking', {})
  await t.request('add', 'done', '9 minutes', { payload: { display_name: 'Client A', confirmed: true }, result: { goal: 'purchases', no_counts: ['checkouts'] } })
  await t.request('view', 'running', '6 minutes', { beat: '6 minutes' })
  const response = await get()
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.json()).toEqual({
    client: { accountId: account, slug: 'a', name: 'Client A', state: 'checking', revision: 1, blockedBy: null, view: null, draft: null, checks: [], compare: null },
    broken: false, preview: null, found: { goal: 'purchases', noCounts: ['checkouts'] }, now: expect.any(Number),
    // It died without closing its row, so it reads as stopped.
    request: { id: expect.any(String), kind: 'view', status: 'failed', code: 'stopped', requestedBy: 'adder@avenuez.com', requestedAt: expect.any(Number), name: null },
  })
  await t.pg.exec(`update creative_funnel_clients set record = 'broken'`)
  expect(await (await get()).json()).toMatchObject({ client: null, broken: true })
})
test('says try again when it can not check', async () => {
  await t.pg.exec(`update creative_funnel_people set adders = '7'`)
  expect((await get()).status).toBe(503)
  expect((await open('00000000-0000-4000-8000-000000000001')).status).toBe(503)
})

test('a preview stays shut until the compare matches', async () => {
  await t.client('ready', { draft_view: view })
  const [id] = await t.pages('creative_funnel_previews')
  const shut = await open(id)
  expect([shut.status, await shut.text()]).toEqual([403, "Type in Ads Manager's numbers first."])
  const DAY = 24 * 60 * 60_000
  for (const [compare, status] of [[match(), 200], [match('leads'), 403], [match('purchases', 7 * DAY), 403], [{ ...match(), matched: false }, 403]] as const) {
    await t.pg.query('update creative_funnel_clients set record = $1', [JSON.stringify({ draft_view: view, compare })])
    expect((await open(id)).status).toBe(status)
  }
})
test('a live client that keeps its goal opens its preview, in the locked frame', async () => {
  await t.client('live', { view, draft_view: { ...view, minimum: 60 } })
  const [id] = await t.pages('creative_funnel_previews')
  const response = await open(id)
  expect([response.status, await response.text()]).toEqual([200, '<p>creative_funnel_previews a last_7</p>'])
  expect(Object.fromEntries(response.headers)).toMatchObject({ 'cache-control': 'no-store', 'content-security-policy': expect.stringContaining('sandbox'), 'x-content-type-options': 'nosniff' })
  await t.pg.query('update creative_funnel_clients set record = $1', [JSON.stringify({ view, draft_view: { ...view, goal: 'leads' } })])
  expect((await open(id)).status).toBe(403)
})
test('no preview for anyone else, or for a setup that has moved on', async () => {
  await t.client('live', { view, draft_view: { ...view, revision: 2 } })
  const [id] = await t.pages('creative_funnel_previews', 'a', 1)
  expect((await open(id)).status).toBe(404)
  await t.pg.query('update creative_funnel_clients set record = $1', [JSON.stringify({ view, draft_view: view })])
  expect((await open(id)).status).toBe(200)
  for (const who of [null, clientLogin, viewer]) { auth.mockResolvedValue(who); expect((await open(id)).status).toBe(403) }
  auth.mockResolvedValue(adder)
  expect((await open('x')).status).toBe(404)
  await t.pg.exec(`update creative_funnel_clients set state = 'removed'`)
  expect((await open(id)).status).toBe(404)
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', '')
  expect((await open(id)).status).toBe(404)
  expect(t.queries.join('\n')).not.toMatch(/signature|totals/i)
})
test('with the setting off, no new table is read', async () => {
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', '')
  t.queries.length = 0
  for (const who of [adder, viewer, null]) {
    auth.mockResolvedValue(who)
    expect((await get()).status).toBe(404)
    expect((await open('00000000-0000-4000-8000-000000000001')).status).toBe(404)
  }
  expect(t.queries).toEqual([])
})
