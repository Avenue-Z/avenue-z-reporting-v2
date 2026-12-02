// @vitest-environment node
// saveCommentary's fork (Paul, #575 review): editing an approved entry forks a new draft, and only a Paid Ads Sentiment box
// copies its run link in the same batch. Every other view does the plain insert it did before #575, so editing commentary
// anywhere else never touches social_listening_paid_box_runs (migration 0033) and cannot fail on a database without it.
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
  row: { status: 'approved', clientId: 'c1', deletedAt: null } as { status: string; clientId: string; deletedAt: null } | undefined,
  inserted: [] as Record<string, unknown>[],
  awaitedInsert: 0,
  batch: vi.fn(async (_qs: unknown[]) => []),
  copy: vi.fn((_from: string, _to: string) => 'COPY-RUN-LINK'),
}))
vi.mock('next/cache', () => ({ updateTag: vi.fn() }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn(async () => ({ id: 'c1', slug: 'a-client' })) }))
vi.mock('@/lib/organic-social/paid-sentiment/store', () => ({ copyPaidBoxRunLinkQuery: h.copy }))
vi.mock('@/lib/db/client', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => (h.row ? [h.row] : []) }) }) }),
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        h.inserted.push(v)
        return { then: (ok: (x: unknown) => unknown, bad?: (e: unknown) => unknown) => { h.awaitedInsert++; return Promise.resolve([]).then(ok, bad) } }
      },
    }),
    batch: h.batch,
  },
}))

import { auth } from '@/auth'
import { saveCommentary } from './commentary'

const OLD = '7f1c2e3a-1111-4111-8111-111111111111'
const save = (viewKey: string, id?: string) => saveCommentary({ clientSlug: 'a-client', viewKey, bodyHtml: '<p>A made-up edit.</p>', periodStart: '2026-11-01', periodEnd: '2026-11-30', ...(id ? { id } : {}) } as never)

beforeEach(() => {
  vi.clearAllMocks()
  h.row = { status: 'approved', clientId: 'c1', deletedAt: null }
  h.inserted.length = 0
  h.awaitedInsert = 0
  ;(auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' } })
})

describe('saveCommentary: forking an approved entry', () => {
  test.each(['organic-social:social-listening:b-kpis', 'organic-social:social-listening:i-kpis', 'organic-social'])(
    'a non-Paid view (%s) does the plain insert only: no batch, no run-link copy', async (viewKey) => {
      expect(await save(viewKey, OLD)).toEqual({ ok: true })
      expect(h.inserted).toHaveLength(1)
      expect(h.awaitedInsert).toBe(1)
      expect(h.batch).not.toHaveBeenCalled()
      expect(h.copy).not.toHaveBeenCalled()
    })

  test('a Paid Ads Sentiment box copies its run link in the same batch as the insert', async () => {
    expect(await save('organic-social:social-listening:p-themes-pos', OLD)).toEqual({ ok: true })
    expect(h.inserted).toHaveLength(1)
    const newId = h.inserted[0].id as string
    expect(h.copy).toHaveBeenCalledWith(OLD, newId)
    expect(h.batch).toHaveBeenCalledTimes(1)
    expect(h.batch.mock.calls[0][0]).toHaveLength(2)
    expect(h.batch.mock.calls[0][0][1]).toBe('COPY-RUN-LINK')
  })

  test('a new entry (no id) is a plain insert on any view, Paid included', async () => {
    expect(await save('organic-social:social-listening:p-takeaways')).toEqual({ ok: true })
    expect(h.awaitedInsert).toBe(1)
    expect(h.batch).not.toHaveBeenCalled()
    expect(h.copy).not.toHaveBeenCalled()
  })
})
