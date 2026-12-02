// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/organic-social/paid-sentiment/worker', () => ({ runPass: vi.fn(), passResultFor: vi.fn() }))
vi.mock('@/lib/organic-social/paid-sentiment/store', () => ({ runRow: vi.fn() }))

import { auth } from '@/auth'
import { passResultFor, runPass } from '@/lib/organic-social/paid-sentiment/worker'
import { runRow } from '@/lib/organic-social/paid-sentiment/store'
import { GET, POST } from './route'

const RUN = '7f1c2e3a-1111-4111-8111-111111111111'
const session = (user: unknown) => (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(user ? { user } : null)
const post = (body: unknown) => POST(new Request('https://reports.example.test/api/social-listening/paid/work', { method: 'POST', body: JSON.stringify(body) }))
const RESULT = { runId: RUN, status: 'running', phase: 'label', done: 300, total: 1460, percent: 14, error: null }

beforeEach(() => {
  vi.clearAllMocks()
  session({ role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' })
  vi.mocked(runRow).mockResolvedValue({ id: RUN } as never)
  vi.mocked(runPass).mockResolvedValue(RESULT as never)
  vi.mocked(passResultFor).mockResolvedValue(RESULT as never)
})

const get = (q: string) => GET(new Request(`https://reports.example.test/api/social-listening/paid/work${q}`))

describe('the work route (spec 4)', () => {
  test('runs one pass for the run and answers its progress', async () => {
    const r = await post({ runId: RUN })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual(RESULT)
    expect(vi.mocked(runPass).mock.calls[0][0]).toMatchObject({ runId: RUN })
  })

  test('403 without a staff session; 400 for a bad id; 404 for an unknown run', async () => {
    session({ role: 'CLIENT_VIEWER', email: 'c@client.test', clientSlug: 'a' })
    expect((await post({ runId: RUN })).status).toBe(403)
    session({ role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' })
    expect((await post({ runId: 'x' })).status).toBe(400)
    vi.mocked(runRow).mockResolvedValue(null)
    expect((await post({ runId: RUN })).status).toBe(404)
    expect(runPass).not.toHaveBeenCalled()
  })

  test('GET reads the progress only, doing no work, so the bar can move while a pass runs', async () => {
    const r = await get(`?runId=${RUN}`)
    expect(r.status).toBe(200)
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    expect(await r.json()).toEqual(RESULT)
    expect(passResultFor).toHaveBeenCalledWith(RUN)
    expect(runPass).not.toHaveBeenCalled()
  })

  test('GET: 403 without a staff session; 400 for a bad id; 404 for an unknown run', async () => {
    session({ role: 'CLIENT_VIEWER', email: 'c@client.test', clientSlug: 'a' })
    expect((await get(`?runId=${RUN}`)).status).toBe(403)
    session({ role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' })
    expect((await get('?runId=x')).status).toBe(400)
    expect((await get('')).status).toBe(400)
    vi.mocked(runRow).mockResolvedValue(null)
    expect((await get(`?runId=${RUN}`)).status).toBe(404)
    expect(passResultFor).not.toHaveBeenCalled()
  })
})
