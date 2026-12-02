import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ updateTag: vi.fn(), revalidateTag: vi.fn() }))
vi.mock('next/cache', () => ({ updateTag: h.updateTag, revalidateTag: h.revalidateTag }))

import { invalidateDb } from './invalidate'

beforeEach(() => { h.updateTag.mockReset(); h.revalidateTag.mockReset(); vi.restoreAllMocks() })

it('uses updateTag in a Server Action', () => {
  invalidateDb()
  expect(h.updateTag).toHaveBeenCalledWith('db')
  expect(h.revalidateTag).not.toHaveBeenCalled()
})

it('falls back to revalidateTag, expiring at once, in a Route Handler where updateTag throws (found on dev, 2026-12-02)', () => {
  h.updateTag.mockImplementation(() => { throw new Error('updateTag can only be called from within a Server Action') })
  invalidateDb()
  expect(h.revalidateTag).toHaveBeenCalledWith('db', { expire: 0 })
})

it('never throws: the write already committed, so a failed refresh only logs Next\'s own reason (found on dev, 2026-12-02)', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  h.updateTag.mockImplementation(() => { throw new Error('updateTag can only be called from within a Server Action') })
  h.revalidateTag.mockImplementation(() => { throw new Error('Invariant: static generation store missing') })
  expect(() => invalidateDb()).not.toThrow()
  expect(warn).toHaveBeenCalledWith('[paid-sentiment] cache refresh failed: Invariant: static generation store missing')
})
