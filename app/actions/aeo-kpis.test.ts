import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
  session: null as null | { user: { role: string; clientSlug: string | null; email?: string } },
  cfg: {} as Record<string, unknown>,
  set: vi.fn(),
  where: vi.fn(),
  updateTag: vi.fn(),
}))
vi.mock('next/cache', async (orig) => ({ ...(await orig<object>()), updateTag: (...a: unknown[]) => h.updateTag(...a) }))
vi.mock('@/auth', () => ({ auth: async () => h.session }))
// eq() is recorded as plain data so a test can see which row the update targets.
vi.mock('drizzle-orm', async (orig) => ({ ...(await orig<object>()), eq: (col: unknown, val: unknown) => ({ eq: [col, val] }) }))
vi.mock('@/lib/db/client', () => ({
  db: { update: () => ({ set: (v: unknown) => { h.set(v); return { where: async (w: unknown) => { h.where(w) } } } }) },
}))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async (slug: string) => (slug === 'acme' ? { slug: 'acme', reportSectionConfig: h.cfg } : null),
}))

import { setAeoKpis } from './aeo-kpis'
import { clients } from '@/lib/db/schema'

const asRole = (role: string, clientSlug: string | null = null) => {
  h.session = { user: { role, clientSlug } }
}

describe('setAeoKpis', () => {
  beforeEach(() => {
    h.set.mockClear()
    h.where.mockClear()
    h.updateTag.mockClear()
    h.cfg = {}
    asRole('INTERNAL_ADMIN')
  })

  test.each(['INTERNAL_ADMIN', 'INTERNAL_ANALYST'])('setAeoKpis saves for staff %s', async (role) => {
    asRole(role)
    const r = await setAeoKpis('acme', ['ai-leads', 'visibility'])
    expect(r).toEqual({ ok: true })
    expect(h.set).toHaveBeenCalledTimes(1)
    expect(h.set.mock.calls[0][0].reportSectionConfig['peec-ai'].kpis).toEqual(['visibility', 'ai-leads'])
  })

  test.each([['CLIENT_ADMIN', 'acme'], ['CLIENT_VIEWER', 'acme']])('setAeoKpis forbidden for %s of their own client', async (role, slug) => {
    asRole(role, slug)
    expect(await setAeoKpis('acme', ['visibility'])).toEqual({ ok: false, error: 'forbidden' })
    expect(h.set).not.toHaveBeenCalled()
  })

  test('setAeoKpis with no session', async () => {
    h.session = null
    expect(await setAeoKpis('acme', ['visibility'])).toEqual({ ok: false, error: 'unauthenticated' })
    expect(h.set).not.toHaveBeenCalled()
  })

  test('setAeoKpis rejects a bad payload', async () => {
    const six = ['visibility', 'share-of-voice', 'used-as-source', 'ai-sessions', 'ai-leads', 'sentiment']
    expect(await setAeoKpis('acme', six)).toEqual({ ok: false, error: 'at most 5 kpis' })
    expect(await setAeoKpis('acme', ['bogus'])).toEqual({ ok: false, error: 'unknown kpi bogus' })
    expect(await setAeoKpis('acme', 'visibility')).toEqual({ ok: false, error: 'invalid kpis' })
    expect(h.set).not.toHaveBeenCalled()
  })

  test('setAeoKpis keeps the rest of the override', async () => {
    h.cfg = { 'peec-ai': { hidden: ['footer'], clientVisible: ['x'] }, other: { hidden: ['a'] } }
    const r = await setAeoKpis('acme', ['visibility'])
    expect(r.ok).toBe(true)
    const saved = h.set.mock.calls[0][0].reportSectionConfig
    expect(saved['peec-ai']).toEqual({ hidden: ['footer'], clientVisible: ['x'], kpis: ['visibility'] })
    expect(saved.other).toEqual({ hidden: ['a'] })
  })

  test('setAeoKpis writes only the named client row and refreshes the db cache', async () => {
    await setAeoKpis('acme', ['visibility'])
    expect(h.where).toHaveBeenCalledWith({ eq: [clients.slug, 'acme'] })
    expect(h.updateTag).toHaveBeenCalledWith('db')
  })

  test('setAeoKpis never accepts clientVisible, in any payload shape', async () => {
    h.cfg = { 'peec-ai': { clientVisible: ['prompt-gaps'] } }
    expect(await setAeoKpis('acme', { clientVisible: [] })).toEqual({ ok: false, error: 'invalid kpis' })
    expect(await setAeoKpis('acme', { kpis: ['visibility'], clientVisible: [] })).toEqual({ ok: false, error: 'invalid kpis' })
    expect(await setAeoKpis('acme', ['clientVisible'])).toEqual({ ok: false, error: 'unknown kpi clientVisible' })
    expect(h.set).not.toHaveBeenCalled()
    // A valid save leaves the stored clientVisible exactly as it was, and writes no clientVisible of its own.
    await setAeoKpis('acme', ['visibility'])
    expect(h.set.mock.calls[0][0].reportSectionConfig['peec-ai']).toEqual({ clientVisible: ['prompt-gaps'], kpis: ['visibility'] })
  })

  test('setAeoKpis for an unknown client', async () => {
    expect(await setAeoKpis('nope', ['visibility'])).toEqual({ ok: false, error: 'client not found' })
    expect(h.set).not.toHaveBeenCalled()
  })
})
