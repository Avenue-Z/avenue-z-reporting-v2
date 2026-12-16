// @vitest-environment node
// Who may call the four commentary actions: an internal role AND an @avenuez.com email (approvers also need the list). A
// server action can be called by any signed-in browser, so a hidden button protects nothing: a refusal must come before the
// database is touched at all.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
  row: { status: 'draft', clientId: 'c1', deletedAt: null },
  /** Every call on the database client, read or write. */
  db: vi.fn(),
  /** What each insert and update wrote. */
  written: [] as Record<string, unknown>[],
  getClient: vi.fn(async () => ({ id: 'c1', slug: 'a-client' })),
  updateTag: vi.fn(),
}))
vi.mock('next/cache', () => ({ updateTag: h.updateTag }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: h.getClient }))
vi.mock('@/lib/organic-social/paid-sentiment/store', () => ({ copyPaidBoxRunLinkQuery: vi.fn() }))
vi.mock('@/lib/db/client', () => ({
  db: {
    select: () => { h.db('select'); return { from: () => ({ where: () => ({ limit: async () => [h.row] }) }) } },
    insert: () => ({ values: async (v: Record<string, unknown>) => { h.db('insert'); h.written.push(v) } }),
    update: () => ({ set: (v: Record<string, unknown>) => ({ where: () => ({ returning: async () => { h.db('update'); h.written.push(v); return [{ id: ID }] } }) }) }),
    batch: async () => { h.db('batch') },
  },
}))

import { auth } from '@/auth'
import { approveCommentary, deleteCommentaryDraft, revokeCommentary, saveCommentary } from './commentary'

const ID = '7f1c2e3a-1111-4111-8111-111111111111'
const EDITOR = 'editor@avenuez.com'
const APPROVER = 'approver@avenuez.com'
const input = { clientSlug: 'a-client', viewKey: 'peec-ai', bodyHtml: '<p>Made-up text.</p>', periodStart: '2026-11-01', periodEnd: '2026-11-30' } as const

const EDITOR_ACTIONS = [
  ['save a new entry', () => saveCommentary({ ...input })],
  ['save over a draft', () => saveCommentary({ ...input, id: ID })],
  ['delete a draft', () => deleteCommentaryDraft('a-client', ID)],
] as const
const APPROVER_ACTIONS = [
  ['approve', () => approveCommentary('a-client', ID)],
  ['revoke', () => revokeCommentary('a-client', ID)],
] as const
const ALL = [...EDITOR_ACTIONS, ...APPROVER_ACTIONS]

const signedIn = (session: unknown) => (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(session)
async function expectRefused(act: () => Promise<unknown>) {
  expect(await act()).toEqual({ ok: false, error: 'forbidden' })
  expect(h.getClient).not.toHaveBeenCalled()
  expect(h.db).not.toHaveBeenCalled()
  expect(h.updateTag).not.toHaveBeenCalled()
}

beforeEach(() => {
  vi.clearAllMocks()
  h.written.length = 0
  vi.stubEnv('COMMENTARY_APPROVERS', APPROVER)
})
afterEach(() => { vi.unstubAllEnvs() })

describe.each([
  ['a client', { user: { role: 'CLIENT_VIEWER', email: 'viewer@client.example' } }],
  ['a client viewer with an editor\'s email', { user: { role: 'CLIENT_VIEWER', email: EDITOR } }],
  ['a client admin with an editor\'s email', { user: { role: 'CLIENT_ADMIN', email: EDITOR } }],
  ['a client viewer with an approver\'s email', { user: { role: 'CLIENT_VIEWER', email: APPROVER } }],
  ['a client admin with an approver\'s email', { user: { role: 'CLIENT_ADMIN', email: APPROVER } }],
  ['an unknown role with an approver\'s email', { user: { role: 'OWNER', email: APPROVER } }],
  ['no role with an approver\'s email', { user: { email: APPROVER } }],
  ['an internal role with an outside email', { user: { role: 'INTERNAL_ADMIN', email: 'someone@client.example' } }],
  ['nobody signed in', null],
])('%s', (_who, session) => {
  test.each(ALL)('cannot %s, and the database is not touched', async (_what, act) => {
    signedIn(session)
    await expectRefused(act)
  })
})

describe.each(['INTERNAL_ADMIN', 'INTERNAL_ANALYST'])('staff (%s)', (role) => {
  test.each(EDITOR_ACTIONS)('an editor can %s', async (_what, act) => {
    signedIn({ user: { role, email: EDITOR } })
    expect(await act()).toEqual({ ok: true })
    expect(h.written).toHaveLength(1)
    expect(Object.values(h.written[0])).toContain(EDITOR)
  })
  test.each(APPROVER_ACTIONS)('an editor who is not on the list cannot %s', async (_what, act) => {
    signedIn({ user: { role, email: EDITOR } })
    await expectRefused(act)
  })
  test.each(ALL)('an approver can %s', async (_what, act) => {
    signedIn({ user: { role, email: APPROVER } })
    expect(await act()).toEqual({ ok: true })
    expect(h.written).toHaveLength(1)
  })
})
