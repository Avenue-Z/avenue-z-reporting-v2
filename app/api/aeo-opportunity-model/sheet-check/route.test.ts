// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ check: vi.fn() }))
vi.mock('@/lib/aeo-opportunity-model/sheet/run', () => ({ checkModelSheet: m.check }))
import { GET, dynamic, maxDuration } from './route'

const call = (auth?: string) => GET(new Request('https://x.test/api/aeo-opportunity-model/sheet-check', { headers: auth ? { authorization: auth } : {} }))

beforeEach(() => vi.stubEnv('CRON_SECRET', 's3cret'))
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks() })

it('is dynamic with a 120 second limit', () => {
  expect(dynamic).toBe('force-dynamic')
  expect(maxDuration).toBe(120)
})

it('answers 500 when CRON_SECRET is unset, without checking', async () => {
  vi.stubEnv('CRON_SECRET', '')
  expect((await call('Bearer ')).status).toBe(500)
  expect(m.check).not.toHaveBeenCalled()
})

it('answers 401 for a missing or wrong secret, without checking', async () => {
  expect((await call()).status).toBe(401)
  expect((await call('Bearer nope')).status).toBe(401)
  expect(m.check).not.toHaveBeenCalled()
})

it('returns the report', async () => {
  const report = { outcome: 'accepted', problems: 0, posted: 'ok' }
  m.check.mockResolvedValue(report)
  const res = await call('Bearer s3cret')
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual(report)
})

it('returns fixed text on a throw and logs no error object', async () => {
  m.check.mockRejectedValue(new Error('postgres://user:pw@host leaked'))
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const res = await call('Bearer s3cret')
  expect(res.status).toBe(500)
  expect(await res.json()).toEqual({ error: 'check failed' })
  expect(spy).toHaveBeenCalledWith('[aeo-model-sheet] check failed')
  spy.mockRestore()
})
