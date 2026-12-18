import { afterEach, describe, expect, it, vi } from 'vitest'
import issuesFixture from './__fixtures__/ahrefs-issues.json'
import {
  AHREFS_FAILED_NOTE, AHREFS_NO_ISSUE_NOTE, AHREFS_NO_PROJECT_NOTE, AHREFS_NO_RAW_NOTE, AHREFS_STOPPED_NOTE, AHREFS_TRUNCATED_NOTE,
  GSC_NOTE, SF_EMPTY_NOTE, SF_FAILED_NOTE, SF_NOT_FOUND_NOTE, ahrefsIssueIds, buildUrlCsv, collectIssueUrls,
} from './url-export'
import type { CollectDeps, CollectInput } from './url-export'

describe('ahrefsIssueIds', () => {
  it('returns every issue_id whose name matches, indexable and not indexable', () => {
    expect(ahrefsIssueIds(issuesFixture, 'Meta description tag missing or empty')).toEqual(['a2', 'a3'])
  })
  it('skips rows Ahrefs counted zero URLs for', () => {
    expect(ahrefsIssueIds(issuesFixture, 'Redirect chain')).toEqual([])
  })
  it('dedupes repeated ids and ignores non-string ids', () => {
    const raw = { issues: [
      { issue_id: 'x1', name: 'A', crawled: 2 }, { issue_id: 'x1', name: 'A', crawled: 2 },
      { issue_id: 7, name: 'A', crawled: 2 }, { name: 'A', crawled: 2 }, null,
    ] }
    expect(ahrefsIssueIds(raw, 'A')).toEqual(['x1'])
  })
  it.each([null, undefined, 'x', [], {}, { issues: 'no' }, { issues: {} }])('returns [] on a bad shape %#', (raw) => {
    expect(ahrefsIssueIds(raw, 'A')).toEqual([])
  })
})

describe('buildUrlCsv', () => {
  it('writes the header and quotes every cell with CRLF line ends', () => {
    expect(buildUrlCsv([{ source: 'Ahrefs', sourceIssue: '404 page', url: 'https://example.com/a', note: '' }]))
      .toBe('Source,Source issue,URL,Note\r\n"Ahrefs","404 page","https://example.com/a",""\r\n')
  })
  it('writes only the header for no lines', () => {
    expect(buildUrlCsv([])).toBe('Source,Source issue,URL,Note\r\n')
  })
  it('doubles quotes and keeps commas and newlines inside the quoted cell', () => {
    const csv = buildUrlCsv([{ source: 'Screaming Frog', sourceIssue: 'Say "hi", then\nleave', url: '', note: '' }])
    expect(csv).toBe('Source,Source issue,URL,Note\r\n"Screaming Frog","Say ""hi"", then\nleave","",""\r\n')
  })
  it.each(['=', '+', '-', '@', '\t', '\r'])('prefixes a cell starting with %j so a sheet does not run it', (c) => {
    const csv = buildUrlCsv([{ source: 'Ahrefs', sourceIssue: `${c}SUM(A1)`, url: `${c}x`, note: '' }])
    expect(csv.split('\r\n')[1]).toBe(`"Ahrefs","'${c}SUM(A1)","'${c}x",""`)
  })
  it('leaves a cell with those characters later in the text alone', () => {
    expect(buildUrlCsv([{ source: 'Ahrefs', sourceIssue: 'a=b', url: 'https://example.com/?a=-1', note: '' }]).split('\r\n')[1])
      .toBe('"Ahrefs","a=b","https://example.com/?a=-1",""')
  })
})

const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v))
const RAW = enc({ projects: {}, issues: issuesFixture })

function deps(over: Partial<CollectDeps> = {}): CollectDeps {
  return {
    getRunRaw: vi.fn(async () => RAW),
    fetchAhrefsIssueUrls: vi.fn(async (_p: string, _d: string, id: string) => ({ urls: [`https://example.com/${id}`], truncated: false })),
    findSfIssueUrls: vi.fn(async () => ['https://example.com/sf-1']),
    ...over,
  }
}

const input = (detail: CollectInput['detail'], over: Partial<CollectInput> = {}): CollectInput => ({
  slug: 'acme', clientId: 'client-1',
  snapshot: { id: 'snap-1', snapshotDate: '2026-11-18', sfRunFolderId: 'run-folder-1' },
  ahrefsProjectId: '1234', detail, ...over,
})

const META = 'Meta description tag missing or empty'

describe('collectIssueUrls', () => {
  afterEach(() => vi.restoreAllMocks())

  it('fetches each id of an Ahrefs indexable pair once, dedupes URLs, and uses the snapshot date', async () => {
    const d = deps({
      fetchAhrefsIssueUrls: vi.fn(async (_p: string, _d: string, id: string) => ({
        urls: id === 'a2' ? ['https://example.com/1', 'https://example.com/2'] : ['https://example.com/2', 'https://example.com/3'],
        truncated: false,
      })),
    })
    const lines = await collectIssueUrls(d, input([
      { source: 'ahrefs', nativeName: META, urlCount: 2 },
      { source: 'ahrefs', nativeName: `${META} (not indexable)`, urlCount: 2 },
    ]))
    expect(d.getRunRaw).toHaveBeenCalledWith('client-1', 'snap-1', 'ahrefs')
    expect(d.getRunRaw).toHaveBeenCalledTimes(1)
    expect(vi.mocked(d.fetchAhrefsIssueUrls).mock.calls).toEqual([['1234', '2026-11-18', 'a2', undefined], ['1234', '2026-11-18', 'a3', undefined]])
    expect(lines).toEqual(['1', '2', '3'].map((n) => ({ source: 'Ahrefs', sourceIssue: META, url: `https://example.com/${n}`, note: '' })))
  })

  it('an Ahrefs id that failed part way keeps the URLs it read, then adds the failed note', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const d = deps({
      fetchAhrefsIssueUrls: vi.fn(async () => ({ urls: ['https://example.com/1', 'https://example.com/2'], truncated: false, failed: true })),
    })
    const lines = await collectIssueUrls(d, input([{ source: 'ahrefs', nativeName: META, urlCount: 2 }]))
    expect(lines).toEqual([
      { source: 'Ahrefs', sourceIssue: META, url: 'https://example.com/1', note: '' },
      { source: 'Ahrefs', sourceIssue: META, url: 'https://example.com/2', note: '' },
      { source: 'Ahrefs', sourceIssue: META, url: '', note: AHREFS_FAILED_NOTE },
    ])
    expect(err).toHaveBeenCalledWith('[tech-audit] acme snap-1 ahrefs urls failed')
  })

  it('fetches only the half of an Ahrefs pair that is in this row (the issue map can put the not-indexable half in another row)', async () => {
    const indexable = deps()
    await collectIssueUrls(indexable, input([{ source: 'ahrefs', nativeName: META, urlCount: 2 }]))
    expect(vi.mocked(indexable.fetchAhrefsIssueUrls).mock.calls.map((c) => c[2])).toEqual(['a2'])

    const notIndexable = deps()
    await collectIssueUrls(notIndexable, input([{ source: 'ahrefs', nativeName: `${META} (not indexable)`, urlCount: 2 }]))
    expect(vi.mocked(notIndexable.fetchAhrefsIssueUrls).mock.calls.map((c) => c[2])).toEqual(['a3'])
  })

  it('adds one truncation line when an id stopped at the page cap', async () => {
    const d = deps({ fetchAhrefsIssueUrls: vi.fn(async () => ({ urls: ['https://example.com/1'], truncated: true })) })
    const lines = await collectIssueUrls(d, input([
      { source: 'ahrefs', nativeName: META, urlCount: 2 },
      { source: 'ahrefs', nativeName: `${META} (not indexable)`, urlCount: 2 },
    ]))
    expect(lines).toEqual([
      { source: 'Ahrefs', sourceIssue: META, url: 'https://example.com/1', note: '' },
      { source: 'Ahrefs', sourceIssue: META, url: '', note: AHREFS_TRUNCATED_NOTE },
    ])
    expect(AHREFS_TRUNCATED_NOTE).toBe('Stopped at 10,000 URLs')
  })

  it('an Ahrefs failure on one id keeps the other id\'s URLs, adds a note, and still exports Screaming Frog', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const d = deps({
      fetchAhrefsIssueUrls: vi.fn(async (_p: string, _d: string, id: string) => {
        if (id === 'a3') throw new Error('Ahrefs 503')
        return { urls: ['https://example.com/1'], truncated: false }
      }),
    })
    const lines = await collectIssueUrls(d, input([
      { source: 'ahrefs', nativeName: META, urlCount: 2 },
      { source: 'ahrefs', nativeName: `${META} (not indexable)`, urlCount: 2 },
      { source: 'sf', nativeName: 'Meta Description: Missing', urlCount: 1 },
    ]))
    expect(lines).toEqual([
      { source: 'Ahrefs', sourceIssue: META, url: 'https://example.com/1', note: '' },
      { source: 'Ahrefs', sourceIssue: META, url: '', note: AHREFS_FAILED_NOTE },
      { source: 'Screaming Frog', sourceIssue: 'Meta Description: Missing', url: 'https://example.com/sf-1', note: '' },
    ])
    expect(AHREFS_FAILED_NOTE).toBe('Ahrefs request failed')
    expect(err).toHaveBeenCalledWith('[tech-audit] acme snap-1 ahrefs urls failed')
  })

  it('no stored Ahrefs raw (no run, or a failed run) gives a note and fetches nothing', async () => {
    const d = deps({ getRunRaw: vi.fn(async () => null) })
    const lines = await collectIssueUrls(d, input([{ source: 'ahrefs', nativeName: '404 page', urlCount: 1 }]))
    expect(lines).toEqual([{ source: 'Ahrefs', sourceIssue: '404 page', url: '', note: AHREFS_NO_RAW_NOTE }])
    expect(d.fetchAhrefsIssueUrls).not.toHaveBeenCalled()
  })

  it.each([
    ['raw without issue_id', enc({ projects: {}, issues: { issues: [{ name: '404 page', crawled: 3 }] } })],
    ['raw with only projects', enc({ projects: {} })],
    ['raw that is not JSON', new TextEncoder().encode('{not json')],
  ])('%s gives a note and fetches nothing', async (_label, raw) => {
    const d = deps({ getRunRaw: vi.fn(async () => raw) })
    const lines = await collectIssueUrls(d, input([{ source: 'ahrefs', nativeName: '404 page', urlCount: 1 }]))
    expect(lines).toEqual([{ source: 'Ahrefs', sourceIssue: '404 page', url: '', note: AHREFS_NO_ISSUE_NOTE }])
    expect(d.fetchAhrefsIssueUrls).not.toHaveBeenCalled()
  })

  it('a client with no Ahrefs project gives a note and reads nothing', async () => {
    const d = deps()
    const lines = await collectIssueUrls(d, input([{ source: 'ahrefs', nativeName: '404 page', urlCount: 1 }], { ahrefsProjectId: null }))
    expect(lines).toEqual([{ source: 'Ahrefs', sourceIssue: '404 page', url: '', note: AHREFS_NO_PROJECT_NOTE }])
    expect(d.getRunRaw).not.toHaveBeenCalled()
  })

  it('a raw read that throws gives the failed note and keeps the other sources', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const d = deps({ getRunRaw: vi.fn(async () => { throw new Error('db down') }) })
    const lines = await collectIssueUrls(d, input([
      { source: 'ahrefs', nativeName: '404 page', urlCount: 1 },
      { source: 'gsc_indexing', nativeName: 'Not found (404)', urlCount: 1 },
    ]))
    expect(lines).toEqual([
      { source: 'Ahrefs', sourceIssue: '404 page', url: '', note: AHREFS_FAILED_NOTE },
      { source: 'Search Console', sourceIssue: 'Not found (404)', url: '', note: GSC_NOTE },
    ])
  })

  it('Screaming Frog: no matching file gives the turn-it-on note', async () => {
    const d = deps({ findSfIssueUrls: vi.fn(async () => null) })
    const lines = await collectIssueUrls(d, input([{ source: 'sf', nativeName: 'H1: Missing', urlCount: 1 }]))
    expect(d.findSfIssueUrls).toHaveBeenCalledWith('run-folder-1', 'H1: Missing')
    expect(lines).toEqual([{ source: 'Screaming Frog', sourceIssue: 'H1: Missing', url: '', note: SF_NOT_FOUND_NOTE }])
    expect(SF_NOT_FOUND_NOTE).toBe('No page list saved for this crawl. Turn on Bulk Export > Issues > All in the scheduled crawl\'s export settings.')
  })

  it('Screaming Frog: a snapshot with no run folder gives the same note without reading Drive', async () => {
    const d = deps()
    const lines = await collectIssueUrls(d, input(
      [{ source: 'sf', nativeName: 'H1: Missing', urlCount: 1 }],
      { snapshot: { id: 'snap-1', snapshotDate: '2026-11-18', sfRunFolderId: null } },
    ))
    expect(lines).toEqual([{ source: 'Screaming Frog', sourceIssue: 'H1: Missing', url: '', note: SF_NOT_FOUND_NOTE }])
    expect(d.findSfIssueUrls).not.toHaveBeenCalled()
  })

  it('Screaming Frog: a Drive failure gives a note and logs without the error text', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const d = deps({ findSfIssueUrls: vi.fn(async () => { throw new Error('Drive 403') }) })
    const lines = await collectIssueUrls(d, input([{ source: 'sf', nativeName: 'H1: Missing', urlCount: 1 }]))
    expect(lines).toEqual([{ source: 'Screaming Frog', sourceIssue: 'H1: Missing', url: '', note: SF_FAILED_NOTE }])
    expect(err).toHaveBeenCalledWith('[tech-audit] acme snap-1 sf urls failed')
  })

  it('Screaming Frog: a matching file with no addresses gives the empty-list note', async () => {
    const d = deps({ findSfIssueUrls: vi.fn(async () => []) })
    expect(await collectIssueUrls(d, input([{ source: 'sf', nativeName: 'H1: Missing', urlCount: 1 }]))).toEqual([
      { source: 'Screaming Frog', sourceIssue: 'H1: Missing', url: '', note: SF_EMPTY_NOTE },
    ])
    expect(SF_EMPTY_NOTE).toBe("Screaming Frog's page list for this issue is empty")
  })

  it('Search Console indexing and Core Web Vitals each get the page-list note', async () => {
    const lines = await collectIssueUrls(deps(), input([
      { source: 'gsc_indexing', nativeName: 'Not found (404)', urlCount: 3 },
      { source: 'gsc_cwv', nativeName: 'LCP issue: longer than 4s (mobile)', urlCount: 2 },
    ]))
    expect(lines).toEqual([
      { source: 'Search Console', sourceIssue: 'Not found (404)', url: '', note: GSC_NOTE },
      { source: 'Search Console', sourceIssue: 'LCP issue: longer than 4s (mobile)', url: '', note: GSC_NOTE },
    ])
    expect(GSC_NOTE).toBe('Search Console doesn\'t share its page list. Export it from the Search Console report.')
  })

  describe('time budget', () => {
    it('a deadline already past fetches no Ahrefs page, adds one stopped line, and still exports Screaming Frog', async () => {
      const d = deps()
      const lines = await collectIssueUrls(d, input([
        { source: 'ahrefs', nativeName: META, urlCount: 2 },
        { source: 'ahrefs', nativeName: `${META} (not indexable)`, urlCount: 2 },
        { source: 'ahrefs', nativeName: 'Redirect chain', urlCount: 1 },
        { source: 'sf', nativeName: 'H1: Missing', urlCount: 1 },
      ], { deadlineMs: Date.now() - 1 }))
      expect(d.fetchAhrefsIssueUrls).not.toHaveBeenCalled()
      expect(lines.filter((l) => l.source === 'Ahrefs')).toEqual([
        { source: 'Ahrefs', sourceIssue: META, url: '', note: AHREFS_STOPPED_NOTE },
      ])
      expect(lines.filter((l) => l.source === 'Screaming Frog')).toEqual([
        { source: 'Screaming Frog', sourceIssue: 'H1: Missing', url: 'https://example.com/sf-1', note: '' },
      ])
      expect(AHREFS_STOPPED_NOTE).toBe('Stopped early: Ahrefs was slow. Try again.')
    })

    it('stops between ids when the clock passes the deadline, keeping the URLs already collected', async () => {
      let now = 1_000
      vi.spyOn(Date, 'now').mockImplementation(() => now)
      const d = deps({
        fetchAhrefsIssueUrls: vi.fn(async (_p: string, _d: string, id: string) => {
          now += 100 // each request takes 100 ms; the budget allows one
          return { urls: [`https://example.com/${id}`], truncated: false }
        }),
      })
      const lines = await collectIssueUrls(d, input([
        { source: 'ahrefs', nativeName: META, urlCount: 2 },
        { source: 'ahrefs', nativeName: `${META} (not indexable)`, urlCount: 2 },
      ], { deadlineMs: 1_050 }))
      expect(d.fetchAhrefsIssueUrls).toHaveBeenCalledTimes(1)
      expect(lines).toEqual([
        { source: 'Ahrefs', sourceIssue: META, url: 'https://example.com/a2', note: '' },
        { source: 'Ahrefs', sourceIssue: META, url: '', note: AHREFS_STOPPED_NOTE },
      ])
    })

    it('passes the deadline into each Ahrefs fetch and stops when a fetch ran out of time mid-paging', async () => {
      const d = deps({
        fetchAhrefsIssueUrls: vi.fn(async (_p: string, _d: string, id: string) => ({ urls: [`https://example.com/${id}`], truncated: false, stopped: true })),
      })
      const deadlineMs = Date.now() + 60_000
      const lines = await collectIssueUrls(d, input([
        { source: 'ahrefs', nativeName: META, urlCount: 2 },
        { source: 'ahrefs', nativeName: `${META} (not indexable)`, urlCount: 2 },
        { source: 'ahrefs', nativeName: '404 page', urlCount: 1 },
      ], { deadlineMs }))
      expect(vi.mocked(d.fetchAhrefsIssueUrls).mock.calls).toEqual([['1234', '2026-11-18', 'a2', deadlineMs]])
      expect(lines).toEqual([
        { source: 'Ahrefs', sourceIssue: META, url: 'https://example.com/a2', note: '' },
        { source: 'Ahrefs', sourceIssue: META, url: '', note: AHREFS_STOPPED_NOTE },
      ])
    })

    it('without a deadline nothing is cut short', async () => {
      const d = deps()
      await collectIssueUrls(d, input([{ source: 'ahrefs', nativeName: META, urlCount: 2 }]))
      expect(d.fetchAhrefsIssueUrls).toHaveBeenCalled()
    })
  })
})
