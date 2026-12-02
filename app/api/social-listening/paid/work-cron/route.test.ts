// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/organic-social/paid-sentiment/worker', () => ({ runPass: vi.fn() }))
vi.mock('@/lib/organic-social/paid-sentiment/store', () => ({ paidClientExists: vi.fn() }))

import { runPass } from '@/lib/organic-social/paid-sentiment/worker'
import { paidClientExists } from '@/lib/organic-social/paid-sentiment/store'
import { GET } from './route'

const get = (auth?: string) => GET(new Request('https://reports.example.test/api/social-listening/paid/work-cron', { headers: auth ? { authorization: auth } : {} }))

beforeEach(() => {
  vi.clearAllMocks()
  process.env.CRON_SECRET = 'made-up-cron-secret'
  process.env.AUTH_SECRET = 'made-up-auth-secret'
  vi.mocked(runPass).mockResolvedValue({ runId: null, status: 'running', phase: 'read', done: 0, total: 0, percent: 0, error: null, waitingSeconds: null, lastUpdateSeconds: null })
  vi.mocked(paidClientExists).mockResolvedValue(true)
})

describe('the cron fallback', () => {
  test('refuses without the secret', async () => {
    expect((await get()).status).toBe(401)
    expect((await get('Bearer wrong')).status).toBe(401)
    expect(runPass).not.toHaveBeenCalled()
    expect(paidClientExists).not.toHaveBeenCalled()
  })

  test('with no client on Paid Ads Sentiment it stops before the job tables: one clients query, no pass (Paul, #575)', async () => {
    vi.mocked(paidClientExists).mockResolvedValue(false)
    const r = await get('Bearer made-up-cron-secret')
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ skipped: 'no-paid-client' })
    expect(runPass).not.toHaveBeenCalled()
  })

  test('runs one pass over every running run with the secret', async () => {
    const r = await get('Bearer made-up-cron-secret')
    expect(r.status).toBe(200)
    expect(vi.mocked(runPass).mock.calls[0][0]).toMatchObject({ runId: null })
  })
})
