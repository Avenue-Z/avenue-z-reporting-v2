// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/openai/chat', () => ({ checkModelAccess: vi.fn() }))
vi.mock('@/lib/organic-social/paid-sentiment/sheet', async () => {
  const real = await vi.importActual<typeof import('@/lib/organic-social/paid-sentiment/sheet')>('@/lib/organic-social/paid-sentiment/sheet')
  return { ...real, readPaidMonth: vi.fn() }
})
vi.mock('@/lib/organic-social/paid-sentiment/worker', () => ({ startRun: vi.fn() }))

import { auth } from '@/auth'
import { getClientBySlug } from '@/lib/db/queries'
import { checkModelAccess } from '@/lib/openai/chat'
import { PaidSheetError, readPaidMonth } from '@/lib/organic-social/paid-sentiment/sheet'
import { startRun } from '@/lib/organic-social/paid-sentiment/worker'
import { POST } from './route'

// Made-up client and sheet: the repo is public.
const PAID = { sheetId: 'x'.repeat(30), brandName: 'Acme Care', definitions: 'senior-care' }
const CLIENT = { id: 'c1', slug: 'a-client', hiddenReports: [], enabledReports: ['organic-social'],
  dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' }, socialListening: { enabled: true, brandTopic: 'Topic A', paidSheet: PAID } } }
const NOV = 'custom:2026-11-01,2026-11-30'
const session = (user: unknown) => (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(user ? { user } : null)
const STAFF = { role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' }
const post = (body: unknown) => POST(new Request('https://reports.example.test/api/social-listening/paid/draft', { method: 'POST', body: JSON.stringify(body) }))
const comments = (n: number) => Array.from({ length: n }, (_, i) => ({ cid: i + 1, interactionId: `i${i}`, commentAt: '2026-11-03T10:00:00Z', text: 'x', textHash: 'h', cut: false }))

let warn: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-02T15:00:00Z'))
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  session(STAFF)
  vi.mocked(getClientBySlug).mockResolvedValue(CLIENT as never)
  vi.mocked(checkModelAccess).mockResolvedValue({ ok: true })
  vi.mocked(readPaidMonth).mockResolvedValue({ comments: comments(3), bad: 0, tabsRead: ['2026-11'], firstAt: 'a', lastAt: 'b' })
  vi.mocked(startRun).mockResolvedValue({ runId: 'r1' })
})
afterEach(() => { vi.useRealTimers(); warn.mockRestore() })

describe('the draft route (spec 4)', () => {
  test('starts a run for the served month and answers 202 with its id', async () => {
    const r = await post({ clientSlug: 'a-client', range: NOV })
    expect(r.status).toBe(202)
    expect(await r.json()).toEqual({ runId: 'r1' })
    expect(vi.mocked(startRun).mock.calls[0][0]).toMatchObject({ clientId: 'c1', month: '2026-11', createdBy: 'staff@avenuez.com', tabsRead: ['2026-11'], newThemes: false })
    expect(vi.mocked(readPaidMonth)).toHaveBeenCalledWith(PAID.sheetId, '2026-11', 'America/New_York', undefined, 'engagement')
  })

  test('403 for a client role or no session', async () => {
    session({ role: 'CLIENT_VIEWER', clientSlug: 'a-client', email: 'c@client.test' })
    expect((await post({ clientSlug: 'a-client', range: NOV })).status).toBe(403)
    session(null)
    expect((await post({ clientSlug: 'a-client', range: NOV })).status).toBe(403)
  })

  test('404 for an unknown client or one without paidSheet; 400 for a bad body', async () => {
    vi.mocked(getClientBySlug).mockResolvedValueOnce(null as never)
    expect((await post({ clientSlug: 'nope', range: NOV })).status).toBe(404)
    const noPaid = { ...CLIENT, dashSocialConfig: { ...CLIENT.dashSocialConfig, socialListening: { enabled: true, brandTopic: 'Topic A' } } }
    vi.mocked(getClientBySlug).mockResolvedValueOnce(noPaid as never)
    expect((await post({ clientSlug: 'a-client', range: NOV })).status).toBe(404)
    expect((await post({ clientSlug: 7 })).status).toBe(400)
  })

  test('409 while the month is in progress', async () => {
    const r = await post({ clientSlug: 'a-client', range: 'custom:2026-12-01,2026-12-31' })
    expect(r.status).toBe(409)
    expect((await r.json()).error).toBe('Generate opens when December 2026 ends.')
  })

  test('a failed preflight stores nothing and names the problem', async () => {
    vi.mocked(checkModelAccess).mockResolvedValue({ ok: false, code: 'openai-model-unavailable' })
    const r = await post({ clientSlug: 'a-client', range: NOV })
    expect(r.status).toBe(503)
    expect(await r.json()).toEqual({ error: 'openai-model-unavailable', message: "This OpenAI project can't use the model." })
    expect(startRun).not.toHaveBeenCalled()
  })

  test('a failed sheet read stores nothing; a missing header is named', async () => {
    vi.mocked(readPaidMonth).mockRejectedValue(new PaidSheetError('header:comment_at'))
    const r = await post({ clientSlug: 'a-client', range: NOV })
    expect(r.status).toBe(502)
    expect(await r.json()).toEqual({ error: 'sheet-header', message: "The sheet's comment_at column is missing." })
    expect(startRun).not.toHaveBeenCalled()
  })

  test('422 with no comments or more than 15,000', async () => {
    vi.mocked(readPaidMonth).mockResolvedValueOnce({ comments: [], bad: 0, tabsRead: ['2026-11'], firstAt: null, lastAt: null })
    expect(await (await post({ clientSlug: 'a-client', range: NOV })).json()).toEqual({ error: 'no-comments', message: 'No ad comments in November 2026.' })
    vi.mocked(readPaidMonth).mockResolvedValueOnce({ comments: comments(15_001), bad: 0, tabsRead: ['2026-11'], firstAt: 'a', lastAt: 'b' })
    expect((await post({ clientSlug: 'a-client', range: NOV })).status).toBe(422)
    expect(startRun).not.toHaveBeenCalled()
  })

  test('409 when a draft is already running (a double click, or two staff)', async () => {
    vi.mocked(startRun).mockResolvedValue({ conflict: true })
    const r = await post({ clientSlug: 'a-client', range: NOV })
    expect(r.status).toBe(409)
    expect((await r.json()).error).toBe('A draft is already running.')
  })
})
