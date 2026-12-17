// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { auth } from '@/auth'
import { REPORT_CSP } from '@/lib/aeo-outbound/sandbox'
import { refusalLine } from '@/lib/auth/log-id'
import { getPage } from '@/lib/creative-funnel/store'
import { GET } from './route'

vi.mock('@/lib/creative-funnel/store', () => ({ getPage: vi.fn() }))

const id = '11111111-1111-4111-8111-111111111111'
const missing = "This report isn't here. Pick it again."
const html = '<!DOCTYPE html><p>Café 🌿</p>\n'
const get = (value = id) => GET(new Request(`https://example.com/api/creative-funnel/pages/${value}`), {
  params: Promise.resolve({ id: value }),
})

beforeEach(() => {
  vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ANALYST' } } as never)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks(); vi.resetAllMocks() })

async function check(response: Response, status: number, body: string, read: boolean) {
  expect(response.status).toBe(status)
  expect(await response.text()).toBe(body)
  expect(response.headers.get('content-type')).toBe(status === 200 ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8')
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(response.headers.get('content-security-policy')).toBe(REPORT_CSP)
  expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  expect(response.headers.get('referrer-policy')).toBe('no-referrer')
  expect(vi.mocked(getPage).mock.calls).toEqual(read ? [[id]] : [])
}

test.each([null, { user: { role: 'CLIENT_VIEWER', clientSlug: 'a', email: 'me@example.com' } }])(
  'refuses session %j before reading the report', async (session) => {
    vi.mocked(auth).mockResolvedValue(session as never)
    await check(await get(), 403, "You don't have access to this.", false)
    expect(vi.mocked(console.warn).mock.calls).toEqual([[await refusalLine('creative-funnel refused', session?.user)]])
    expect(console.error).not.toHaveBeenCalled()
  },
)

test('refuses signed out requests even if the id is malformed', async () => {
  vi.mocked(auth).mockResolvedValue(null as never)
  await check(await get('bad'), 403, "You don't have access to this.", false)
})

test('rejects malformed ids before reading the table', async () => {
  await check(await get('bad'), 404, missing, false)
})

test('a missing page returns the same 404', async () => {
  vi.mocked(getPage).mockResolvedValue(null)
  await check(await get(), 404, missing, true)
})

test('a failed read returns a short sentence and logs only the id and safe label', async () => {
  vi.mocked(getPage).mockRejectedValue(Object.assign(new Error(html), { cause: { code: '42P01' } }))
  await check(await get(), 503, "Can't load this right now.", true)
  expect(vi.mocked(console.error).mock.calls).toEqual([[`[creative-funnel] page read failed id=${id} reason=42P01`]])
  expect(console.warn).not.toHaveBeenCalled()
})

test('staff receive exactly the stored HTML', async () => {
  vi.mocked(getPage).mockResolvedValue(html)
  await check(await get(), 200, html, true)
})
