import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({ peecCustomerProjectId: 'or_test', peecYourBrand: 'Renaissance' })),
}))
vi.mock('./roster', () => ({ getPeecRoster: vi.fn() }))
vi.mock('./client', async (orig) => ({
  ...(await orig<typeof import('./client')>()),
  peecPost: vi.fn(),
  peecGet: vi.fn(),
  fetchAllRows: vi.fn(),
}))

import { buildPeecBrandRows, buildPeecPriorOnly, getPeecVisibilityV2, PeecDeadlineError, PEEC_V2_DEADLINE_MS } from './visibility-v2'
import { peecPost, peecGet, fetchAllRows, type ApiBrandRow } from './client'
import { getPeecRoster } from './roster'
import { parseDateRange } from '@/lib/ga4/client'

function row(id: string, name: string, count: number, total: number, sov = 0, date?: string): ApiBrandRow {
  return {
    brand: { id, name }, date, visibility: total ? count / total : 0, visibility_count: count, visibility_total: total,
    share_of_voice: sov, sentiment: 0, sentiment_sum: 0, sentiment_count: 0, position: 0, position_sum: 0, position_count: 0,
  } as ApiBrandRow
}

const current = [row('g', 'Guardian', 300, 1000, 0.2), row('r', 'Renaissance', 200, 1000, 0.1), row('n', 'NewCo', 50, 1000, 0.05)]
const prior = [row('g', 'Guardian', 250, 1000, 0.15), row('r', 'Renaissance', 220, 1000, 0.12)]

describe('buildPeecBrandRows', () => {
  it('orders, ranks and flags only the own brand', () => {
    const rows = buildPeecBrandRows(current, prior, new Map(), new Map(), 'Renaissance')
    expect(rows.map((r) => [r.name, r.rank, r.isYou])).toEqual([
      ['Guardian', 1, false], ['Renaissance', 2, true], ['NewCo', 3, false],
    ])
  })
  it('carries priors and nulls a brand absent from the prior window', () => {
    const rows = buildPeecBrandRows(current, prior, new Map(), new Map(), 'Renaissance')
    const by = Object.fromEntries(rows.map((r) => [r.name, r]))
    expect(by.Guardian.visibilityPrior).toBeCloseTo(25)
    expect(by.Renaissance.visibilityPrior).toBeCloseTo(22)
    expect(by.Renaissance.sovPrior).toBeCloseTo(12)
    expect(by.NewCo.visibilityPrior).toBeNull()
    expect(by.NewCo.sovPrior).toBeNull()
  })
  it('takes Used as a source from the maps, null when missing', () => {
    const rows = buildPeecBrandRows(current, prior, new Map([['Guardian', 40]]), new Map([['Guardian', 30]]), 'Renaissance')
    const by = Object.fromEntries(rows.map((r) => [r.name, r]))
    expect(by.Guardian.usedAsSource).toBe(40)
    expect(by.Guardian.usedAsSourcePrior).toBe(30)
    expect(by.Renaissance.usedAsSource).toBeNull()
    expect(by.Renaissance.usedAsSourcePrior).toBeNull()
  })
  // Final review I2: a brand new this period has no prior in any column, even when the prior window's domains report counted it.
  it('has a null Used as a source prior for a brand with no prior row', () => {
    const rows = buildPeecBrandRows(current, prior, new Map([['NewCo', 5]]), new Map([['NewCo', 4]]), 'Renaissance')
    const newCo = rows.find((r) => r.name === 'NewCo')!
    expect(newCo.usedAsSource).toBe(5)
    expect(newCo.usedAsSourcePrior).toBeNull()
  })
  it('flags nobody when you is null', () => {
    expect(buildPeecBrandRows(current, prior, new Map(), new Map(), null).some((r) => r.isYou)).toBe(false)
  })
})

// PR #642 review, round 5: a tracked brand with a prior row and none this window is not in the table, but the rank KPI
// counts it in the client's prior rank.
describe('buildPeecPriorOnly', () => {
  it('lists the brands with a prior row and no current row, with their prior visibility', () => {
    const gone = [...prior, row('x', 'Gone', 400, 1000, 0.3)]
    expect(buildPeecPriorOnly(current, gone)).toEqual([{ name: 'Gone', visibilityPrior: 40 }])
  })
  it('is empty when every prior brand has a current row', () => {
    expect(buildPeecPriorOnly(current, prior)).toEqual([])
  })
})

describe('getPeecVisibilityV2', () => {
  const peecGetMock = vi.mocked(peecGet)
  const post = vi.mocked(peecPost)
  const fetchAll = vi.mocked(fetchAllRows)
  const domain = (d: string) => ({ domain: d, retrieved_chat_count: 10, total_chat_count: 100 })

  afterEach(() => vi.unstubAllEnvs())

  beforeEach(() => {
    post.mockReset(); fetchAll.mockReset()
    fetchAll.mockResolvedValue([row('r', 'Renaissance', 1, 4, 0, '2026-01-01'), row('g', 'Guardian', 2, 4, 0, '2026-01-01')])
  })

  function setup(rosterDomains: string[]) {
    vi.mocked(getPeecRoster).mockResolvedValue([
      { id: 'r', name: 'Renaissance', isOwn: true, domains: rosterDomains },
      { id: 'g', name: 'Guardian', isOwn: false, domains: ['guardian.com'] },
    ])
  }
  const chatCalls = () => post.mock.calls.filter(([, b]) => (b as { dimensions?: string[] }).dimensions?.[0] === 'chat_id')

  it('makes no chat_id call when every brand has at most one domain row', async () => {
    setup(['renaissance.com'])
    post.mockImplementation(async (path) => (path === '/reports/domains'
      ? { data: [domain('renaissance.com'), domain('guardian.com')] } : { data: current }) as never)
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    expect(chatCalls()).toHaveLength(0)
    expect(fetchAll).toHaveBeenCalledWith(expect.objectContaining({ dimensions: ['date'] }), 'or_test', 50_000, undefined, expect.any(AbortSignal))
    expect(res.usedAsSourceBasis).toBe('answers')
    expect(res.roster).toEqual(['Renaissance', 'Guardian'])
    expect(res.brands.find((b) => b.name === 'Renaissance')?.usedAsSource).toBeCloseTo(10)
    expect(res.trend.find((t) => t.name === 'Renaissance')?.points).toEqual([{ date: '2026-01-01', visibility: 25 }])
    expect(res.priorOnly).toEqual([])
  })

  it('carries a brand with a prior row and none this window in priorOnly, not in brands', async () => {
    setup(['renaissance.com'])
    post.mockImplementation(async (path, body) => {
      if (path === '/reports/domains') return { data: [] } as never
      const isPrior = (body as { start_date: string }).start_date !== parseDateRange('last_30_days').startDate
      return { data: isPrior ? [...prior, row('x', 'Gone', 400, 1000, 0.3)] : current } as never
    })
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    expect(res.brands.map((b) => b.name)).not.toContain('Gone')
    expect(res.priorOnly).toEqual([{ name: 'Gone', visibilityPrior: 40 }])
  })

  it('makes exactly one chat_id call per window when a brand has several rows', async () => {
    setup(['renaissance.com', 'tenncare.renaissance.com'])
    post.mockImplementation(async (path, body) => {
      if (path === '/reports/domains') {
        const dims = (body as { dimensions?: string[] }).dimensions
        if (dims?.[0] === 'chat_id') return { data: [{ domain: 'renaissance.com', chat: { id: 'c1' } }, { domain: 'tenncare.renaissance.com', chat: { id: 'c1' } }] } as never
        return { data: [domain('renaissance.com'), domain('tenncare.renaissance.com'), domain('guardian.com')] } as never
      }
      return { data: current } as never
    })
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    expect(chatCalls()).toHaveLength(2)
    expect(res.brands.find((b) => b.name === 'Renaissance')?.usedAsSource).toBeCloseTo(1) // 1 distinct answer / 100
  })

  it('fails closed without a configured project, ignoring the env fallback', async () => {
    const { getClientBySlug } = await import('@/lib/db/queries')
    vi.mocked(getClientBySlug).mockResolvedValueOnce({ peecCustomerProjectId: null, peecYourBrand: 'Renaissance' } as never)
    vi.stubEnv('PEEC_AI_PROJECT_ID', 'or_env')
    await expect(getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')).rejects.toThrow('[peec] no Peec project configured for renaissance')
    expect(post).not.toHaveBeenCalled()
    expect(peecGetMock).not.toHaveBeenCalled()
  })

  it('does not take your brand from the env', async () => {
    const { getClientBySlug } = await import('@/lib/db/queries')
    vi.mocked(getClientBySlug).mockResolvedValueOnce({ peecCustomerProjectId: 'or_test', peecYourBrand: null } as never)
    vi.stubEnv('PEEC_AI_YOUR_BRAND', 'Guardian')
    setup(['renaissance.com'])
    post.mockImplementation(async (path) => (path === '/reports/domains' ? { data: [] } : { data: current }) as never)
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    expect(res.brands.filter((b) => b.isYou).map((b) => b.name)).toEqual(['Renaissance']) // the roster's own flag, not the env
  })

  it('marks one you by exact name, not substring', async () => {
    const { getClientBySlug } = await import('@/lib/db/queries')
    vi.mocked(getClientBySlug).mockResolvedValueOnce({ peecCustomerProjectId: 'or_test', peecYourBrand: 'Allstate' } as never)
    vi.mocked(getPeecRoster).mockResolvedValue([
      { id: 'a', name: 'Allstate', isOwn: false, domains: [] }, { id: 'b', name: 'Allstate Benefits', isOwn: false, domains: [] },
    ])
    const rows = [row('a', 'Allstate', 1, 10, 0, '2026-01-01'), row('b', 'Allstate Benefits', 2, 10, 0, '2026-01-01')]
    fetchAll.mockResolvedValue(rows)
    post.mockImplementation(async (path) => (path === '/reports/domains' ? { data: [] } : { data: rows }) as never)
    const res = await getPeecVisibilityV2('x', 'last_30_days', 'previous_period')
    expect(res.brands.filter((b) => b.isYou).map((b) => b.name)).toEqual(['Allstate'])
    expect(res.trend.filter((t) => t.isYou).map((t) => t.name)).toEqual(['Allstate'])
  })

  // Thomas, PR #587 (comment 4775913142): the client is resolved from the roster and the configured name, never from the
  // selected window's rows, so a client with no row this window keeps its year line and stays identified.
  it('resolves the client when it has no row in the selected window', async () => {
    setup(['renaissance.com'])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    post.mockImplementation(async (path) => (path === '/reports/domains' ? { data: [] } : { data: [row('g', 'Guardian', 300, 1000, 0.2)] }) as never)
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    expect(res.you).toBe('Renaissance')
    expect(res.brands.map((b) => b.name)).toEqual(['Guardian'])
    expect(res.trend.filter((t) => t.isYou).map((t) => t.name)).toEqual(['Renaissance'])
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('no tracked brand is named'))
    warn.mockRestore()
  })

  it('resolves the client with an empty selected window', async () => {
    setup(['renaissance.com'])
    post.mockImplementation(async (path) => (path === '/reports/domains' ? { data: [] } : { data: [] }) as never)
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    expect(res.you).toBe('Renaissance')
    expect(res.brands).toEqual([])
    expect(res.trend.map((t) => [t.name, t.isYou])).toEqual([['Renaissance', true], ['Guardian', false]])
  })

  it('stops chat_id paging after 5 pages and leaves the multi-row brand null', async () => {
    setup(['renaissance.com', 'tenncare.renaissance.com'])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const full = Array.from({ length: 10_000 }, () => ({ domain: 'renaissance.com', chat: { id: 'c1' } }))
    post.mockImplementation(async (path, body) => {
      if ((body as { dimensions?: string[] }).dimensions?.[0] === 'chat_id') return { data: full } as never
      return (path === '/reports/domains'
        ? { data: [domain('renaissance.com'), domain('tenncare.renaissance.com'), domain('guardian.com')] } : { data: current }) as never
    })
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    expect(chatCalls()).toHaveLength(10) // 5 pages per window, two windows
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[peec] chat_id rows hit 50000 for renaissance; distinct answers unavailable'))
    expect(res.brands.find((b) => b.name === 'Renaissance')?.usedAsSource).toBeNull()
    warn.mockRestore()
  })

  // Thomas, PR #587 (review body): one 10,000-row domains page could print 0.0% "Used as a source" for a brand past the cut.
  const domainCalls = () => post.mock.calls.filter(([p, b]) => p === '/reports/domains' && !(b as { dimensions?: string[] }).dimensions)
  const filler = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ domain: `filler${from + i}.com`, retrieved_chat_count: 1, total_chat_count: 100 }))

  it('pages the domains report past a full first page, and a brand on page 2 gets its value', async () => {
    setup(['renaissance.com'])
    post.mockImplementation(async (path, body) => {
      if (path !== '/reports/domains') return { data: current } as never
      const offset = (body as { offset?: number }).offset ?? 0
      return { data: offset === 0 ? filler(0, 10_000) : [...filler(10_000, 5), { domain: 'guardian.com', retrieved_chat_count: 12, total_chat_count: 100 }] } as never
    })
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    // Two windows, paged concurrently.
    expect(domainCalls().map(([, b]) => (b as { offset?: number }).offset).sort((a, b) => a! - b!)).toEqual([0, 0, 10_000, 10_000])
    expect(res.brands.find((b) => b.name === 'Guardian')?.usedAsSource).toBeCloseTo(12)
    expect(res.brands.find((b) => b.name === 'Renaissance')?.usedAsSource).toBe(0)
  })

  it('stops domains paging after 5 pages, warns, and leaves every brand unknown rather than 0 or a partial figure', async () => {
    setup(['renaissance.com'])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    post.mockImplementation(async (path, body) => {
      if (path !== '/reports/domains') return { data: current } as never
      const offset = (body as { offset?: number }).offset ?? 0
      const page = filler(offset, 10_000)
      if (offset === 0) page[0] = { domain: 'guardian.com', retrieved_chat_count: 12, total_chat_count: 100 }
      return { data: page } as never
    })
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    expect(domainCalls()).toHaveLength(10) // 5 pages per window
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[peec] domains report hit 50000 rows for renaissance'))
    // Guardian was reached, but a reached row only proves the brand was reached, not read whole (round 4).
    expect(res.brands.find((b) => b.name === 'Guardian')?.usedAsSource).toBeNull()
    expect(res.brands.find((b) => b.name === 'Renaissance')?.usedAsSource).toBeNull()
    warn.mockRestore()
  })

  // Thomas, PR #587 round 4: a capped window read the client's root domain at 30% while a matching subdomain sat past the cut;
  // against a complete 50% prior that published 30% and a -20 point change. A capped window now measures no brand.
  it('measures no brand in a capped domains window, makes no chat_id call there, and keeps the complete window', async () => {
    setup(['renaissance.com', 'tenncare.renaissance.com'])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let currentStart: string | undefined
    post.mockImplementation(async (path, body) => {
      if (path !== '/reports/domains') return { data: current } as never
      const b = body as { start_date: string; offset?: number; dimensions?: string[] }
      if (b.dimensions?.[0] === 'chat_id') return { data: [] } as never
      currentStart ??= b.start_date
      const offset = b.offset ?? 0
      if (b.start_date !== currentStart) {
        // The comparison window is complete: the root domain alone, at 50%.
        return { data: [{ domain: 'renaissance.com', retrieved_chat_count: 50, total_chat_count: 100 }] } as never
      }
      // The selected window fills five pages; the root domain is on page one, the subdomain would be past the cut.
      const page = filler(offset, 10_000)
      if (offset === 0) page[0] = { domain: 'renaissance.com', retrieved_chat_count: 30, total_chat_count: 100 }
      return { data: page } as never
    })
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    const client = res.brands.find((b) => b.name === 'Renaissance')!
    expect(client.usedAsSource).toBeNull()
    expect(client.usedAsSourcePrior).toBeCloseTo(50)
    expect(chatCalls()).toHaveLength(0)
    warn.mockRestore()
  })

  it('skips a trend day with no data and warns at the YTD ceiling', async () => {
    setup(['renaissance.com'])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ytd = [row('r', 'Renaissance', 0, 0, 0, '2026-01-01'), row('r', 'Renaissance', 1, 4, 0, '2026-01-02')]
    fetchAll.mockResolvedValue(Array.from({ length: 50_000 }, (_, i) => ytd[i % 2]))
    post.mockImplementation(async (path) => (path === '/reports/domains' ? { data: [] } : { data: current }) as never)
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    expect(res.trend.find((t) => t.name === 'Renaissance')?.points).toEqual([{ date: '2026-01-02', visibility: 25 }])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[peec] YTD trend rows hit 50000 for renaissance'))
    warn.mockRestore()
  })
})

// Test-gap hunt (slice 2): the windows each request is sent with, and that each answer lands in the right column. The mocks
// above answer every window alike, so a swapped window or an ignored comparison mode passed them.
// #652 (Thomas, review of #642): the v2 pull had no timeout, so one Peec call that never answered held the rank tile
// and section 02 open. The whole pull now has one deadline; every request gets its signal, the roster is raced against it.
describe('getPeecVisibilityV2 deadline (#652)', () => {
  const post = vi.mocked(peecPost)
  const fetchAll = vi.mocked(fetchAllRows)
  const hang = (...args: unknown[]) => {
    const signal = args.find((a): a is AbortSignal => a instanceof AbortSignal)!
    return new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  }
  beforeEach(() => {
    vi.useFakeTimers()
    post.mockReset(); fetchAll.mockReset()
    vi.mocked(getPeecRoster).mockResolvedValue([{ id: 'r', name: 'Renaissance', isOwn: true, domains: ['renaissance.com'] }])
    post.mockImplementation(async (path) => ({ data: path === '/reports/domains' ? [] : current }) as never)
    fetchAll.mockResolvedValue([])
  })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  const settle = async (p: Promise<unknown>) => {
    const outcome = p.then(() => 'resolved', (e: unknown) => e)
    await vi.advanceTimersByTimeAsync(PEEC_V2_DEADLINE_MS)
    return outcome
  }

  it.each([
    ['a brands report', () => post.mockImplementation(async (path, ...rest) => (path === '/reports/brands' ? hang(...rest) : { data: [] }) as never)],
    ['a year-to-date page', () => fetchAll.mockImplementation(hang as never)],
    ['a domains page', () => post.mockImplementation(async (path, ...rest) => (path === '/reports/domains' ? hang(...rest) : { data: current }) as never)],
    ['the roster', () => vi.mocked(getPeecRoster).mockImplementation(() => new Promise(() => {}))],
  ])('%s that never answers is abandoned at the deadline, and logged', async (_what, stall) => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    stall()
    const outcome = await settle(getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period'))
    expect(outcome).toBeInstanceOf(PeecDeadlineError)
    expect((outcome as Error).message).toBe('[peec] visibility v2 for renaissance passed its 60s deadline')
    expect(err).toHaveBeenCalledWith(`[peec] visibility v2 deadline passed slug=renaissance range=last_30_days after=${PEEC_V2_DEADLINE_MS}ms`)
  })

  it('a pull that answers in time resolves and leaves no timer behind', async () => {
    const outcome = await settle(getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period'))
    expect(outcome).toBe('resolved')
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('getPeecVisibilityV2 windows', () => {
  const RANGE = 'custom:2026-10-25,2026-11-23'
  const post = vi.mocked(peecPost)
  const fetchAll = vi.mocked(fetchAllRows)
  type Body = { start_date: string; end_date: string; limit?: number; dimensions?: string[]; filters?: unknown }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
    post.mockReset(); fetchAll.mockReset()
    fetchAll.mockResolvedValue([])
    vi.mocked(getPeecRoster).mockResolvedValue([
      { id: 'r', name: 'Renaissance', isOwn: true, domains: ['renaissance.com', 'tenncare.renaissance.com'] },
      { id: 'g', name: 'Guardian', isOwn: false, domains: ['guardian.com'] },
    ])
    post.mockImplementation(async (path, body) => {
      const b = body as Body
      const lastYear = b.start_date.startsWith('2025')
      if (path === '/reports/domains' && b.dimensions?.[0] === 'chat_id') {
        // Current: 3 distinct answers across Renaissance's two domains; last year: 1.
        return { data: lastYear
          ? [{ domain: 'renaissance.com', chat: { id: 'p1' } }, { domain: 'tenncare.renaissance.com', chat: { id: 'p1' } }]
          : [{ domain: 'renaissance.com', chat: { id: 'c1' } }, { domain: 'tenncare.renaissance.com', chat: { id: 'c2' } }, { domain: 'renaissance.com', chat: { id: 'c3' } }] } as never
      }
      if (path === '/reports/domains') {
        const share = (d: string, answers: number) => ({ domain: d, retrieved_chat_count: answers, total_chat_count: 100 })
        return { data: [share('renaissance.com', 2), share('tenncare.renaissance.com', 1), share('guardian.com', lastYear ? 7 : 9)] } as never
      }
      return { data: lastYear ? prior : current } as never
    })
  })
  afterEach(() => vi.useRealTimers())

  it('sends current, same-period-last-year and year-to-date windows, and reads each into its column', async () => {
    const res = await getPeecVisibilityV2('renaissance', RANGE, 'previous_year')
    const label = ([path, body]: [string, unknown]) => {
      const b = body as Body
      return `${path}${b.dimensions ? ` ${b.dimensions.join('+')}` : ''} ${b.start_date}..${b.end_date}`
    }
    expect(post.mock.calls.map((c) => label(c as [string, unknown])).sort()).toEqual([
      '/reports/brands 2025-10-25..2025-11-23',
      '/reports/brands 2026-10-25..2026-11-23',
      '/reports/domains 2025-10-25..2025-11-23',
      '/reports/domains 2026-10-25..2026-11-23',
      '/reports/domains chat_id 2025-10-25..2025-11-23',
      '/reports/domains chat_id 2026-10-25..2026-11-23',
    ])
    expect(fetchAll).toHaveBeenCalledWith({ start_date: '2026-01-01', end_date: '2026-11-30', dimensions: ['date'] }, 'or_test', 50_000, undefined, expect.any(AbortSignal))
    // The domains report asks for its 10,000-row ceiling; the per-answer pull is filtered to the multi-row brand's domains.
    for (const [path, body] of post.mock.calls) {
      if (path !== '/reports/domains') continue
      const b = body as Body
      expect(b.limit).toBe(10_000)
      if (b.dimensions?.[0] === 'chat_id') {
        expect(b.filters).toEqual([{ field: 'domain', operator: 'in', values: ['renaissance.com', 'tenncare.renaissance.com'] }])
      }
    }
    const by = Object.fromEntries(res.brands.map((b) => [b.name, b]))
    expect(by.Renaissance.visibility).toBeCloseTo(20)
    expect(by.Renaissance.visibilityPrior).toBeCloseTo(22)
    expect(by.Renaissance.usedAsSource).toBeCloseTo(3)
    expect(by.Renaissance.usedAsSourcePrior).toBeCloseTo(1)
    expect(by.Guardian.usedAsSource).toBeCloseTo(9)
    expect(by.Guardian.usedAsSourcePrior).toBeCloseTo(7)
  })

  it('compares with the previous period when asked', async () => {
    await getPeecVisibilityV2('renaissance', RANGE, 'previous_period')
    const priorCalls = post.mock.calls.filter(([, b]) => (b as Body).start_date === '2026-09-25' && (b as Body).end_date === '2026-10-24')
    expect(priorCalls).toHaveLength(3) // brands, domains and the per-answer pull
  })
})

describe('getPeecVisibilityV2 trend at New Year (issue 882)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-06T17:00:00Z') })
    vi.mocked(getPeecRoster).mockResolvedValue([{ id: 'r', name: 'Renaissance', isOwn: true, domains: [] }])
    vi.mocked(peecPost).mockReset().mockResolvedValue({ data: [] } as never)
  })
  afterEach(() => vi.useRealTimers())

  it('asks for 2026 onward, draws 2026 alone and names it', async () => {
    vi.mocked(fetchAllRows).mockReset().mockResolvedValue(['2026-12-30', '2026-12-31', '2027-01-01'].map((d) => row('r', 'Renaissance', 1, 4, 0, d)))
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    expect(vi.mocked(fetchAllRows).mock.calls[0][0]).toMatchObject({ start_date: '2026-01-01', end_date: '2027-01-06' })
    expect(res.trend[0].points.map((p) => p.date)).toEqual(['2026-12-30', '2026-12-31'])
    expect(res.trendLastYear).toBe(2026)
  })
  it('draws January for a client tracked only since New Year', async () => {
    vi.mocked(fetchAllRows).mockReset().mockResolvedValue([row('r', 'Renaissance', 1, 4, 0, '2027-01-01')])
    const res = await getPeecVisibilityV2('renaissance', 'last_30_days', 'previous_period')
    expect(res.trend[0].points.map((p) => p.date)).toEqual(['2027-01-01'])
    expect(res.trendLastYear).toBeNull()
  })
})
