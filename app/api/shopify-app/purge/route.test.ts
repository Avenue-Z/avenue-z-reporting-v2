// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const purgeRedacted = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shopify-app/installs', () => ({ purgeRedacted }))

import { GET } from './route'

const get = (auth?: string) => new Request('http://localhost/api/shopify-app/purge', { headers: auth ? { authorization: auth } : {} })

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'made-up-cron')
  purgeRedacted.mockReset().mockResolvedValue(3)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

test.each([[undefined], ['Bearer wrong'], ['made-up-cron']])('no CRON_SECRET bearer (%s): 401, nothing purged', async (h) => {
  expect((await GET(get(h))).status).toBe(401)
  expect(purgeRedacted).not.toHaveBeenCalled()
})
test('CRON_SECRET not set: 500, nothing purged', async () => {
  vi.stubEnv('CRON_SECRET', '')
  expect((await GET(get('Bearer '))).status).toBe(500)
  expect(purgeRedacted).not.toHaveBeenCalled()
})
test('returns the number of rows purged', async () => {
  const res = await GET(get('Bearer made-up-cron'))
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ purged: 3 })
  expect(purgeRedacted).toHaveBeenCalledWith(expect.any(Date))
})
test('database down: 500 with fixed text', async () => {
  purgeRedacted.mockRejectedValue(new Error('delete from installs where secret'))
  const res = await GET(get('Bearer made-up-cron'))
  expect(res.status).toBe(500)
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('secret')
})
