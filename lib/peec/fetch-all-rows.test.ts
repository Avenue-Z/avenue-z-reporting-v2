import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Test-gap hunt (slice 2): fetchAllRows gained a `maxRows` ceiling for section 02's YTD trend (29 brands x 365 days passes
 * v1's 10,000 in late December). Only `fetch` is faked, so this runs the real paging loop; v1's call (no ceiling) still stops
 * at 10,000.
 */
import { fetchAllRows } from './client'

let offsets: number[]
let limits: number[]
/** Rows the fake API holds; by default every page is full, so only the ceiling stops the loop. */
let total = Infinity
beforeEach(() => {
  vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'skc-test')
  offsets = []
  limits = []
  total = Infinity
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { body?: string }) => {
    const body = JSON.parse(init!.body!) as { offset: number; limit: number }
    offsets.push(body.offset)
    limits.push(body.limit)
    const length = Math.max(0, Math.min(body.limit, total - body.offset))
    const data = Array.from({ length }, (_, i) => ({ brand: { id: 'b', name: 'B' }, date: `d${body.offset + i}` }))
    return new Response(JSON.stringify({ data }), { status: 200 })
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('fetchAllRows', () => {
  it('pages up to the maxRows it is given', async () => {
    const rows = await fetchAllRows({ dimensions: ['date'] }, 'or_test', 20_000)
    expect(rows).toHaveLength(20_000)
    expect(offsets.at(-1)).toBe(19_500)
  })

  it('sends the pageSize it is given as the limit and advances the offset by it (the topics fetcher: 5,000 up to 50,000)', async () => {
    const rows = await fetchAllRows({ dimensions: ['prompt_id'] }, 'or_test', 50_000, 5_000)
    expect(rows).toHaveLength(50_000)
    expect(new Set(limits)).toEqual(new Set([5_000]))
    expect(offsets).toEqual(Array.from({ length: 10 }, (_, i) => i * 5_000))
  })

  it('reads 8,700 rows (Renaissance per window) in 2 pages of 5,000, stopping at the short page', async () => {
    total = 8_700
    const rows = await fetchAllRows({ dimensions: ['prompt_id'] }, 'or_test', 50_000, 5_000)
    expect(rows).toHaveLength(8_700)
    expect(offsets).toEqual([0, 5_000])
  })

  it('stops at 10,000 rows without one (the v1 call)', async () => {
    const rows = await fetchAllRows({ dimensions: ['date'] }, 'or_test')
    expect(rows).toHaveLength(10_000)
    expect(offsets.at(-1)).toBe(9_500)
  })
})
