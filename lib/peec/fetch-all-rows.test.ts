import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Test-gap hunt (slice 2): fetchAllRows has a `maxRows` ceiling and a `pageSize`, so section 02's YTD trend (29 brands x 365 days
 * passes 10,000 rows in late December) is not cut. Only `fetch` is faked, so this runs the real paging loop; a call with
 * neither argument pages by 10,000 up to 100,000 rows.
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
  it('pages up to the maxRows it is given, by the default page of 10,000', async () => {
    const rows = await fetchAllRows({ dimensions: ['date'] }, 'or_test', 20_000)
    expect(rows).toHaveLength(20_000)
    expect(offsets).toEqual([0, 10_000])
  })

  it('sends the pageSize it is given as the limit and advances the offset by it (5,000 up to 50,000)', async () => {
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

})

describe('fetchAllRows reads a list whole (Task 2)', () => {
  it('16,168 rows (344 days x 47 brands) is two requests, offsets 0 and 10,000, every row returned', async () => {
    total = 16_168
    const rows = await fetchAllRows({ dimensions: ['date'] }, 'or_test')
    expect(rows).toHaveLength(16_168)
    expect(offsets).toEqual([0, 10_000])
    expect(new Set(limits)).toEqual(new Set([10_000]))
  })

  it('exactly 10,000 rows sends one more request, which returns none', async () => {
    total = 10_000
    const rows = await fetchAllRows({ dimensions: ['date'] }, 'or_test')
    expect(rows).toHaveLength(10_000)
    expect(offsets).toEqual([0, 10_000])
  })

  it('stops at the 100,000-row ceiling when the list is longer', async () => {
    const rows = await fetchAllRows({ dimensions: ['date'] }, 'or_test')
    expect(rows).toHaveLength(100_000)
    expect(offsets.at(-1)).toBe(90_000)
  })

  it('does not log, even at the ceiling (each caller warns, naming its client)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await fetchAllRows({ dimensions: ['date'] }, 'or_test')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('fetchAllRows fills the measures Peec leaves out of unmentioned rows', () => {
  it('sets position_sum, position_count, sentiment_sum, sentiment_count and share_of_voice to 0 when absent, and leaves present values alone', async () => {
    const absent = { brand: { id: 'b', name: 'B' }, visibility_count: 0, visibility_total: 30 }
    const present = { brand: { id: 'b', name: 'B' }, visibility_count: 3, visibility_total: 30, position_sum: 6, position_count: 3, sentiment_sum: 180, sentiment_count: 3, share_of_voice: 0.2 }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [absent, present] }), { status: 200 })))
    const [a, p] = await fetchAllRows({ dimensions: ['prompt_id'] }, 'or_test')
    expect(a).toMatchObject({ position_sum: 0, position_count: 0, sentiment_sum: 0, sentiment_count: 0, share_of_voice: 0, visibility_count: 0, visibility_total: 30 })
    expect(p).toMatchObject({ position_sum: 6, position_count: 3, sentiment_sum: 180, sentiment_count: 3, share_of_voice: 0.2 })
  })

  it('does not default visibility_count or visibility_total: their absence stays visible', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [{ brand: { id: 'b', name: 'B' } }] }), { status: 200 })))
    const [r] = await fetchAllRows({ dimensions: ['prompt_id'] }, 'or_test')
    expect(r.visibility_count).toBeUndefined()
    expect(r.visibility_total).toBeUndefined()
  })
})

describe('fetchAllRows fills share_of_voice only on an unmentioned row', () => {
  it('leaves a mentioned row without share_of_voice as sent, so a renamed field shows as missing, not as 0%', async () => {
    const mentionedNoSov = { brand: { id: 'b', name: 'B' }, visibility_count: 3, visibility_total: 30 }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [mentionedNoSov] }), { status: 200 })))
    const [r] = await fetchAllRows({ dimensions: ['prompt_id'] }, 'or_test')
    expect(r.share_of_voice).toBeUndefined()
    // The position and sentiment fields are filled on every row: a count of 0 means no position is known.
    expect(r).toMatchObject({ position_sum: 0, position_count: 0, sentiment_sum: 0, sentiment_count: 0 })
  })
})
