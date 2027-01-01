// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { job, staff, testQueue } from '@/lib/creative-funnel/refresh-fixtures'

const queue = testQueue()
const { pg, queries, add } = queue
const auth = vi.fn()
vi.mock('@/auth', () => ({ auth }))
vi.mock('@/lib/db/client', () => ({ db: queue.db }))
let get: typeof import('./route').GET

beforeAll(async () => {
  await queue.setup()
  get = (await import('./route')).GET
}, 20_000)
beforeEach(async () => {
  await queue.reset()
  auth.mockResolvedValue(staff)
  vi.stubEnv('CREATIVE_FUNNEL_REFRESH_JOB', job)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})
afterAll(async () => { await pg.close() })

async function read(status = 200, client = 'a') {
  const response = await get(new Request('https://example.com/api/creative-funnel/refreshes?client=' + client))
  expect(response.status).toBe(status)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  const text = await response.text()
  expect(text).not.toMatch(/audits|results|private/i)
  expect(queries.join(' ')).not.toMatch(/audits|results|select \*|update |insert |delete /i)
  if (status === 200) return JSON.parse(text)
  expect(text).toMatch(/^[^.]{1,60}\.$/)
}

test.each([null, { user: { ...staff.user, role: 'CLIENT_VIEWER' } }])('checks staff first, even with the setting off', async (session) => {
  auth.mockResolvedValue(session)
  vi.stubEnv('CREATIVE_FUNNEL_REFRESH_JOB', undefined)
  await read(403)
  expect(queries).toEqual([])
})

test.each([undefined, job + '/no'])('off or invalid configuration reads nothing', async (setting) => {
  vi.stubEnv('CREATIVE_FUNNEL_REFRESH_JOB', setting)
  await read(404)
  expect(auth).toHaveBeenCalledOnce()
  expect(queries).toEqual([])
})

test('distinguishes unknown or missing clients from a known client with no history', async () => {
  await read(404, 'b')
  await read(404, '')
  expect(await read()).toEqual({ row: null })
})

test.each(['waiting', 'running', 'done', 'failed'])('returns only the newest %s state, with times, progress and no private fields', async (status) => {
  await add('failed', '2 hours')
  await add(status, '1 minute', 'schedule', status === 'failed' ? 'access' : null)
  await pg.exec(`update creative_funnel_refreshes set step=4, steps=9, kind='full', audits='["private"]', results='["private"]',
    load_id=(select load_id from creative_funnel_pages), started_at=now(), beat_at=now()`)
  const { row } = await read()
  expect(row).toEqual({
    id: expect.any(String), kind: 'full', status, step: 4, steps: 9, requestedBy: 'schedule',
    beatAt: expect.any(Number), startedAt: expect.any(Number), requestedAt: expect.any(Number),
    finishedAt: ['done', 'failed'].includes(status) ? expect.any(Number) : null,
    error: status === 'failed' ? 'access' : null, loadId: expect.any(String),
    limit: status === 'done' ? { reason: 'pulled', until: row.finishedAt + 3_600_000 } : null,
    readyLoadId: status === 'done' ? row.loadId : null, latestSavedAt: expect.any(Number), behind: false,
  })
})

test.each([['waiting', '4 hours'], ['running', '6 minutes']])('projects dead %s as stopped without writing', async (status, age) => {
  await add(status, age)
  const before = await queue.rows()
  expect(await read()).toMatchObject({ row: { status: 'failed', error: 'stopped', finishedAt: null } })
  expect(await queue.rows()).toEqual(before)
})

test('queue position considers other live work, with start time as the heartbeat fallback', async () => {
  await add('running', '1 hour', 'schedule', null, 'b')
  await add('waiting')
  expect((await read()).row.behind).toBe(false)
  await pg.exec("update creative_funnel_refreshes set started_at = now() where status = 'running'")
  expect((await read()).row.behind).toBe(true)
})

test('includes the latest completed load even after another attempt and masks unknown codes', async () => {
  await add('done', '2 hours')
  await pg.exec("update creative_funnel_refreshes set load_id = (select load_id from creative_funnel_pages)")
  await add('failed', '1 minute', 'schedule', 'private')
  expect(await read()).toMatchObject({ row: { status: 'failed', readyLoadId: expect.any(String), error: 'unknown' } })
})

test('an unreadable table gives a short 503 and logs only the label', async () => {
  await pg.exec('alter table creative_funnel_refreshes rename to offline')
  try {
    await read(503)
    expect(console.error).toHaveBeenCalledExactlyOnceWith('[creative-funnel] refresh read failed reason=42P01')
  } finally {
    await pg.exec('alter table offline rename to creative_funnel_refreshes')
  }
})

test.each([['live', 200], ['paused', 200], ['removed', 404], ['blocked', 404], [null, 404]] as const)('with client setup on, a client that is %s answers %i, like the menu', async (state, status) => {
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', job)
  await add('waiting')
  if (state) await queue.client(state)
  await read(status)
})

test('with client setup off, the clients table is never read', async () => {
  await queue.client('removed')
  queries.length = 0
  await read()
  expect(queries.join()).not.toContain('creative_funnel_clients')
})

test('a client removed between the two reads keeps the first answer', async () => {
  vi.stubEnv('CREATIVE_FUNNEL_SETUP_JOB', job)
  await queue.client('live')
  await add('done', '2 hours')
  await pg.exec("update creative_funnel_refreshes set load_id = '00000000-0000-4000-8000-00000000000f'")
  const { latestReport, readRefresh } = await import('@/lib/creative-funnel/refresh-store')
  const report = await latestReport('a')
  await queue.client('removed')
  expect(await readRefresh('a', report!)).toMatchObject({ status: 'done', readyLoadId: null })
})

test("only the morning refresh's own requests count a client as in the mornings", async () => {
  const { inMornings } = await import('@/lib/creative-funnel/refresh-store')
  await add('failed', '1 day')
  await add('done', '1 day', 'schedule', null, 'b')
  expect(await inMornings('a')).toBe(false)
  await add('done', '40 days', 'schedule')
  expect(await inMornings('a')).toBe(true)
})
