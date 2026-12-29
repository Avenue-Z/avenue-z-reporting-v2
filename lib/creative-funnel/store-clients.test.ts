// @vitest-environment node
// The menu and the by-id read once client setup is on. store.test.ts covers them with it off.
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { job, testSetup } from './setup-fixtures'

const t = testSetup()
vi.mock('@/lib/db/client', () => ({ db: t.db }))
let store: typeof import('./store'), setup: typeof import('./setup-store')
beforeAll(async () => { await t.setup(); store = await import('./store'); setup = await import('./setup-store') }, 30_000)
beforeEach(async () => { await t.reset(); vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', job) })
afterEach(() => { vi.unstubAllEnvs() })
afterAll(async () => { await t.pg.close() })

test('shows live and paused clients by their current name, and nobody else', async () => {
  const ids: Record<string, string> = {}
  for (const [i, state] of (['live', 'paused', 'removed', 'checking', 'blocked', 'ready'] as const).entries()) {
    await t.client(state, {}, { account: String(i + 1), slug: state, name: `Client ${9 - i}` })
    ids[state] = (await t.pages('creative_funnel_pages', state, 1, `00000000-0000-4000-8000-00000000000${i}`))[0]
  }
  ids.none = (await t.pages('creative_funnel_pages', 'none', 1, '00000000-0000-4000-8000-000000000009'))[0]
  expect((await store.listReports()).map((r) => [r.clientSlug, r.clientName, r.rangeKey, r.paused])).toEqual([
    ['paused', 'Client 8', 'last_7', true], ['paused', 'Client 8', 'last_week', true], ['live', 'Client 9', 'last_7', false], ['live', 'Client 9', 'last_week', false],
  ])
  for (const [state, id] of Object.entries(ids)) expect(!!await store.getPage(id), state).toBe(['live', 'paused'].includes(state))

  // With the setting off, both work as they do today and the clients table isn't read.
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', '')
  t.queries.length = 0
  expect(new Set((await store.listReports()).map((r) => r.clientSlug)).size).toBe(7)
  expect(await store.getPage(ids.removed)).toContain('removed')
  expect(t.queries.join()).not.toContain('creative_funnel_clients')
})
test('an unreadable clients table is an error, never the full menu', async () => {
  await t.pages('creative_funnel_pages')
  await t.pg.exec('alter table creative_funnel_clients rename to gone')
  try {
    await expect(store.listReports()).rejects.toThrow()
    await expect(store.getPage('00000000-0000-4000-8000-000000000001')).rejects.toThrow()
  } finally { await t.pg.exec('alter table gone rename to creative_funnel_clients') }
})
test('the clients page also lists accounts whose first check made no client', async () => {
  await t.client('live')
  await t.request('name', 'done', '2 hours')
  await t.request('pause', 'failed', '1 hour', { code: 'full' })
  await t.request('add', 'failed', '1 minute', { account: '2', code: 'access', payload: { display_name: 'Client B', confirmed: true } })
  const list = await setup.listClients()
  expect(list.clients).toMatchObject([{ name: 'Client A', client: { state: 'live' }, request: { kind: 'pause', code: 'full' } }])
  expect(list.starting).toMatchObject([{ accountId: '2', name: 'Client B', code: 'access' }])
  expect((await setup.history('1000000000000001')).map((r) => r.kind)).toEqual(['pause', 'name'])
})
