import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Test-gap hunt (slice 2): fetchAllRows gained a `maxRows` ceiling for section 02's YTD trend (29 brands x 365 days passes
 * v1's 10,000 in late December). Only `fetch` is faked, so this runs the real paging loop; v1's call (no ceiling) still stops
 * at 10,000.
 */
import { fetchAllRows } from './client'

let offsets: number[]
beforeEach(() => {
  vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'skc-test')
  offsets = []
  // Every page is full, so only the ceiling stops the loop.
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { body?: string }) => {
    const body = JSON.parse(init!.body!) as { offset: number; limit: number }
    offsets.push(body.offset)
    const data = Array.from({ length: body.limit }, (_, i) => ({ brand: { id: 'b', name: 'B' }, date: `d${body.offset + i}` }))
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

  it('stops at 10,000 rows without one (the v1 call)', async () => {
    const rows = await fetchAllRows({ dimensions: ['date'] }, 'or_test')
    expect(rows).toHaveLength(10_000)
    expect(offsets.at(-1)).toBe(9_500)
  })
})
