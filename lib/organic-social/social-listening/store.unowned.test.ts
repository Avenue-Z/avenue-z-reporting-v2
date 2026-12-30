// @vitest-environment node
// What a failed read of the "Without brand-owned" tables does (spec 2026-12-29, section 11). The database is replaced by one
// that fails with a given SQLSTATE; the working reads run on real Postgres in store.pglite.test.ts.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('next/cache', () => ({ updateTag: vi.fn() }))
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
const h = vi.hoisted(() => ({ code: '42P01' }))
vi.mock('@/lib/db/client', () => {
  const chain: unknown = new Proxy({}, {
    get: (_t, k) => k === 'then'
      ? (_ok: unknown, no: (e: unknown) => void) => no(Object.assign(new Error('secret value'), { cause: { code: h.code } }))
      : () => chain,
  })
  return { db: { select: () => chain } }
})
import { getUnownedMonth } from './store'

let error: ReturnType<typeof vi.spyOn>
beforeEach(() => { error = vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { error.mockRestore() })

test('missing tables read as no data, with one log line', async () => {
  h.code = '42P01'
  expect(await getUnownedMonth('client-a', ['2026-11'])).toEqual({ uploads: [], history: [], posts: [], trends: null, picks: [] })
  expect(error).toHaveBeenCalledTimes(1)
  expect(String(error.mock.calls[0][0])).toBe('[social-listening] view=unowned tables missing client=client-a month=2026-11-01 code=42P01; showing no data')
})

test('any other failure is thrown, so it is never cached as no data', async () => {
  h.code = '08006'
  await expect(getUnownedMonth('client-b', ['2026-11'])).rejects.toThrow()
})
