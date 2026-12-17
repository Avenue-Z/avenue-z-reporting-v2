// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const purgeRedacted = vi.hoisted(() => vi.fn())
const queueMissedRedacts = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shopify-app/installs', () => ({ purgeRedacted, queueMissedRedacts }))

import { GET } from './route'

const get = (auth?: string) => new Request('http://localhost/api/shopify-app/purge', { headers: auth ? { authorization: auth } : {} })

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'made-up-cron')
  purgeRedacted.mockReset().mockResolvedValue(3)
  queueMissedRedacts.mockReset().mockResolvedValue(2)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

test.each([[undefined], ['Bearer wrong'], ['made-up-cron']])('no CRON_SECRET bearer (%s): 401, nothing purged', async (h) => {
  expect((await GET(get(h))).status).toBe(401)
  expect(purgeRedacted).not.toHaveBeenCalled()
  expect(queueMissedRedacts).not.toHaveBeenCalled()
})
test('CRON_SECRET not set: 500, nothing purged', async () => {
  vi.stubEnv('CRON_SECRET', '')
  expect((await GET(get('Bearer '))).status).toBe(500)
  expect(purgeRedacted).not.toHaveBeenCalled()
  expect(queueMissedRedacts).not.toHaveBeenCalled()
})
test('queues the missed requests, then purges; returns and logs both counts', async () => {
  const res = await GET(get('Bearer made-up-cron'))
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ queued: 2, purged: 3 })
  expect(queueMissedRedacts).toHaveBeenCalledWith(expect.any(Date))
  expect(purgeRedacted).toHaveBeenCalledWith(queueMissedRedacts.mock.calls[0][0])
  expect(queueMissedRedacts.mock.invocationCallOrder[0]).toBeLessThan(purgeRedacted.mock.invocationCallOrder[0])
  expect(vi.mocked(console.log).mock.calls).toEqual([['[shopify-app] purge: queued 2, purged 3']])
})
test.each([['queueing', queueMissedRedacts], ['purging', purgeRedacted]])('database down while %s: 500 with fixed text', async (_n, fn) => {
  fn.mockRejectedValue(new Error('delete from installs where secret'))
  const res = await GET(get('Bearer made-up-cron'))
  expect(res.status).toBe(500)
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('secret')
})
