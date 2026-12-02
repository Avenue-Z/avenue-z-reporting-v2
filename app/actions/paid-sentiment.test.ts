// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/organic-social/paid-sentiment/store', () => ({ approveRun: vi.fn(), revokeRun: vi.fn() }))

import { auth } from '@/auth'
import { getClientBySlug } from '@/lib/db/queries'
import { approveRun, revokeRun } from '@/lib/organic-social/paid-sentiment/store'
import { approvePaidRun, revokePaidRun } from './paid-sentiment'

const RUN = '7f1c2e3a-1111-4111-8111-111111111111'
const session = (user: unknown) => (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(user ? { user } : null)

beforeEach(() => {
  vi.clearAllMocks()
  process.env.COMMENTARY_APPROVERS = 'boss@avenuez.com'
  vi.mocked(getClientBySlug).mockResolvedValue({ id: 'c1', slug: 'a-client' } as never)
  vi.mocked(approveRun).mockResolvedValue('ok')
  vi.mocked(revokeRun).mockResolvedValue(true)
})

describe('approve and revoke a run (spec 4)', () => {
  test('an approver approves and revokes', async () => {
    session({ role: 'INTERNAL_ADMIN', email: 'boss@avenuez.com' })
    expect(await approvePaidRun('a-client', RUN)).toEqual({ ok: true })
    expect(approveRun).toHaveBeenCalledWith('c1', RUN, 'boss@avenuez.com')
    expect(await revokePaidRun('a-client', RUN)).toEqual({ ok: true })
  })

  test('anyone else is refused, and a run that is not ready is not approved', async () => {
    session({ role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' })
    expect(await approvePaidRun('a-client', RUN)).toEqual({ ok: false, error: 'forbidden' })
    session({ role: 'CLIENT_ADMIN', email: 'boss@avenuez.com', clientSlug: 'a-client' })
    expect(await approvePaidRun('a-client', RUN)).toEqual({ ok: false, error: 'forbidden' })
    expect(approveRun).not.toHaveBeenCalled()
    session({ role: 'INTERNAL_ADMIN', email: 'boss@avenuez.com' })
    vi.mocked(approveRun).mockResolvedValue('not-ready')
    expect(await approvePaidRun('a-client', RUN)).toEqual({ ok: false, error: 'This draft is not ready to approve.' })
    vi.mocked(approveRun).mockResolvedValue('conflict')
    expect(await approvePaidRun('a-client', RUN)).toEqual({ ok: false, error: 'Someone else just approved a draft for this month. Reload to see it.' })
  })
})
