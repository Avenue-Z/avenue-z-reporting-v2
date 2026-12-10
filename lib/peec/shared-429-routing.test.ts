import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// #722: url-citations, citation-dates and agent-analytics made their own Peec fetches, outside the shared request
// helper in ./client (#718): url-citations retried a 429 once, the other two not at all. On 9 Dec 2026 Content Impact
// and PR Influence failed on exactly these paths during a Peec 429 burst. They now go through the shared helper, so a
// 429 on each is retried like any peecPost/peecGet call.

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
const getClientBySlug = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (slug: string) => getClientBySlug(slug) }))

const ok = (body: unknown = { data: [] }) => Response.json(body)
const tooMany = (headers: Record<string, string> = {}) => new Response('Too Many Requests', { status: 429, headers })

// Fresh modules per test: the shared helper's slot count and agent-analytics' bot catalog live in module state.
beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'token')
  vi.stubEnv('PEEC_AI_PROJECT_ID', 'ENV_PROJECT')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(Math, 'random').mockReturnValue(0)
  getClientBySlug.mockResolvedValue({ slug: 'c', peecCustomerProjectId: 'CLIENT_PROJECT' })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  getClientBySlug.mockReset()
})

describe('url-citations post/get', () => {
  it('post retries more than once on a 429 (it used to give up after one retry)', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(tooMany())
      .mockResolvedValueOnce(tooMany())
      .mockResolvedValueOnce(ok({ data: ['row'] }))
    vi.stubGlobal('fetch', fetchMock)
    const { post } = await import('./url-citations')
    const p = post<{ data: string[] }>('/reports/urls', { limit: 10 }, 'pid')
    await vi.advanceTimersByTimeAsync(1_000 + 2_000)
    await expect(p).resolves.toEqual({ data: ['row'] })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('get waits for X-RateLimit-Reset', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tooMany({ 'x-ratelimit-reset': '3' })).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', fetchMock)
    const { get } = await import('./url-citations')
    const p = get('/tags', { limit: '500' }, 'pid')
    await vi.advanceTimersByTimeAsync(2_999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(p).resolves.toEqual({ data: [] })
  })

  it('keeps its own request shape: no default limit, and no env project when none is given', async () => {
    const fetchMock = vi.fn(async () => ok())
    vi.stubGlobal('fetch', fetchMock)
    const { post, get } = await import('./url-citations')
    await post('/reports/urls', { start_date: '2026-11-01' })
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body))).toEqual({ start_date: '2026-11-01' })
    await get('/tags', {})
    const [url] = fetchMock.mock.calls[1] as unknown as [string]
    expect(new URL(url).searchParams.has('project_id')).toBe(false)
  })

  it('still throws the same error once the retries run out', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => tooMany({ 'retry-after': '1' })))
    const { post } = await import('./url-citations')
    const p = post('/reports/urls', {}, 'pid')
    const settled = expect(p).rejects.toThrow('Peec.AI API error 429: /reports/urls')
    await vi.advanceTimersByTimeAsync(3_000)
    await settled
  })
})

describe('citation-dates', () => {
  it('a 429 on a /reports/domains page is retried, not thrown', async () => {
    let calls = 0
    const fetchMock = vi.fn(async () => (calls++ === 0 ? tooMany() : ok({ data: [] })))
    vi.stubGlobal('fetch', fetchMock)
    const { getPlacementCitationDates } = await import('./citation-dates')
    const p = getPlacementCitationDates('c', { startDate: '2026-11-01', endDate: '2026-11-30', targetHosts: ['a.com'] })
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(p).resolves.toEqual({})
    expect(fetchMock).toHaveBeenCalledTimes(3) // two walks, one page each, plus the retry
  })
})

describe('agent-analytics', () => {
  it('a 429 on /agent-analytics/logs is retried, not thrown', async () => {
    let logCalls = 0
    const fetchMock = vi.fn(async (url: string) => {
      if (new URL(url).pathname.endsWith('/agent-analytics/logs')) {
        return logCalls++ === 0 ? tooMany() : ok({ data: [] })
      }
      return ok({ data: [] })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { getAgentAnalytics } = await import('./agent-analytics')
    const p = getAgentAnalytics('c')
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(p).resolves.toBeTruthy()
    expect(logCalls).toBe(2)
  })
})

describe('agent-analytics bot catalog', () => {
  it('a failed catalog call is kept for 60 s only, then the next load asks again', async () => {
    let botCalls = 0
    const fetchMock = vi.fn(async (url: string) => {
      if (new URL(url).pathname.endsWith('/agent-analytics/bots')) {
        return botCalls++ === 0 ? new Response('down', { status: 500 }) : ok({ data: [] })
      }
      return ok({ data: [] })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { getAgentAnalytics } = await import('./agent-analytics')
    await getAgentAnalytics('c')
    await getAgentAnalytics('c')
    expect(botCalls).toBe(1) // inside the cool-down: no second ask against a failing Peec
    await vi.advanceTimersByTimeAsync(60_000)
    await getAgentAnalytics('c')
    expect(botCalls).toBe(2)
    await getAgentAnalytics('c')
    expect(botCalls).toBe(2) // a good catalog is kept as before
  })
})
