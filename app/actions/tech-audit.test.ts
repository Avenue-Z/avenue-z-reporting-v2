// @vitest-environment node
// The Technical Audit staff actions. The session, client lookup, store, row-key lookup and GSC parsers are replaced;
// what is checked is who may act, which client's snapshot is touched, and what is written. The same actions run
// against a real database in tech-audit.pglite.test.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/technical-audit/store', () => ({
  getSnapshotBundle: vi.fn(), getRunRaw: vi.fn(), completeRun: vi.fn(), setSnapshotStatus: vi.fn(), setOverride: vi.fn(), setHidden: vi.fn(),
}))
vi.mock('@/lib/technical-audit/view', () => ({ rowOverrideKeys: vi.fn(), rowExportContext: vi.fn() }))
vi.mock('@/lib/technical-audit/url-export', () => ({ collectIssueUrls: vi.fn(), buildUrlCsv: vi.fn() }))
vi.mock('@/lib/technical-audit/ahrefs', () => ({ fetchAhrefsIssueUrls: vi.fn() }))
vi.mock('@/lib/technical-audit/sf', () => ({ findSfIssueUrls: vi.fn() }))
vi.mock('@/lib/technical-audit/gsc-export', () => ({
  MAX_GSC_BYTES: 2_097_152, parseGscPageIndexing: vi.fn(), parseGscCwv: vi.fn(),
}))

import { auth } from '@/auth'
import { revalidatePath } from 'next/cache'
import { getClientBySlug } from '@/lib/db/queries'
import { completeRun, getSnapshotBundle, setHidden, setOverride, setSnapshotStatus } from '@/lib/technical-audit/store'
import { parseGscCwv, parseGscPageIndexing } from '@/lib/technical-audit/gsc-export'
import { rowExportContext, rowOverrideKeys } from '@/lib/technical-audit/view'
import { buildUrlCsv, collectIssueUrls } from '@/lib/technical-audit/url-export'
import { exportIssueUrls, publishSnapshot, setIssueHidden, setIssueOverride, unpublishSnapshot, uploadGscExport } from './tech-audit'

const SNAP = '3f0c2a52-7a53-4a55-9c1e-1b1f2f3a4b5c'
const ROW_CHANGED = 'This row has changed. Reload the page and try again.'
const FILE_NAME = 'private-file-name.xlsx'
const as = (email: string | null, role = 'INTERNAL_ANALYST') =>
  (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(email ? { user: { email, role } } : null)

function form(over: Record<string, string | File | undefined> = {}, bytes = new Uint8Array([1, 2, 3])) {
  const f = new FormData()
  const fields = {
    clientSlug: 'a-client', snapshotId: SNAP, slot: 'gsc_indexing',
    file: new File([bytes], FILE_NAME), ...over,
  }
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) f.set(k, v)
  return f
}

let warn: ReturnType<typeof vi.spyOn>
let info: ReturnType<typeof vi.spyOn>
let error: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-25T15:00:00Z'))
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  info = vi.spyOn(console, 'info').mockImplementation(() => {})
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
  as('writer@avenuez.com')
  vi.mocked(getClientBySlug).mockResolvedValue({ id: 'client-1', slug: 'a-client' } as never)
  vi.mocked(getSnapshotBundle).mockResolvedValue({ snapshot: { id: SNAP, snapshotDate: '2026-11-01' } } as never)
  vi.mocked(parseGscPageIndexing).mockReturnValue({
    ok: true, value: { exportDate: '2026-11-21', indexed: 1080, notIndexed: 934, issues: [] },
  })
  vi.mocked(rowOverrideKeys).mockResolvedValue({ hideKeys: ['foo', 'sf:Foo', 'ahrefs:Foo'], overrideKey: 'sf:Foo' })
})
afterEach(() => { vi.useRealTimers(); warn.mockRestore(); info.mockRestore(); error.mockRestore() })

const logged = () => JSON.stringify([...warn.mock.calls, ...info.mock.calls, ...error.mock.calls])

describe('non-staff is refused', () => {
  test.each<[string, string | null, string | undefined]>([
    ['no session', null, undefined],
    ['a non-Avenue Z email', 'someone@example.com', 'INTERNAL_ADMIN'],
    ['a client role with an @avenuez.com email', 'writer@avenuez.com', 'CLIENT_ADMIN'],
    ['a client viewer with an @avenuez.com email', 'writer@avenuez.com', 'CLIENT_VIEWER'],
    ['no role', 'writer@avenuez.com', ''],
  ])('every action refuses %s and touches nothing', async (_n, email, role) => {
    as(email, role)
    const results = [
      await uploadGscExport(form()),
      await publishSnapshot({ clientSlug: 'a-client', snapshotId: SNAP }),
      await unpublishSnapshot({ clientSlug: 'a-client', snapshotId: SNAP }),
      await setIssueOverride({ clientSlug: 'a-client', snapshotId: SNAP, issueKey: 'k', note: 'n' }),
      await setIssueHidden({ clientSlug: 'a-client', snapshotId: SNAP, issueKey: 'k', hidden: true }),
    ]
    for (const r of results) expect(r).toEqual({ ok: false, error: 'forbidden' })
    expect(getClientBySlug).not.toHaveBeenCalled()
    expect(completeRun).not.toHaveBeenCalled()
    expect(setSnapshotStatus).not.toHaveBeenCalled()
    expect(setOverride).not.toHaveBeenCalled()
    expect(setHidden).not.toHaveBeenCalled()
    expect(rowOverrideKeys).not.toHaveBeenCalled()
  })
})

describe('uploadGscExport', () => {
  test('stores the parsed indexing export, the export date, and revalidates both report routes', async () => {
    expect(await uploadGscExport(form())).toEqual({ ok: true })
    expect(completeRun).toHaveBeenCalledWith('client-1', SNAP, 'gsc_indexing', new Uint8Array([1, 2, 3]), {
      metrics: { gscIndexed: 1080, gscNotIndexed: 934 }, issues: [], snapshot: { gscExportDate: '2026-11-21' },
    }, { uploadedBy: 'writer@avenuez.com' })
    expect(revalidatePath).toHaveBeenCalledWith('/dashboard/[clientSlug]/reports', 'page')
    expect(revalidatePath).toHaveBeenCalledWith('/portal/[clientSlug]/reports', 'page')
  })

  test('a CWV slot parses with its device and writes only that device columns; date falls back to today', async () => {
    const issues = [{ source: 'gsc_cwv' as const, nativeName: 'CLS', nativeSeverity: 'Poor', urlCount: 8, device: 'desktop' as const }]
    vi.mocked(parseGscCwv).mockReturnValue({
      ok: true, value: { exportDate: null, device: 'desktop', poor: 0, ni: 8, good: 164, issues },
    })
    expect(await uploadGscExport(form({ slot: 'gsc_cwv_desktop' }))).toEqual({ ok: true })
    expect(parseGscCwv).toHaveBeenCalledWith(expect.any(Uint8Array), 'desktop')
    expect(completeRun).toHaveBeenCalledWith('client-1', SNAP, 'gsc_cwv_desktop', expect.any(Uint8Array), {
      metrics: { cwvDesktopPoor: 0, cwvDesktopNi: 8, cwvDesktopGood: 164 }, issues, snapshot: { gscExportDate: '2026-11-25' },
    }, { uploadedBy: 'writer@avenuez.com' })
  })

  test('a mobile slot writes the mobile columns', async () => {
    vi.mocked(parseGscCwv).mockReturnValue({
      ok: true, value: { exportDate: '2026-11-21', device: 'mobile', poor: 1, ni: 2, good: 3, issues: [] },
    })
    await uploadGscExport(form({ slot: 'gsc_cwv_mobile' }))
    expect(vi.mocked(completeRun).mock.calls[0][4].metrics).toEqual({ cwvMobilePoor: 1, cwvMobileNi: 2, cwvMobileGood: 3 })
  })

  test('a snapshot from another client is refused and nothing is parsed or written', async () => {
    vi.mocked(getSnapshotBundle).mockResolvedValue(null)
    expect(await uploadGscExport(form())).toEqual({ ok: false, error: 'snapshot not found' })
    expect(getSnapshotBundle).toHaveBeenCalledWith('client-1', SNAP)
    expect(parseGscPageIndexing).not.toHaveBeenCalled()
    expect(completeRun).not.toHaveBeenCalled()
  })

  test('a wrong-report upload returns the parser reason and writes nothing', async () => {
    const reason = 'This is the Core Web Vitals mobile export; upload it in the mobile slot.'
    vi.mocked(parseGscCwv).mockReturnValue({ ok: false, reason })
    expect(await uploadGscExport(form({ slot: 'gsc_cwv_desktop' }))).toEqual({ ok: false, error: reason })
    expect(completeRun).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  test('an oversize file is refused before it is read or parsed', async () => {
    const big = new File([new Uint8Array(2_097_153)], FILE_NAME)
    const spy = vi.spyOn(big, 'arrayBuffer')
    expect(await uploadGscExport(form({ file: big }))).toEqual({ ok: false, error: 'The file is larger than 2 MB.' })
    expect(spy).not.toHaveBeenCalled()
    expect(parseGscPageIndexing).not.toHaveBeenCalled()
    expect(completeRun).not.toHaveBeenCalled()
  })

  test.each([
    ['a missing file', { file: undefined }],
    ['an empty file', { file: new File([], FILE_NAME) }],
    ['a file sent as text', { file: 'not a file' }],
    ['an unknown slot', { slot: 'sf' }],
    ['a missing slot', { slot: undefined }],
    ['a snapshot id that is not a uuid', { snapshotId: "x'; drop" }],
    ['a client slug sent as a file', { clientSlug: new File([], 'x') }],
  ])('%s is refused before any lookup', async (_n, over) => {
    const r = await uploadGscExport(form(over as Record<string, string | File | undefined>))
    expect(r.ok).toBe(false)
    expect(getSnapshotBundle).not.toHaveBeenCalled()
    expect(completeRun).not.toHaveBeenCalled()
  })

  test('an unknown client is refused', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue(null as never)
    expect(await uploadGscExport(form())).toEqual({ ok: false, error: 'client not found' })
    expect(getSnapshotBundle).not.toHaveBeenCalled()
  })

  test('a parser that throws is refused with a plain message', async () => {
    vi.mocked(parseGscPageIndexing).mockImplementation(() => { throw new Error(`boom ${FILE_NAME}`) })
    expect(await uploadGscExport(form())).toEqual({ ok: false, error: "This isn't a Search Console export the page can read." })
    expect(completeRun).not.toHaveBeenCalled()
    expect(logged()).not.toContain(FILE_NAME)
  })

  test('a failed store write is a plain message; the log has the slug, slot and no database text', async () => {
    vi.mocked(completeRun).mockRejectedValue(new Error('DETAIL: Failing row contains (secret-row)'))
    expect(await uploadGscExport(form())).toEqual({ ok: false, error: 'Could not save the upload. Try again.' })
    expect(revalidatePath).not.toHaveBeenCalled()
    expect(logged()).toContain('[tech-audit] a-client 2026-11-01 gsc_indexing')
    expect(logged()).not.toContain('secret-row')
    expect(logged()).not.toContain(FILE_NAME)
  })
})

describe('publish and unpublish', () => {
  test('publish sets the status and the publisher, then revalidates', async () => {
    expect(await publishSnapshot({ clientSlug: 'a-client', snapshotId: SNAP })).toEqual({ ok: true })
    expect(setSnapshotStatus).toHaveBeenCalledWith('client-1', SNAP, 'published', 'writer@avenuez.com')
    expect(revalidatePath).toHaveBeenCalledWith('/portal/[clientSlug]/reports', 'page')
  })
  test('unpublish sets draft', async () => {
    expect(await unpublishSnapshot({ clientSlug: 'a-client', snapshotId: SNAP })).toEqual({ ok: true })
    expect(setSnapshotStatus).toHaveBeenCalledWith('client-1', SNAP, 'draft', 'writer@avenuez.com')
  })
  test('a snapshot from another client (store throws Snapshot not found) is refused', async () => {
    vi.mocked(setSnapshotStatus).mockRejectedValue(new Error('Snapshot not found'))
    expect(await publishSnapshot({ clientSlug: 'a-client', snapshotId: SNAP })).toEqual({ ok: false, error: 'snapshot not found' })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
  test('another failure is a plain message with no database text', async () => {
    vi.mocked(setSnapshotStatus).mockRejectedValue(new Error('connection to secret-host failed'))
    expect(await publishSnapshot({ clientSlug: 'a-client', snapshotId: SNAP })).toEqual({ ok: false, error: 'Could not save. Try again.' })
    expect(logged()).not.toContain('secret-host')
  })
  test('a non-uuid id and an unknown client write nothing', async () => {
    expect((await publishSnapshot({ clientSlug: 'a-client', snapshotId: 'nope' })).ok).toBe(false)
    vi.mocked(getClientBySlug).mockResolvedValue(null as never)
    expect(await publishSnapshot({ clientSlug: 'zzz', snapshotId: SNAP })).toEqual({ ok: false, error: 'client not found' })
    expect(setSnapshotStatus).not.toHaveBeenCalled()
  })
})

describe('setIssueOverride', () => {
  const row = { clientSlug: 'a-client', snapshotId: SNAP, issueKey: 'foo' }
  test('writes to the server-built override key, looked up in the session client\'s snapshot; the note is trimmed', async () => {
    expect(await setIssueOverride({ ...row, note: '  fixed in Dec  ' })).toEqual({ ok: true })
    expect(rowOverrideKeys).toHaveBeenCalledWith('client-1', SNAP, 'foo')
    expect(setOverride).toHaveBeenCalledWith('client-1', 'sf:Foo', { note: 'fixed in Dec' }, 'writer@avenuez.com', ['foo', 'ahrefs:Foo'])
    expect(revalidatePath).toHaveBeenCalledWith('/dashboard/[clientSlug]/reports', 'page')
  })
  test('an empty or blank note clears it (null)', async () => {
    await setIssueOverride({ ...row, note: '   ' })
    expect(setOverride).toHaveBeenLastCalledWith('client-1', 'sf:Foo', { note: null }, 'writer@avenuez.com', ['foo', 'ahrefs:Foo'])
  })
  test('a note save or clear clears the notes under the row\'s other keys', async () => {
    await setIssueOverride({ ...row, note: ' hi ' })
    expect(setOverride).toHaveBeenLastCalledWith('client-1', 'sf:Foo', { note: 'hi' }, 'writer@avenuez.com', ['foo', 'ahrefs:Foo'])
    await setIssueOverride({ ...row, note: '' })
    expect(setOverride).toHaveBeenLastCalledWith('client-1', 'sf:Foo', { note: null }, 'writer@avenuez.com', ['foo', 'ahrefs:Foo'])
  })
  test('a hidden field is ignored: nothing is hidden through this action (setIssueHidden hides a row)', async () => {
    expect(await setIssueOverride({ ...row, hidden: true } as never)).toEqual({ ok: false, error: 'nothing to change' })
    expect(rowOverrideKeys).not.toHaveBeenCalled()
    expect(setOverride).not.toHaveBeenCalled()
    expect(await setIssueOverride({ ...row, hidden: true, note: 'n' } as never)).toEqual({ ok: true })
    expect(setOverride).toHaveBeenCalledWith('client-1', 'sf:Foo', { note: 'n' }, 'writer@avenuez.com', ['foo', 'ahrefs:Foo'])
    expect(setHidden).not.toHaveBeenCalled()
  })
  test('a note over 280 characters is refused; exactly 280 is kept', async () => {
    expect(await setIssueOverride({ ...row, note: 'x'.repeat(281) }))
      .toEqual({ ok: false, error: 'The note is longer than 280 characters.' })
    expect(setOverride).not.toHaveBeenCalled()
    expect((await setIssueOverride({ ...row, note: 'x'.repeat(280) })).ok).toBe(true)
  })
  test.each([
    ['an empty issue key', { issueKey: '' }],
    ['an issue key that is not a string', { issueKey: 5 }],
    ['a snapshot id that is not a uuid', { snapshotId: "x'; drop" }],
    ['a missing snapshot id', { snapshotId: undefined }],
    ['a note that is not a string', { note: 5 }],
    ['nothing to change', {}],
  ])('%s is refused before any lookup and writes nothing', async (_n, over) => {
    const r = await setIssueOverride({ ...row, ...over } as never)
    expect(r.ok).toBe(false)
    expect(rowOverrideKeys).not.toHaveBeenCalled()
    expect(setOverride).not.toHaveBeenCalled()
  })
  test('a long issue key is looked up, not refused (native names are unbounded)', async () => {
    await setIssueOverride({ ...row, issueKey: `sf:${'k'.repeat(2_500)}`, note: 'n' })
    expect(rowOverrideKeys).toHaveBeenCalledWith('client-1', SNAP, `sf:${'k'.repeat(2_500)}`)
  })
  test('no such row (or another client\'s snapshot) is refused and writes nothing', async () => {
    vi.mocked(rowOverrideKeys).mockResolvedValue(null)
    expect(await setIssueOverride({ ...row, note: 'n' })).toEqual({ ok: false, error: ROW_CHANGED })
    expect(setOverride).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })
  test('a null input is a result, not a throw', async () => {
    expect(await setIssueOverride(null as never)).toEqual({ ok: false, error: 'invalid request' })
    expect(await publishSnapshot(null as never)).toEqual({ ok: false, error: 'invalid request' })
  })
  test('a failed lookup or write is a plain message', async () => {
    vi.mocked(rowOverrideKeys).mockRejectedValueOnce(new Error('secret-host'))
    expect(await setIssueOverride({ ...row, note: 'n' })).toEqual({ ok: false, error: 'Could not save. Try again.' })
    expect(setOverride).not.toHaveBeenCalled()
    vi.mocked(setOverride).mockRejectedValue(new Error('secret-row'))
    expect(await setIssueOverride({ ...row, note: 'n' })).toEqual({ ok: false, error: 'Could not save. Try again.' })
    expect(logged()).not.toMatch(/secret-row|secret-host/)
  })
})

describe('setIssueHidden', () => {
  const ok = { clientSlug: 'a-client', snapshotId: SNAP, issueKey: 'foo', hidden: true }
  test('writes every server-built key in one call, scoped to the session client', async () => {
    expect(await setIssueHidden(ok)).toEqual({ ok: true })
    expect(rowOverrideKeys).toHaveBeenCalledWith('client-1', SNAP, 'foo')
    expect(setHidden).toHaveBeenCalledTimes(1)
    expect(setHidden).toHaveBeenCalledWith('client-1', ['foo', 'sf:Foo', 'ahrefs:Foo'], true, 'writer@avenuez.com')
    expect(revalidatePath).toHaveBeenCalledWith('/dashboard/[clientSlug]/reports', 'page')
  })
  test.each([
    ['an empty issue key', { issueKey: '' }],
    ['an issue key that is not a string', { issueKey: ['foo'] }],
    ['a snapshot id that is not a uuid', { snapshotId: 'nope' }],
    ['a hidden that is not a boolean', { hidden: 'yes' }],
  ])('%s is refused before any lookup and writes nothing', async (_n, over) => {
    expect((await setIssueHidden({ ...ok, ...over } as never)).ok).toBe(false)
    expect(rowOverrideKeys).not.toHaveBeenCalled()
    expect(setHidden).not.toHaveBeenCalled()
  })
  test('no such row (or another client\'s snapshot) is refused and writes nothing', async () => {
    vi.mocked(rowOverrideKeys).mockResolvedValue(null)
    expect(await setIssueHidden(ok)).toEqual({ ok: false, error: ROW_CHANGED })
    expect(setHidden).not.toHaveBeenCalled()
  })
  test('an unknown client and a failed write are plain results', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue(null as never)
    expect(await setIssueHidden(ok)).toEqual({ ok: false, error: 'client not found' })
    expect(rowOverrideKeys).not.toHaveBeenCalled()
    vi.mocked(getClientBySlug).mockResolvedValue({ id: 'client-1', slug: 'a-client' } as never)
    vi.mocked(setHidden).mockRejectedValue(new Error('secret-row'))
    expect(await setIssueHidden(ok)).toEqual({ ok: false, error: 'Could not save. Try again.' })
    expect(logged()).not.toContain('secret-row')
  })
})

describe('exportIssueUrls', () => {
  const ok = { clientSlug: 'a-client', snapshotId: SNAP, issueKey: 'foo' }
  const detail = [{ source: 'sf', nativeName: 'H1: Missing', urlCount: 1 }]
  beforeEach(() => {
    vi.mocked(getClientBySlug).mockResolvedValue({ id: 'client-1', slug: 'a-client', ahrefsProjectId: '1234' } as never)
    vi.mocked(rowExportContext).mockResolvedValue({
      detail, snapshot: { id: SNAP, snapshotDate: '2026-11-01', sfRunFolderId: 'run-1' },
    } as never)
    vi.mocked(collectIssueUrls).mockResolvedValue([])
    vi.mocked(buildUrlCsv).mockReturnValue('csv-text')
  })

  test('a non-staff caller is forbidden and nothing is looked up or fetched', async () => {
    as('reader@client.com', 'CLIENT_VIEWER')
    expect(await exportIssueUrls(ok)).toEqual({ ok: false, error: 'forbidden' })
    as(null)
    expect(await exportIssueUrls(ok)).toEqual({ ok: false, error: 'forbidden' })
    expect(getClientBySlug).not.toHaveBeenCalled()
    expect(collectIssueUrls).not.toHaveBeenCalled()
  })

  test.each([
    ['an empty issue key', { issueKey: '' }],
    ['a snapshot id that is not a uuid', { snapshotId: 'nope' }],
    ['an empty client slug', { clientSlug: ' ' }],
  ])('%s is refused before any lookup', async (_n, over) => {
    expect((await exportIssueUrls({ ...ok, ...over } as never)).ok).toBe(false)
    expect(rowOverrideKeys).not.toHaveBeenCalled()
    expect(collectIssueUrls).not.toHaveBeenCalled()
  })

  test('an issue key not in that snapshot is an error and nothing is fetched', async () => {
    vi.mocked(rowOverrideKeys).mockResolvedValue(null)
    expect(await exportIssueUrls(ok)).toEqual({ ok: false, error: ROW_CHANGED })
    expect(rowExportContext).not.toHaveBeenCalled()
    expect(collectIssueUrls).not.toHaveBeenCalled()
  })

  test('an unknown client is a plain result', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue(null as never)
    expect(await exportIssueUrls(ok)).toEqual({ ok: false, error: 'client not found' })
    expect(collectIssueUrls).not.toHaveBeenCalled()
  })

  test('happy path: collects for the row with a 45 s deadline and returns the csv and a file name', async () => {
    const r = await exportIssueUrls({ ...ok, issueKey: 'Meta Description: Missing / Empty' })
    expect(r).toEqual({ ok: true, csv: 'csv-text', filename: 'affected-urls-a-client-2026-11-01-meta-description-missing-empty.csv' })
    expect(rowExportContext).toHaveBeenCalledWith('client-1', SNAP, 'Meta Description: Missing / Empty')
    const [deps, input] = vi.mocked(collectIssueUrls).mock.calls[0]
    expect(Object.keys(deps).sort()).toEqual(['fetchAhrefsIssueUrls', 'findSfIssueUrls', 'getRunRaw'])
    expect(input).toEqual({
      slug: 'a-client', clientId: 'client-1', snapshot: { id: SNAP, snapshotDate: '2026-11-01', sfRunFolderId: 'run-1' },
      ahrefsProjectId: '1234', detail, deadlineMs: Date.parse('2026-11-25T15:00:00Z') + 45_000,
    })
  })

  test('an issue key with no letters or digits still gets a usable file name', async () => {
    const r = await exportIssueUrls({ ...ok, issueKey: '***' })
    expect(r.ok && r.filename).toBe('affected-urls-a-client-2026-11-01-issue.csv')
  })

  test('an unexpected failure is a plain result with no message leaked', async () => {
    vi.mocked(collectIssueUrls).mockRejectedValue(new Error('secret-host'))
    expect(await exportIssueUrls(ok)).toEqual({ ok: false, error: 'Could not export. Try again.' })
    expect(logged()).not.toContain('secret-host')
  })
})
