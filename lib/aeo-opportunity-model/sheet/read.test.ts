import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ctor = vi.fn()
vi.mock('google-auth-library', () => ({
  GoogleAuth: class {
    constructor(opts: unknown) { ctor(opts) }
    async getAccessToken() { return 'tok' }
  },
}))

type Call = { url: string; init: RequestInit }
const ID = 'sheet id/1'
const VALUES_URL = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(ID)}/values/${encodeURIComponent("'Inputs'!A1:E1000")}?valueRenderOption=UNFORMATTED_VALUE`
const GRID_FIELDS = 'namedRanges(name,range),sheets(properties(title,gridProperties(columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue))))'
const GRID_URL = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(ID)}?fields=${encodeURIComponent(GRID_FIELDS)}`

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
}

function makeFetch(handler: (url: string, n: number) => Response | Promise<Response>) {
  const calls: Call[] = []
  const counts = new Map<string, number>()
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const n = (counts.get(url) ?? 0) + 1
    counts.set(url, n)
    return handler(url, n)
  }) as unknown as typeof fetch
  return { fn, calls }
}

const okHandler = (url: string) => (url === VALUES_URL ? json({ values: [['a', 1]] }) : json({ sheets: [] }))
const token = async () => 'tok'

async function load() {
  vi.resetModules()
  return import('./read')
}

describe('readModelSheet', () => {
  beforeEach(() => { ctor.mockClear() })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

  it('only ever sends GET with no body to the two URLs, with the bearer token and no-store', async () => {
    const { readModelSheet } = await load()
    const f = makeFetch(okHandler)
    const out = await readModelSheet(ID, { fetch: f.fn, token })
    expect(out).toEqual({ inputs: [['a', 1]], grid: { sheets: [] } })
    expect(f.calls.map((c) => c.url).sort()).toEqual([VALUES_URL, GRID_URL].sort())
    for (const c of f.calls) {
      expect(c.init.method).toBe('GET')
      expect(c.init.body).toBeUndefined()
      expect(c.init.cache).toBe('no-store')
      expect((c.init.headers as Record<string, string>).Authorization).toBe('Bearer tok')
    }
  })

  it('missing values means an empty inputs list', async () => {
    const { readModelSheet } = await load()
    const f = makeFetch((u) => (u === VALUES_URL ? json({}) : json({ sheets: [] })))
    expect((await readModelSheet(ID, { fetch: f.fn, token })).inputs).toEqual([])
  })

  it('builds GoogleAuth with exactly the read-only scope from the base64 key', async () => {
    vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_KEY', Buffer.from(JSON.stringify({ client_email: 'x' })).toString('base64'))
    const { readModelSheet } = await load()
    const f = makeFetch(okHandler)
    await readModelSheet(ID, { fetch: f.fn })
    expect(ctor).toHaveBeenCalledTimes(1)
    expect(ctor.mock.calls[0][0]).toEqual({
      credentials: { client_email: 'x' },
      scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
    })
    await readModelSheet(ID, { fetch: f.fn })
    expect(ctor).toHaveBeenCalledTimes(1)
  })

  it('missing key is no-key and bad key is bad-key', async () => {
    vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_KEY', '')
    let m = await load()
    await expect(m.readModelSheet(ID, { fetch: makeFetch(okHandler).fn })).rejects.toMatchObject({ reason: 'no-key' })
    vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_KEY', 'not base64 json')
    m = await load()
    await expect(m.readModelSheet(ID, { fetch: makeFetch(okHandler).fn })).rejects.toMatchObject({ reason: 'bad-key' })
  })

  it('a token failure is auth', async () => {
    const { readModelSheet } = await load()
    await expect(readModelSheet(ID, { fetch: makeFetch(okHandler).fn, token: async () => { throw new Error('boom') } }))
      .rejects.toMatchObject({ reason: 'auth' })
  })

  it('429 with Retry-After 30 sleeps 5000 then succeeds', async () => {
    const { readModelSheet } = await load()
    const sleep = vi.fn(async () => {})
    const f = makeFetch((u, n) => (u === VALUES_URL && n === 1 ? json('', 429, { 'Retry-After': '30' }) : okHandler(u)))
    await readModelSheet(ID, { fetch: f.fn, token, sleep })
    expect(sleep).toHaveBeenCalledWith(5000)
    expect(f.calls.filter((c) => c.url === VALUES_URL)).toHaveLength(2)
  })

  it('503 without a header sleeps 2000, and a second 503 throws server', async () => {
    const { readModelSheet } = await load()
    const sleep = vi.fn(async () => {})
    const f = makeFetch((u) => (u === VALUES_URL ? json('', 503) : json({ sheets: [] })))
    await expect(readModelSheet(ID, { fetch: f.fn, token, sleep })).rejects.toMatchObject({ reason: 'server' })
    expect(sleep).toHaveBeenCalledTimes(1)
    expect(sleep).toHaveBeenCalledWith(2000)
    expect(f.calls.filter((c) => c.url === VALUES_URL)).toHaveLength(2)
  })

  it('a non-numeric Retry-After sleeps 2000, and a second 429 throws rate', async () => {
    const { readModelSheet } = await load()
    const sleep = vi.fn(async () => {})
    const f = makeFetch((u) => (u === GRID_URL ? json('', 429, { 'Retry-After': 'soon' }) : okHandler(u)))
    await expect(readModelSheet(ID, { fetch: f.fn, token, sleep })).rejects.toMatchObject({ reason: 'rate' })
    expect(sleep).toHaveBeenCalledWith(2000)
  })

  it('400 throws range with no retry', async () => {
    const { readModelSheet } = await load()
    const sleep = vi.fn(async () => {})
    const f = makeFetch((u) => (u === VALUES_URL ? json('', 400) : json({ sheets: [] })))
    await expect(readModelSheet(ID, { fetch: f.fn, token, sleep })).rejects.toMatchObject({ reason: 'range' })
    expect(sleep).not.toHaveBeenCalled()
    expect(f.calls.filter((c) => c.url === VALUES_URL)).toHaveLength(1)
  })

  it.each([[401, 'auth'], [403, '403'], [404, '404'], [418, 'server']])('status %i gives %s', async (status, reason) => {
    const { readModelSheet } = await load()
    const f = makeFetch((u) => (u === VALUES_URL ? json('', status) : json({ sheets: [] })))
    await expect(readModelSheet(ID, { fetch: f.fn, token })).rejects.toMatchObject({ reason })
  })

  it('a range error wins over the values read error', async () => {
    const { readModelSheet } = await load()
    const f = makeFetch((u) => (u === VALUES_URL ? json('', 403) : json('', 400)))
    await expect(readModelSheet(ID, { fetch: f.fn, token })).rejects.toMatchObject({ reason: 'range' })
  })

  it('otherwise the values read error wins over the structure read error', async () => {
    const { readModelSheet } = await load()
    const f = makeFetch((u) => (u === VALUES_URL ? json('', 403) : json('', 404)))
    await expect(readModelSheet(ID, { fetch: f.fn, token })).rejects.toMatchObject({ reason: '403' })
  })

  it('a fetch that throws without an abort is network', async () => {
    const { readModelSheet } = await load()
    const f = makeFetch(() => { throw new TypeError('fetch failed') })
    await expect(readModelSheet(ID, { fetch: f.fn, token })).rejects.toMatchObject({ reason: 'network' })
  })

  it('a body that is not JSON, or the wrong shape, is malformed', async () => {
    const { readModelSheet } = await load()
    const bad = [
      (u: string) => (u === VALUES_URL ? json('<html>') : json({ sheets: [] })),
      (u: string) => (u === VALUES_URL ? json({ values: 'x' }) : json({ sheets: [] })),
      (u: string) => (u === VALUES_URL ? json({ values: [1] }) : json({ sheets: [] })),
      (u: string) => (u === VALUES_URL ? json({ values: [] }) : json({ sheets: 'x' })),
      (u: string) => (u === VALUES_URL ? json({ values: [] }) : json([])),
    ]
    for (const h of bad) {
      await expect(readModelSheet(ID, { fetch: makeFetch(h).fn, token })).rejects.toMatchObject({ reason: 'malformed' })
    }
  })

  it('a token that never resolves times out at 15 s', async () => {
    vi.useFakeTimers()
    const { readModelSheet } = await load()
    const p = readModelSheet(ID, { fetch: makeFetch(okHandler).fn, token: () => new Promise<string>(() => {}) })
    const assertion = expect(p).rejects.toMatchObject({ reason: 'timeout' })
    await vi.advanceTimersByTimeAsync(14_999)
    let settled = false
    p.catch(() => { settled = true })
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    await assertion
  })

  it('values ok and structure timing out throws timeout, and the request is aborted', async () => {
    vi.useFakeTimers()
    const { readModelSheet } = await load()
    let aborted = false
    const f = makeFetch((u) => {
      if (u === VALUES_URL) return json({ values: [] })
      return new Promise<Response>(() => {})
    })
    const wrapped = (async (url: string, init: RequestInit) => {
      init.signal?.addEventListener('abort', () => { aborted = true })
      return (f.fn as unknown as (u: string, i: RequestInit) => Promise<Response>)(url, init)
    }) as unknown as typeof fetch
    const p = readModelSheet(ID, { fetch: wrapped, token })
    const assertion = expect(p).rejects.toMatchObject({ reason: 'timeout' })
    await vi.advanceTimersByTimeAsync(15_001)
    await assertion
    expect(aborted).toBe(true)
  })

  it('the retry sleep is inside the same 15 s deadline', async () => {
    vi.useFakeTimers()
    const { readModelSheet } = await load()
    const f = makeFetch((u) => (u === VALUES_URL ? json('', 503) : json({ sheets: [] })))
    const p = readModelSheet(ID, { fetch: f.fn, token, sleep: () => new Promise<void>(() => {}) })
    const assertion = expect(p).rejects.toMatchObject({ reason: 'timeout' })
    await vi.advanceTimersByTimeAsync(15_001)
    await assertion
  })

  it('error messages carry only the reason', async () => {
    const { readModelSheet, SheetReadError } = await load()
    const f = makeFetch(() => { throw new TypeError('fetch failed for Bearer secret-token') })
    const err = await readModelSheet(ID, { fetch: f.fn, token: async () => 'secret-token' }).catch((e) => e)
    expect(err).toBeInstanceOf(SheetReadError)
    expect(err.message).toBe('network')
    expect(JSON.stringify(err)).not.toContain('secret-token')
  })
})

// The parity script's read (audit finding 8): one values:batchGet GET, read-only, under the same 15 s deadline.
describe('readValueRanges', () => {
  const RANGES = ["'Summary'!B8:B9", "'Topic View'!A5:C7"]
  const BATCH_URL = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(ID)}/values:batchGet?`
    + `${RANGES.map((r) => `ranges=${encodeURIComponent(r)}`).join('&')}&valueRenderOption=UNFORMATTED_VALUE`

  it('sends one GET with no body to the batchGet URL and returns each range in order, an empty range as []', async () => {
    const { readValueRanges } = await load()
    const f = makeFetch(() => json({ valueRanges: [{ values: [[1], [2]] }, {}] }))
    expect(await readValueRanges(ID, RANGES, { fetch: f.fn, token })).toEqual([[[1], [2]], []])
    expect(f.calls).toHaveLength(1)
    expect(f.calls[0].url).toBe(BATCH_URL)
    expect(f.calls[0].init.method).toBe('GET')
    expect(f.calls[0].init.body).toBeUndefined()
    expect((f.calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok')
  })

  it('a wrong count of ranges, or a wrong shape, is malformed', async () => {
    const { readValueRanges } = await load()
    for (const body of [{ valueRanges: [{}] }, { valueRanges: 'x' }, { valueRanges: [{ values: [1] }, {}] }, []]) {
      await expect(readValueRanges(ID, RANGES, { fetch: makeFetch(() => json(body)).fn, token })).rejects.toMatchObject({ reason: 'malformed' })
    }
  })

  it('a 400 is range and a 403 is 403, with the reason as the only message', async () => {
    const { readValueRanges } = await load()
    await expect(readValueRanges(ID, RANGES, { fetch: makeFetch(() => json('', 400)).fn, token })).rejects.toMatchObject({ reason: 'range' })
    const err = await readValueRanges(ID, RANGES, { fetch: makeFetch(() => json('', 403)).fn, token }).catch((e) => e)
    expect(err.message).toBe('403')
  })

  it('a read that never answers times out at 15 s', async () => {
    vi.useFakeTimers()
    const { readValueRanges } = await load()
    const p = readValueRanges(ID, RANGES, { fetch: makeFetch(() => new Promise<Response>(() => {})).fn, token })
    const assertion = expect(p).rejects.toMatchObject({ reason: 'timeout' })
    await vi.advanceTimersByTimeAsync(15_001)
    await assertion
  })
})
