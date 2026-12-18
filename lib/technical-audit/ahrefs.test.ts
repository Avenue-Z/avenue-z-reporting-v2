import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import projectsFixture from './__fixtures__/ahrefs-projects.json'
import issuesFixture from './__fixtures__/ahrefs-issues.json'
import { pickAhrefsCrawl, parseAhrefsProjects, parseAhrefsIssues, fetchAhrefs, fetchAhrefsIssueUrls } from './ahrefs'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers })

describe('pickAhrefsCrawl', () => {
  it('accepts a crawl within 7 days before the snapshot', () => {
    expect(pickAhrefsCrawl('2026-11-11T16:55:16Z', '2026-11-12')).toBe(true)
  })
  it('rejects a crawl older than 7 days', () => {
    expect(pickAhrefsCrawl('2026-11-01T00:00:00Z', '2026-11-12')).toBe(false)
  })
  it('rejects a crawl after the snapshot', () => {
    expect(pickAhrefsCrawl('2026-11-13T00:00:00Z', '2026-11-12')).toBe(false)
  })
  it('rejects a crawl string with no timezone', () => {
    expect(pickAhrefsCrawl('2026-11-11T16:55:16', '2026-11-12')).toBe(false)
  })
  it('accepts a crawl later on the snapshot day', () => {
    expect(pickAhrefsCrawl('2026-11-12T20:00:00Z', '2026-11-12')).toBe(true)
  })
  it('rejects a non date-only snapshot', () => {
    expect(pickAhrefsCrawl('2026-11-11T16:55:16Z', '2026-11-12T00:00:00')).toBe(false)
  })
  it('rejects unparseable dates', () => {
    expect(pickAhrefsCrawl('garbage', '2026-11-12')).toBe(false)
  })
})

describe('parseAhrefsProjects', () => {
  it('reads the latest crawl and health score', () => {
    expect(parseAhrefsProjects(projectsFixture, '2026-11-18')).toEqual({
      ok: true,
      value: { crawlDate: '2026-11-18T16:42:47Z', healthScore: 61 },
    })
  })
  it('fails when the crawl is outside the window', () => {
    const r = parseAhrefsProjects(projectsFixture, '2026-12-01')
    expect(r).toEqual({ ok: false, reason: 'No completed Ahrefs crawl within 7 days before 2026-12-01' })
  })
  it('fails when the crawl is not Completed', () => {
    const j = { healthscores: [{ ...projectsFixture.healthscores[0], status: 'Failed' }] }
    expect(parseAhrefsProjects(j, '2026-11-18').ok).toBe(false)
  })
  it.each([null, {}, { healthscores: [] }, { healthscores: [null] }, { healthscores: [{ status: 'Completed', date: '2026-11-18T00:00:00Z', health_score: null }] }])(
    'fails cleanly on malformed input %#',
    (j) => {
      expect(parseAhrefsProjects(j, '2026-11-18').ok).toBe(false)
    },
  )
})

describe('parseAhrefsIssues', () => {
  it('drops zero-crawled rows and suffixes not-indexable duplicates', () => {
    expect(parseAhrefsIssues(issuesFixture)).toEqual([
      { source: 'ahrefs', nativeName: '404 page', nativeSeverity: 'Error', urlCount: 57 },
      { source: 'ahrefs', nativeName: 'Meta description tag missing or empty', nativeSeverity: 'Warning', urlCount: 721 },
      { source: 'ahrefs', nativeName: 'Meta description tag missing or empty (not indexable)', nativeSeverity: 'Warning', urlCount: 96 },
    ])
  })
  it('reads an empty issues array as no issues', () => {
    expect(parseAhrefsIssues({ issues: [] })).toEqual([])
  })
  it('skips unreadable rows inside an issues array', () => {
    expect(parseAhrefsIssues({ issues: [null, 5] })).toEqual([])
  })
  it.each([null, {}, { issues: null }, { issues: {} }, { issues: 'x' }])(
    'fails closed when issues is not an array %#',
    (j) => {
      expect(() => parseAhrefsIssues(j)).toThrow(/^Ahrefs issues response unreadable$/)
    },
  )
})

describe('fetchAhrefs', () => {
  beforeEach(() => vi.stubEnv('AHREFS_API_KEY', 'secret-key-123'))
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('throws when the key is missing', async () => {
    vi.stubEnv('AHREFS_API_KEY', '')
    await expect(fetchAhrefs('9371114', '2026-11-18')).rejects.toThrow('Missing AHREFS_API_KEY')
  })

  it('calls both endpoints with bearer auth and returns raw + parsed result', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(projectsFixture)).mockResolvedValueOnce(json(issuesFixture))
    vi.stubGlobal('fetch', fetchMock)
    const out = await fetchAhrefs('9371114', '2026-11-18')
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://api.ahrefs.com/v3/site-audit/projects?project_id=9371114&date=2026-11-18T23%3A59%3A59',
    )
    expect(fetchMock.mock.calls[1][0]).toContain('/site-audit/issues?project_id=9371114')
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer secret-key-123')
    expect(out.result.ok && out.result.value.healthScore).toBe(61)
    expect(out.result.ok && out.result.value.issues).toHaveLength(3)
    const raw = JSON.parse(new TextDecoder().decode(out.raw))
    expect(raw.projects).toEqual(projectsFixture)
    expect(raw.issues).toEqual(issuesFixture)
  })

  it('skips the issues call and returns the reason when no crawl is in window', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ healthscores: [] }))
    vi.stubGlobal('fetch', fetchMock)
    const out = await fetchAhrefs('9371114', '2026-11-18')
    expect(out.result.ok).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('retries once on 429 honoring Retry-After seconds, then succeeds', async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({}, 429, { 'Retry-After': '2' }))
      .mockResolvedValueOnce(json(projectsFixture))
      .mockResolvedValueOnce(json(issuesFixture))
    vi.stubGlobal('fetch', fetchMock)
    const p = fetchAhrefs('9371114', '2026-11-18')
    await vi.advanceTimersByTimeAsync(1999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    const out = await p
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(out.result.ok).toBe(true)
  })

  it('honors an HTTP-date Retry-After and caps the wait', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-18T00:00:00Z') })
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({}, 429, { 'Retry-After': 'Wed, 18 Nov 2026 01:00:00 GMT' }))
      .mockResolvedValueOnce(json({ healthscores: [] }))
    vi.stubGlobal('fetch', fetchMock)
    const p = fetchAhrefs('9371114', '2026-11-18')
    await vi.advanceTimersByTimeAsync(30_000)
    await p
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('retries a 5xx once and throws the status if it persists', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn().mockResolvedValue(json({ error: 'secret-key-123' }, 503))
    vi.stubGlobal('fetch', fetchMock)
    const p = fetchAhrefs('9371114', '2026-11-18')
    const assertion = expect(p).rejects.toThrow(/^Ahrefs 503$/)
    await vi.advanceTimersByTimeAsync(30_000)
    await assertion
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('throws a body-free error when the issues body has no issues array', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(projectsFixture))
      .mockResolvedValueOnce(json({ error: 'secret-key-123' }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchAhrefs('9371114', '2026-11-18')).rejects.toThrow(/^Ahrefs issues response unreadable$/)
  })

  it('throws Ahrefs 401 without retry', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ error: 'bad' }, 401))
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchAhrefs('9371114', '2026-11-18')).rejects.toThrow('Ahrefs 401')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('throws a body-free error on a non-JSON response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>secret-key-123</html>', { status: 200 })))
    await expect(fetchAhrefs('9371114', '2026-11-18')).rejects.toThrow(/^Ahrefs invalid JSON response$/)
  })

  it('does not leak the key when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('boom Bearer secret-key-123')))
    const err = await fetchAhrefs('9371114', '2026-11-18').catch((e: Error) => e)
    expect((err as Error).message).toBe('Ahrefs request failed')
  })

  it('aborts after 15 s', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const p = fetchAhrefs('9371114', '2026-11-18')
    const assertion = expect(p).rejects.toThrow('Ahrefs timeout')
    await vi.advanceTimersByTimeAsync(15_000)
    await assertion
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('times out when headers arrive but the body never does', async () => {
    vi.useFakeTimers()
    const body = new ReadableStream<Uint8Array>({ start() {} })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 200 })))
    const p = fetchAhrefs('9371114', '2026-11-18')
    const assertion = expect(p).rejects.toThrow('Ahrefs timeout')
    await vi.advanceTimersByTimeAsync(15_000)
    await assertion
  })

  it('refuses a content-length over 5 MB', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{}', { status: 200, headers: { 'content-length': String(6 * 1024 * 1024) } })),
    )
    await expect(fetchAhrefs('9371114', '2026-11-18')).rejects.toThrow('Ahrefs response too large')
  })

  it('refuses a streamed body over 5 MB', async () => {
    const chunk = new Uint8Array(1024 * 1024)
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent++ < 10) c.enqueue(chunk)
        else c.close()
      },
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 200 })))
    await expect(fetchAhrefs('9371114', '2026-11-18')).rejects.toThrow('Ahrefs response too large')
  })

  it('caps a huge Retry-After at 5 s', async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({}, 429, { 'Retry-After': '120' }))
      .mockResolvedValueOnce(json({ healthscores: [] }))
    vi.stubGlobal('fetch', fetchMock)
    const p = fetchAhrefs('9371114', '2026-11-18')
    await vi.advanceTimersByTimeAsync(5_000)
    await p
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('fetchAhrefsIssueUrls', () => {
  beforeEach(() => vi.stubEnv('AHREFS_API_KEY', 'secret-key-123'))
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const page = (from: number, n: number) => ({ pages: Array.from({ length: n }, (_, i) => ({ url: `https://example.com/p${from + i}` })) })
  /** Answers each request with the page its offset asks for, out of `total` URLs. */
  const pagedFetch = (total: number) => vi.fn(async (url: string) => {
    const offset = Number(new URL(url).searchParams.get('offset'))
    return json(page(offset, Math.max(0, Math.min(1000, total - offset))))
  })

  it('calls page-explorer for the issue on the snapshot date, sorted by url, and stops on a short page', async () => {
    const fetchMock = pagedFetch(1500)
    vi.stubGlobal('fetch', fetchMock)
    const out = await fetchAhrefsIssueUrls('1234', '2026-11-18', 'a2')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const u = new URL(fetchMock.mock.calls[0][0])
    expect(u.origin + u.pathname).toBe('https://api.ahrefs.com/v3/site-audit/page-explorer')
    expect(Object.fromEntries(u.searchParams)).toEqual({
      project_id: '1234', date: '2026-11-18T23:59:59', issue_id: 'a2', select: 'url', order_by: 'url:asc',
      limit: '1000', offset: '0',
    })
    expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get('offset')).toBe('1000')
    expect(out.urls).toHaveLength(1500)
    expect(out.urls[0]).toBe('https://example.com/p0')
    expect(out.truncated).toBe(false)
  })

  it('stops after 10 requests and reports truncation when the 10th page is full', async () => {
    const fetchMock = pagedFetch(25_000)
    vi.stubGlobal('fetch', fetchMock)
    const out = await fetchAhrefsIssueUrls('1234', '2026-11-18', 'a2')
    expect(fetchMock).toHaveBeenCalledTimes(10)
    expect(out.urls).toHaveLength(10_000)
    expect(out.truncated).toBe(true)
  })

  it('exactly 10,000 URLs fills the 10th page, so it is reported as truncated (no 11th request to check)', async () => {
    const fetchMock = pagedFetch(10_000)
    vi.stubGlobal('fetch', fetchMock)
    const out = await fetchAhrefsIssueUrls('1234', '2026-11-18', 'a2')
    expect(fetchMock).toHaveBeenCalledTimes(10)
    expect(out.truncated).toBe(true)
  })

  it('an empty first page is no URLs and one request', async () => {
    const fetchMock = pagedFetch(0)
    vi.stubGlobal('fetch', fetchMock)
    expect(await fetchAhrefsIssueUrls('1234', '2026-11-18', 'a2')).toEqual({ urls: [], truncated: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps only string urls', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ pages: [{ url: 'https://example.com/a' }, { url: 3 }, null, {}, 'x'] })))
    expect(await fetchAhrefsIssueUrls('1234', '2026-11-18', 'a2')).toEqual({ urls: ['https://example.com/a'], truncated: false })
  })

  it('throws a body-free error when the body has no pages array', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'secret-key-123' })))
    await expect(fetchAhrefsIssueUrls('1234', '2026-11-18', 'a2')).rejects.toThrow(/^Ahrefs page list unreadable$/)
  })

  it('a later page that fails after its one retry keeps the pages already read and says it failed', async () => {
    vi.useFakeTimers()
    let n = 0
    const fetchMock = vi.fn(async () => (n++ === 0 ? json(page(0, 1000)) : json({ error: 'secret-key-123' }, 503)))
    vi.stubGlobal('fetch', fetchMock)
    const result = fetchAhrefsIssueUrls('1234', '2026-11-18', 'a2')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await result).toEqual({ urls: page(0, 1000).pages.map((p) => p.url), truncated: false, failed: true })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('throws the status when the first page fails after its one retry (nothing read)', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn(async () => json({ error: 'secret-key-123' }, 503))
    vi.stubGlobal('fetch', fetchMock)
    const assertion = expect(fetchAhrefsIssueUrls('1234', '2026-11-18', 'a2')).rejects.toThrow(/^Ahrefs 503$/)
    await vi.advanceTimersByTimeAsync(30_000)
    await assertion
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('throws when the key is missing, without calling Ahrefs', async () => {
    vi.stubEnv('AHREFS_API_KEY', '')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchAhrefsIssueUrls('1234', '2026-11-18', 'a2')).rejects.toThrow('Missing AHREFS_API_KEY')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('stops paging once past the deadline, keeps the pages it has, and says it stopped early', async () => {
    let now = 1_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const paged = pagedFetch(25_000)
    const fetchMock = vi.fn(async (url: string) => {
      now += 100 // each page takes 100 ms; the deadline allows two
      return paged(url)
    })
    vi.stubGlobal('fetch', fetchMock)
    const out = await fetchAhrefsIssueUrls('1234', '2026-11-18', 'a2', 1_150)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(out).toEqual({ urls: Array.from({ length: 2000 }, (_, i) => `https://example.com/p${i}`), truncated: false, stopped: true })
    vi.mocked(Date.now).mockRestore()
  })

  it('a deadline already past makes no request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await fetchAhrefsIssueUrls('1234', '2026-11-18', 'a2', Date.now() - 1)).toEqual({ urls: [], truncated: false, stopped: true })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
