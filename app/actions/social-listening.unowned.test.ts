// @vitest-environment node
// The `view` field of the Social Listening actions (spec 2026-12-29, sections 6, 7 and 9). The parser runs for real on made-up
// workbooks; the store and the client lookup are replaced.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { buildUnownedWorkbook, buildWorkbook, TEST_OWNED_FILTER } from '@/lib/organic-social/social-listening/test-workbook'

vi.mock('next/cache', () => ({ revalidateTag: vi.fn(), updateTag: vi.fn() }))
const h = vi.hoisted(() => ({
  client: (unowned?: unknown) => ({
    id: 'client-uuid', slug: 'a-client', hiddenReports: [], enabledReports: ['organic-social'],
    dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' }, socialListening: { enabled: true, brandTopic: 'Made Up Brand', industryTopic: 'Made Up Industry', ...(unowned ? { unowned } : {}) } },
  }),
  month: (id: string) => ({
    uploads: [{ id: 'u', month: '2026-10', topic: 'brand', beforeOpen: true, uploadedAt: new Date('2026-11-02T00:00:00Z'), data: { influencers: [{ authorId: id }], overview: [] } }],
    history: [], posts: [], trends: null,
  }),
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/organic-social/social-listening/store', () => ({
  insertUpload: vi.fn(async () => ({ id: 'x' })), insertUnownedUpload: vi.fn(async () => ({ id: 'x' })), insertPick: vi.fn(async () => {}),
  saveTrendsDraft: vi.fn(async () => {}), approveTrends: vi.fn(async () => true),
  getSlMonth: vi.fn(async () => h.month('normal-author')), getUnownedMonth: vi.fn(async () => h.month('unowned-author')),
}))
import { auth } from '@/auth'
import { getClientBySlug } from '@/lib/db/queries'
import * as store from '@/lib/organic-social/social-listening/store'
import { approveTrendsAction, pickSlItemAction, saveTrendsAction, uploadSocialListeningExport } from './social-listening'

const HIDDEN = { filter: TEST_OWNED_FILTER }
const RELEASED = { filter: TEST_OWNED_FILTER, clientsSee: true }
const OCT = 'custom:2026-10-01,2026-10-31'
const at = { topicName: 'Made Up Brand', month: '2026-10' }
const useClient = (unowned?: unknown) => vi.mocked(getClientBySlug).mockResolvedValue(h.client(unowned) as never)
function form(file: Uint8Array, view?: string, topic = 'brand') {
  const f = new FormData()
  f.set('clientSlug', 'a-client'); f.set('topic', topic); f.set('range', OCT)
  f.set('file', new File([new Uint8Array(file)], 'private-file-name.xls'))
  if (view !== undefined) f.set('view', view)
  return f
}
const spies: ReturnType<typeof vi.spyOn>[] = []
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-19T15:00:00Z')) // October opened to clients already
  process.env.COMMENTARY_APPROVERS = 'staff@avenuez.com'
  spies.push(...(['warn', 'info', 'error'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {})))
  ;(auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'INTERNAL_ANALYST', email: 'staff@avenuez.com' } })
  useClient(HIDDEN)
})
afterEach(() => { vi.useRealTimers(); delete process.env.COMMENTARY_APPROVERS; spies.splice(0).forEach((s) => s.mockRestore()) })

describe('upload', () => {
  test('the new file goes to its own table, saved as "before clients could see it" until the release', async () => {
    expect(await uploadSocialListeningExport(form(buildUnownedWorkbook(at), 'unowned'))).toEqual({ ok: true, month: '2026-10', beforeOpen: true })
    expect(store.insertUnownedUpload).toHaveBeenCalledWith(expect.objectContaining({ month: '2026-10', beforeOpen: true, by: 'staff@avenuez.com' }))
    expect(store.insertUpload).not.toHaveBeenCalled()
    useClient(RELEASED)
    expect(await uploadSocialListeningExport(form(buildUnownedWorkbook(at), 'unowned'))).toMatchObject({ beforeOpen: false })
  })
  test('no view, from a page open since before the deploy, is All results', async () => {
    expect(await uploadSocialListeningExport(form(buildWorkbook({ topic: 'brand', ...at })))).toMatchObject({ ok: true, beforeOpen: false })
    expect(store.insertUpload).toHaveBeenCalledTimes(1)
    expect(store.insertUnownedUpload).not.toHaveBeenCalled()
  })
  test('each slot refuses the other file and stores nothing', async () => {
    expect(await uploadSocialListeningExport(form(buildUnownedWorkbook(at), 'all'))).toMatchObject({ ok: false, errors: expect.arrayContaining(['This export leaves out brand-owned results. Upload it on Without brand-owned.']) })
    expect(await uploadSocialListeningExport(form(buildWorkbook({ topic: 'brand', ...at }), 'unowned'))).toMatchObject({ ok: false, errors: expect.arrayContaining([expect.stringContaining('This looks like the normal brand export. Upload it on All results.')]) })
    expect(store.insertUpload).not.toHaveBeenCalled()
    expect(store.insertUnownedUpload).not.toHaveBeenCalled()
  })
  test('an unknown view, the industry topic, or a client without the setting is refused', async () => {
    const f = buildUnownedWorkbook(at)
    expect(await uploadSocialListeningExport(form(f, 'other'))).toEqual({ ok: false, errors: ['invalid view'] })
    expect(await uploadSocialListeningExport(form(f, 'unowned', 'industry'))).toEqual({ ok: false, errors: ['invalid view'] })
    useClient()
    expect(await uploadSocialListeningExport(form(f, 'unowned'))).toEqual({ ok: false, errors: ['The view without brand-owned results is not on for this client.'] })
  })
  test('no log line or message holds the filter, the file name or a value', async () => {
    const results = [
      await uploadSocialListeningExport(form(buildUnownedWorkbook(at), 'unowned')),
      await uploadSocialListeningExport(form(buildUnownedWorkbook({ ...at, noFilterOn: ['Results'] }), 'unowned')),
    ]
    vi.mocked(store.insertUnownedUpload).mockRejectedValueOnce(Object.assign(new Error('secret'), { code: '23514' }))
    results.push(await uploadSocialListeningExport(form(buildUnownedWorkbook(at), 'unowned')))
    const said = JSON.stringify([results, spies.map((s) => s.mock.calls)])
    for (const never of [TEST_OWNED_FILTER, 'private-file-name', 'secret', 'small red boat']) expect(said).not.toContain(never)
    expect(said).toContain('view=unowned')
  })
})

describe('trends and picks', () => {
  const rows = { emerging: [{ theme: 'made up', change: '5' }], decreasing: [], newThemes: [] }
  const seen = { emerging: [{ theme: 'made up', change: '+5%' }], decreasing: [], newThemes: [] }
  const base = { clientSlug: 'a-client', range: OCT }
  test('unowned reaches the store as that view; no view stays exactly as it was', async () => {
    await saveTrendsAction({ ...base, ...rows, view: 'unowned' })
    await approveTrendsAction({ ...base, seen, view: 'unowned' })
    await saveTrendsAction({ ...base, ...rows })
    expect(store.saveTrendsDraft).toHaveBeenNthCalledWith(1, expect.objectContaining({ view: 'unowned' }))
    expect(store.approveTrends).toHaveBeenCalledWith(expect.objectContaining({ view: 'unowned' }))
    expect(vi.mocked(store.saveTrendsDraft).mock.calls[1][0]).not.toHaveProperty('view')
  })
  test('a pick must be in that view\'s own export', async () => {
    const pick = { ...base, kind: 'author', state: 'hidden' }
    expect(await pickSlItemAction({ ...pick, key: 'unowned-author', view: 'unowned' })).toEqual({ ok: true })
    expect(store.insertPick).toHaveBeenCalledWith(expect.objectContaining({ key: 'unowned-author', view: 'unowned' }))
    expect(await pickSlItemAction({ ...pick, key: 'normal-author', view: 'unowned' })).toMatchObject({ ok: false })
    expect(await pickSlItemAction({ ...pick, key: 'unowned-author' })).toMatchObject({ ok: false })
  })
  test('a failed pick logs the view and the kind, never the author or card from the file', async () => {
    vi.mocked(store.insertPick).mockRejectedValueOnce(Object.assign(new Error('secret'), { code: '23514' }))
    expect(await pickSlItemAction({ ...base, kind: 'author', key: 'unowned-author', state: 'hidden', view: 'unowned' })).toMatchObject({ ok: false })
    const said = JSON.stringify(spies.map((s) => s.mock.calls))
    expect(said).toContain('pick failed slug=a-client view=unowned month=2026-10 kind=author code=23514')
    expect(said).not.toContain('unowned-author')
  })
  test('a bad view, or unowned without the setting, is refused by all three', async () => {
    const all = (view: string) => Promise.all([
      saveTrendsAction({ ...base, ...rows, view }), approveTrendsAction({ ...base, seen, view }),
      pickSlItemAction({ ...base, kind: 'author', key: 'unowned-author', state: 'hidden', view }),
    ])
    for (const r of await all('other')) expect(r).toEqual({ ok: false, error: 'invalid view' })
    useClient()
    for (const r of await all('unowned')) expect(r).toEqual({ ok: false, error: 'The view without brand-owned results is not on for this client.' })
    expect(store.saveTrendsDraft).not.toHaveBeenCalled()
    expect(store.approveTrends).not.toHaveBeenCalled()
    expect(store.insertPick).not.toHaveBeenCalled()
  })
})
