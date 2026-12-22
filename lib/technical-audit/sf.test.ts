import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./google', () => ({ googleToken: vi.fn(async () => 'tok-secret') }))

import { fetchIssuesOverview, findSfIssueUrls, listSfRuns, parseRunFolderName, parseSfIssuesOverview, sfIssueFileStem } from './sf'
import { googleToken } from './google'

const fixture = readFileSync(join(__dirname, '__fixtures__', 'sf-issues-overview.csv'), 'utf-8')

describe('parseRunFolderName', () => {
  it('extracts the date from a run folder name', () => {
    expect(parseRunFolderName('2026-11-01_030106')).toBe('2026-11-01')
  })
  it('returns null for anything else', () => {
    expect(parseRunFolderName('Renaissance')).toBeNull()
    expect(parseRunFolderName('2026-11-01')).toBeNull()
    expect(parseRunFolderName('2026-13-45_030106')).toBeNull()
  })
  it('rejects impossible calendar dates', () => {
    expect(parseRunFolderName('2026-02-31_030106')).toBeNull()
    expect(parseRunFolderName('2026-04-31_030106')).toBeNull()
    expect(parseRunFolderName('2025-02-29_030106')).toBeNull()
    expect(parseRunFolderName('2028-02-29_030106')).toBe('2028-02-29')
  })
})

describe('parseSfIssuesOverview', () => {
  it('counts issue types and sums URLs per bucket', () => {
    const r = parseSfIssuesOverview(fixture, '2026-11-01')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.crawlDate).toBe('2026-11-01')
    expect(r.value.issueTypes).toEqual({ issue: 2, warning: 2, opportunity: 2 })
    expect(r.value.urls).toEqual({ issue: 17, warning: 1078, opportunity: 96 })
    expect(r.value.issues).toHaveLength(6)
    expect(r.value.issues[0]).toEqual({ source: 'sf', nativeName: 'Page Titles: Missing', nativeSeverity: 'High', urlCount: 12 })
  })
  it('refuses a file missing Issue Priority', () => {
    const csv = 'Issue Name,Issue Type,URLs\nX,Issue,3\n'
    expect(parseSfIssuesOverview(csv, '2026-11-01')).toEqual({ ok: false, reason: "Missing column 'Issue Priority'" })
  })
  it('refuses an Internal: All export', () => {
    const r = parseSfIssuesOverview('Address,Content Type,Status Code,Status\nhttps://a.com/,text/html,200,OK\n', '2026-11-01')
    expect(r.ok).toBe(false)
  })
  it('tolerates a BOM, blank rows and CRLF', () => {
    const csv = '﻿Issue Name,Issue Type,Issue Priority,URLs\r\n\r\nA,Issue,High,3\r\n,,,\r\nB,Warning,Low,4\r\n'
    const r = parseSfIssuesOverview(csv, '2026-11-01')
    expect(r.ok && r.value.urls).toEqual({ issue: 3, warning: 4, opportunity: 0 })
  })
  it('refuses a non-numeric URLs cell without echoing it', () => {
    const r = parseSfIssuesOverview('Issue Name,Issue Type,Issue Priority,URLs\nA,Issue,High,SECRET-VALUE\n', '2026-11-01')
    expect(r).toEqual({ ok: false, reason: "Non-numeric value in column 'URLs'" })
  })
  it('refuses a file where no row has a recognised Issue Type', () => {
    const r = parseSfIssuesOverview('Issue Name,Issue Type,Issue Priority,URLs\nA,Problème,High,3\nB,Avertissement,Low,2\n', '2026-11-01')
    expect(r).toEqual({ ok: false, reason: "No recognised 'Issue Type' values" })
  })
  it('skips rows with an unknown Issue Type', () => {
    const r = parseSfIssuesOverview('Issue Name,Issue Type,Issue Priority,URLs\nA,Info,High,3\nB,Issue,High,2\n', '2026-11-01')
    expect(r.ok && r.value.issues).toHaveLength(1)
  })
})

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('Drive calls', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('listSfRuns paginates, keeps the latest folder per date, newest first', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonRes({ files: [{ id: 'a', name: '2026-05-22_010000' }, { id: 'b', name: 'junk' }], nextPageToken: 'p2' }))
      .mockResolvedValueOnce(jsonRes({ files: [{ id: 'c', name: '2026-05-22_090000' }, { id: 'd', name: '2026-11-01_030106' }] }))
    vi.stubGlobal('fetch', fetchMock)
    const runs = await listSfRuns('folder1')
    expect(runs).toEqual([{ date: '2026-11-01', folderId: 'd' }, { date: '2026-05-22', folderId: 'c' }])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const u1 = new URL(fetchMock.mock.calls[0][0] as string)
    expect(u1.searchParams.get('supportsAllDrives')).toBe('true')
    expect(u1.searchParams.get('includeItemsFromAllDrives')).toBe('true')
    expect(u1.searchParams.get('pageSize')).toBe('1000')
    expect(new URL(fetchMock.mock.calls[1][0] as string).searchParams.get('pageToken')).toBe('p2')
  })

  it('a Google auth failure surfaces as a fixed message, never its raw text', async () => {
    vi.mocked(googleToken).mockRejectedValueOnce(new SyntaxError('Unexpected token } in JSON at position 1: "private_key": "-----BEGIN'))
    vi.stubGlobal('fetch', vi.fn())
    const err = await listSfRuns('f1').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toBe('Google auth error')
  })

  it('rejects a folder id that could break out of the query', async () => {
    vi.stubGlobal('fetch', vi.fn())
    await expect(listSfRuns("x' or '1'='1")).rejects.toThrow('Invalid folder id')
  })

  it('throws a body-free error on non-2xx', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('leaky body tok-secret', { status: 403 })))
    await expect(listSfRuns('f1')).rejects.toThrow(/^Drive 403$/)
  })

  it('throws on a non-JSON 200', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 200 })))
    await expect(listSfRuns('f1')).rejects.toThrow('Drive invalid response')
  })

  it('aborts a hung request after 15s', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_res, rej) => {
      init.signal?.addEventListener('abort', () => rej(new Error('aborted')))
    })))
    const p = listSfRuns('f1')
    const assertion = expect(p).rejects.toThrow('Drive timeout')
    await vi.advanceTimersByTimeAsync(15_001)
    await assertion
  })

  it('aborts when headers arrive but the body never finishes', async () => {
    vi.useFakeTimers()
    const stalled = new ReadableStream<Uint8Array>({ pull: () => new Promise(() => undefined) })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stalled, { status: 200 })))
    const assertion = expect(listSfRuns('f1')).rejects.toThrow('Drive timeout')
    await vi.advanceTimersByTimeAsync(15_001)
    await assertion
  })

  const filesThenDownload = (download: Response) => vi.fn()
    .mockResolvedValueOnce(jsonRes({ files: [{ id: 'y', name: 'issues_overview.csv' }] }))
    .mockResolvedValueOnce(download)

  it('rejects early when content-length exceeds the cap', async () => {
    const big = new Response('x', { status: 200, headers: { 'content-length': String(21 * 1024 * 1024) } })
    vi.stubGlobal('fetch', filesThenDownload(big))
    await expect(fetchIssuesOverview('run1')).rejects.toThrow('Drive file too large')
  })

  it('aborts a stream that exceeds the cap with no content-length', async () => {
    let pulled = 0
    const chunk = new Uint8Array(5 * 1024 * 1024)
    const stream = new ReadableStream<Uint8Array>({ pull(c) { pulled++; c.enqueue(chunk) } })
    vi.stubGlobal('fetch', filesThenDownload(new Response(stream, { status: 200 })))
    await expect(fetchIssuesOverview('run1')).rejects.toThrow('Drive file too large')
    expect(pulled).toBeLessThan(10)
  })

  it('fetchIssuesOverview returns null when no matching file', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonRes({ files: [{ id: 'x', name: 'internal_all.csv' }] })))
    expect(await fetchIssuesOverview('run1')).toBeNull()
  })

  it('fetchIssuesOverview downloads the matching file bytes', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonRes({ files: [{ id: 'x', name: 'internal_all.csv' }, { id: 'y', name: 'Issues_Overview.CSV' }] }))
      .mockResolvedValueOnce(new Response('a,b', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const r = await fetchIssuesOverview('run1')
    expect(r && new TextDecoder().decode(r.bytes)).toBe('a,b')
    const u = new URL(fetchMock.mock.calls[1][0] as string)
    expect(u.pathname).toContain('/files/y')
    expect(u.searchParams.get('alt')).toBe('media')
  })
})

describe('sfIssueFileStem', () => {
  it.each([
    ['Response Codes: Internal Client Error (4xx)', 'response_codes_internal_client_error_4xx'],
    ['H1: Missing', 'h1_missing'],
    ['  --Page Titles: Over 60 Characters--  ', 'page_titles_over_60_characters'],
    ['response_codes_internal_client_error_(4xx)', 'response_codes_internal_client_error_4xx'],
    ['', ''],
  ])('%j -> %j', (name, stem) => {
    expect(sfIssueFileStem(name)).toBe(stem)
  })
})

describe('findSfIssueUrls', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  const FOLDER = 'application/vnd.google-apps.folder'
  type Tree = Record<string, { files?: { id: string; name: string }[]; folders?: { id: string; name: string }[] }>
  /** A fake Drive: answers listings from `tree` (by parent id and folder/non-folder query) and downloads from `bodies`. */
  const drive = (tree: Tree, bodies: Record<string, string>) => vi.fn(async (url: string) => {
    const u = new URL(url)
    if (u.searchParams.get('alt') === 'media') {
      const id = decodeURIComponent(u.pathname.split('/').pop() ?? '')
      return new Response(bodies[id] ?? '', { status: bodies[id] === undefined ? 404 : 200 })
    }
    const q = u.searchParams.get('q') ?? ''
    const parent = /^'([^']+)' in parents/.exec(q)?.[1] ?? ''
    const node = tree[parent] ?? {}
    const wantFolders = q.includes(`mimeType='${FOLDER}'`)
    return jsonRes({ files: wantFolders ? node.folders ?? [] : node.files ?? [] })
  })
  const CSV = 'Address,Status Code\nhttps://example.com/a,404\n"https://example.com/b?x=1,2",404\n\nhttps://example.com/a,404\n'

  it('reads the Address column of the top-level file whose name matches the issue', async () => {
    const fetchMock = drive(
      { run1: { files: [
        { id: 'ov', name: 'issues_overview_report.csv' },
        { id: 'other', name: 'h1_missing.csv' },
        { id: 'hit', name: 'response_codes_internal_client_error_(4xx).csv' },
      ] } },
      { hit: CSV },
    )
    vi.stubGlobal('fetch', fetchMock)
    expect(await findSfIssueUrls('run1', 'Response Codes: Internal Client Error (4xx)'))
      .toEqual(['https://example.com/a', 'https://example.com/b?x=1,2'])
  })

  it('looks one level down in subfolders, matching the extension case-insensitively', async () => {
    vi.stubGlobal('fetch', drive(
      {
        run1: { files: [{ id: 'ov', name: 'issues_overview_report.csv' }], folders: [{ id: 'sub1', name: 'issues_reports' }] },
        sub1: { files: [{ id: 'hit', name: 'H1_Missing.CSV' }] },
      },
      { hit: 'Address\nhttps://example.com/h\n' },
    ))
    expect(await findSfIssueUrls('run1', 'H1: Missing')).toEqual(['https://example.com/h'])
  })

  it('finds the header row below a title line', async () => {
    vi.stubGlobal('fetch', drive(
      { run1: { files: [{ id: 'hit', name: 'h1_missing.csv' }] } },
      { hit: '\uFEFF"H1: Missing"\nAddress,Indexability\nhttps://example.com/t,Indexable\n' },
    ))
    expect(await findSfIssueUrls('run1', 'H1: Missing')).toEqual(['https://example.com/t'])
  })

  it('returns null when no file matches, never matching the issues overview', async () => {
    vi.stubGlobal('fetch', drive(
      {
        run1: { files: [{ id: 'ov', name: 'issues_overview_report.csv' }, { id: 'x', name: 'h1_missing.xlsx' }], folders: [{ id: 'sub1', name: 'a' }] },
        sub1: { files: [{ id: 'y', name: 'h1_missing_extra.csv' }] },
      },
      {},
    ))
    expect(await findSfIssueUrls('run1', 'H1: Missing')).toBeNull()
    expect(await findSfIssueUrls('run1', 'Issues Overview Report')).toBeNull()
  })

  it('returns null for an issue name with no letters or digits', async () => {
    const fetchMock = drive({ run1: { files: [{ id: 'x', name: '_.csv' }] } }, {})
    vi.stubGlobal('fetch', fetchMock)
    expect(await findSfIssueUrls('run1', '---')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('throws a fixed message when the file has no Address column', async () => {
    vi.stubGlobal('fetch', drive({ run1: { files: [{ id: 'hit', name: 'h1_missing.csv' }] } }, { hit: 'URL\nhttps://example.com/a\n' }))
    await expect(findSfIssueUrls('run1', 'H1: Missing')).rejects.toThrow(/^Missing column 'Address'$/)
  })

  it('rejects a folder id that could break out of the query', async () => {
    vi.stubGlobal('fetch', vi.fn())
    await expect(findSfIssueUrls("x' or '1'='1", 'H1: Missing')).rejects.toThrow('Invalid folder id')
  })
})
