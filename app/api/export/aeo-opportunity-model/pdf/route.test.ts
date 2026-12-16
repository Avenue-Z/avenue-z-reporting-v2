import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { getSavedVersion, renderPdf } = vi.hoisted(() => ({ getSavedVersion: vi.fn(), renderPdf: vi.fn() }))
vi.mock('@/lib/db/client', () => ({ db: {} }))
vi.mock('@/lib/aeo-outbound/settings-store', () => ({ readSettingsRow: vi.fn(async () => null) }))
vi.mock('@/lib/aeo-opportunity-model/store', () => ({ getSavedVersion }))
vi.mock('@/lib/export/render-pdf', async (orig) => ({ ...(await orig<object>()), renderPdf }))

import { auth } from '@/auth'
import { ExportNotReadyError, ExportRenderError } from '@/lib/export/render-pdf'
import { maxDuration, POST, runtime } from './route'

const ID = '668e89ad-b31a-4cfb-b47f-fafb7d7bb1ee'
const PDF = new Uint8Array([37, 80, 68, 70, 45])
const version = (over: object = {}) => ({ id: ID, savedAt: new Date('2026-12-16T15:00:00Z'), reviewedBy: 'reviewer@avenuez.com', reviewedAt: new Date('2026-12-16T16:00:00Z'), presentation: { version: 2, prospect: { brand: 'Secret Brand' }, source: { suggestedCount: 0 } }, ...over })
const post = (body: unknown, cookie = '__Secure-authjs.session-token=SESSION; other=1') =>
  POST(new NextRequest('https://app.example/api/export/aeo-opportunity-model/pdf', {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { cookie, 'content-type': 'application/json' },
  }))
const as = (role: string, email: string, clientSlug: string | null = null) => vi.mocked(auth).mockResolvedValue({ user: { role, email, clientSlug } } as never)
let lines: string[]

beforeEach(() => {
  lines = []
  for (const level of ['info', 'error'] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { lines.push(String(args[0])) })
  getSavedVersion.mockResolvedValue(version())
  renderPdf.mockResolvedValue(PDF)
  as('INTERNAL_ANALYST', 'ana@avenuez.com')
  vi.stubEnv('VERCEL_URL', '')
  vi.stubEnv('APP_URL', '')
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.clearAllMocks() })

test('staff get the PDF, named for the brand and the saved day, and it is never cached', async () => {
  const res = await post({ versionId: ID })
  expect(res.status).toBe(200)
  expect(res.headers.get('content-type')).toBe('application/pdf')
  expect(res.headers.get('cache-control')).toBe('no-store')
  expect(res.headers.get('content-disposition')).toBe('attachment; filename="AEO Opportunity - Secret Brand - 2026-12-16.pdf"; filename*=UTF-8\'\'AEO%20Opportunity%20-%20Secret%20Brand%20-%202026-12-16.pdf')
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF)
})

test('a sample says so in its file name', async () => {
  getSavedVersion.mockResolvedValue(version({ presentation: { version: 1, prospect: { brand: 'Example' } } }))
  expect((await post({ versionId: ID })).headers.get('content-disposition')).toContain('filename="AEO Opportunity - Sample - Example - 2026-12-16.pdf"')
})

test.each([
  ['nobody signed in', () => vi.mocked(auth).mockResolvedValue(null as never)],
  ['a client', () => as('CLIENT_ADMIN', 'someone@client.test', 'acme')],
  ['a staff role on another domain', () => as('INTERNAL_ADMIN', 'someone@client.test')],
])('%s is refused before the version is read or anything renders', async (_who, sign) => {
  sign()
  const res = await post({ versionId: ID })
  expect(res.status).toBe(403)
  expect(await res.json()).toEqual({ error: 'forbidden' })
  expect(getSavedVersion).not.toHaveBeenCalled()
  expect(renderPdf).not.toHaveBeenCalled()
})

test.each([['not JSON', '{'], ['no id', {}], ['an id that is not one', { versionId: '../../dashboard' }], ['null', 'null']])('%s is a bad request', async (_what, body) => {
  const res = await post(body)
  expect(res.status).toBe(400)
  expect(getSavedVersion).not.toHaveBeenCalled()
  expect(lines.join('\n')).not.toContain('dashboard')
})

test('an id with no version is a 404', async () => {
  getSavedVersion.mockResolvedValue(null)
  const res = await post({ versionId: ID })
  expect(res.status).toBe(404)
  expect(await res.json()).toEqual({ error: 'not-found' })
  expect(renderPdf).not.toHaveBeenCalled()
})

test('a version that cannot be read is a 500 that names the read step', async () => {
  getSavedVersion.mockRejectedValue(new Error('secret connection text'))
  const res = await post({ versionId: ID })
  expect(res.status).toBe(500)
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatch(new RegExp(`^\\[aeo-opportunity-model\\] pdf version=${ID} outcome=render-failed step=read reason=\\S+ ms=\\d+$`))
  expect(lines[0]).not.toContain('secret')
})

test("the server's browser opens this version's export page as the requester, with only the session cookie and the request's clock", async () => {
  const before = Date.now()
  await post({ versionId: ID }, '__Secure-authjs.session-token.0=A; __Secure-authjs.session-token.1=B; authjs.csrf-token=C; other=1')
  const [options] = renderPdf.mock.calls[0]
  expect(options).toEqual({
    url: `https://app.example/export/aeo-opportunity-model/${ID}`,
    cookies: [{ name: '__Secure-authjs.session-token.0', value: 'A' }, { name: '__Secure-authjs.session-token.1', value: 'B' }],
    startedAt: expect.any(Number),
  })
  expect(options.startedAt).toBeGreaterThanOrEqual(before)
})

test('on Vercel the page is opened on this deployment, else on APP_URL', async () => {
  vi.stubEnv('APP_URL', 'https://reporting.example')
  await post({ versionId: ID })
  vi.stubEnv('VERCEL_URL', 'this-deployment.vercel.app')
  await post({ versionId: ID })
  expect(renderPdf.mock.calls.map(([o]) => new URL(o.url).origin)).toEqual(['https://reporting.example', 'https://this-deployment.vercel.app'])
})

test('production never falls back to the Host header', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  const res = await post({ versionId: ID })
  expect(res.status).toBe(500)
  expect(renderPdf).not.toHaveBeenCalled()
  expect(lines[0]).toContain('step=config')
})

test.each([
  ['not ready in time', new ExportNotReadyError('ready'), 504, 'still-loading', 'outcome=still-loading step=ready'],
  ['a failed step', new ExportRenderError('auth'), 500, 'render-failed', 'outcome=render-failed step=auth'],
  ['an unknown failure', new Error('x'), 500, 'render-failed', 'outcome=render-failed step=unknown'],
])('%s', async (_what, error, status, code, line) => {
  renderPdf.mockRejectedValue(error)
  const res = await post({ versionId: ID })
  expect(res.status).toBe(status)
  expect(await res.json()).toEqual({ error: code })
  expect(lines[0]).toContain(line)
})

test('a file over 4 MB is refused, since Vercel would refuse it without a message', async () => {
  renderPdf.mockResolvedValue(new Uint8Array(4_000_001))
  const res = await post({ versionId: ID })
  expect(res.status).toBe(413)
  expect(await res.json()).toEqual({ error: 'too-large' })
})

test('one log line per request, with no brand, URL or cookie in it', async () => {
  await post({ versionId: ID })
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatch(new RegExp(`^\\[aeo-opportunity-model\\] pdf version=${ID} outcome=ok ms=\\d+$`))
})

test('it runs on Node for up to 60 seconds, as the client report export', () => {
  expect([runtime, maxDuration]).toEqual(['nodejs', 60])
})

const live = (source: object) => ({ presentation: { version: 2, prospect: { brand: 'Secret Brand' }, source } })
test.each([
  ['has unchecked matches', { ...live({ suggestedCount: 2 }), reviewedBy: null, reviewedAt: null }, 'not-checked'],
  ['has unchecked matches and somehow a review', live({ suggestedCount: 2 }), 'not-checked'],
  ['does not say whether its matches were checked', live({}), 'not-checked'],
  ['was never reviewed', { reviewedBy: null, reviewedAt: null }, 'not-reviewed'],
])('a version that %s is refused before anything renders', async (_what, over, code) => {
  getSavedVersion.mockResolvedValue(version(over))
  const res = await post({ versionId: ID })
  expect(res.status).toBe(409)
  expect(await res.json()).toEqual({ error: code })
  expect(renderPdf).not.toHaveBeenCalled()
  expect(lines).toEqual([expect.stringMatching(new RegExp(`^\\[aeo-opportunity-model\\] pdf version=${ID} outcome=${code} ms=\\d+$`))])
})

test('a sample needs no review, and no log line names the reviewer', async () => {
  getSavedVersion.mockResolvedValue(version({ reviewedBy: null, reviewedAt: null, presentation: { version: 1, prospect: { brand: 'Example' } } }))
  expect((await post({ versionId: ID })).status).toBe(200)
  getSavedVersion.mockResolvedValue(version())
  expect((await post({ versionId: ID })).status).toBe(200)
  expect(lines.join()).not.toContain('@')
})
