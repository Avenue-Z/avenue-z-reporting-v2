// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ check: vi.fn(), access: vi.fn(), revalidate: vi.fn() }))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ origin: 'https://staff.example.test', host: 'staff.example.test' }) }))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidate }))
vi.mock('@/auth', () => ({ auth: vi.fn(async () => ({ user: { role: 'INTERNAL_ANALYST', email: 'a@avenuez.com' } })) }))
vi.mock('@/lib/aeo-outbound/access', () => ({ outboundAccess: m.access }))
vi.mock('@/lib/aeo-opportunity-model/sheet/run', () => ({ checkModelSheet: m.check }))
vi.mock('@/lib/db/client', () => ({ db: {} }))
import { checkModelSheetNowAction } from './aeo-opportunity-model'

const admin = { ok: true, email: 'a@avenuez.com', admin: true }
beforeEach(() => m.access.mockResolvedValue(admin))
afterEach(() => vi.clearAllMocks())

it('refuses a non-admin and runs no check', async () => {
  m.access.mockResolvedValue({ ...admin, admin: false })
  expect(await checkModelSheetNowAction()).toEqual({ ok: false, error: 'Access denied.' })
  expect(m.check).not.toHaveBeenCalled()
})

it('refuses someone with no access and runs no check', async () => {
  m.access.mockResolvedValue({ ok: false, admins: [], reason: 'forbidden' })
  expect(await checkModelSheetNowAction()).toEqual({ ok: false, error: 'Access denied.' })
  expect(m.check).not.toHaveBeenCalled()
})

it('gives an admin the outcome and refreshes Settings', async () => {
  m.check.mockResolvedValue({ outcome: 'accepted', problems: 0, posted: 'ok' })
  expect(await checkModelSheetNowAction()).toEqual({ ok: true, outcome: 'accepted' })
  expect(m.revalidate).toHaveBeenCalledWith('/tools/new-business/settings')
})

it('says a check is already running when the lease is held', async () => {
  m.check.mockResolvedValue({ outcome: 'skipped-lease', problems: 0, posted: 'none' })
  expect(await checkModelSheetNowAction()).toEqual({ ok: false, error: 'A check is already running.' })
})

it('gives a fixed message on a throw and logs no error text', async () => {
  m.check.mockRejectedValue(new Error('secret detail'))
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await checkModelSheetNowAction()).toEqual({ ok: false, error: "Couldn't check the sheet. Try again." })
  expect(JSON.stringify(spy.mock.calls)).not.toContain('secret detail')
  expect(spy).toHaveBeenCalledWith('[aeo-model-sheet] manual check failed')
  spy.mockRestore()
})
