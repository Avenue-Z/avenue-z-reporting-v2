// lib/aeo/cited-urls.test.ts
import { describe, it, expect } from 'vitest'
import {
  joinWindows,
  windowTooLong,
  windowsTooLong,
  emptyCitedUrls,
  type UrlWindow,
  type UrlWindowRow,
} from './cited-urls'

function row(key: string, o: Partial<UrlWindowRow> = {}): UrlWindowRow {
  return {
    key,
    url: `https://example.com/${key}`,
    title: null,
    sourceType: 'third_party',
    sourceLabel: 'example.com',
    pageType: null,
    answersUsing: 10,
    citations: 10,
    ...o,
  }
}

function win(rows: UrlWindowRow[], o: Partial<UrlWindow> = {}): UrlWindow {
  return { rows, totalAnswers: 100, totalCitations: 100, complete: true, ...o }
}

describe('joinWindows', () => {
  // Thomas, #582: a 400-answer window against an incomplete 40-answer one showed "New" for the URLs it lacked.
  // Thomas, #582 round 2: a 40-answer partial current window against a complete one still printed 50% vs 10%.
  it('an incomplete current window gives dashes on every row too', () => {
    const current = win([row('a', { answersUsing: 20 }), row('b')], { totalAnswers: 40, complete: false })
    const prior = win([row('a', { answersUsing: 40 })], { totalAnswers: 400 })
    const r = joinWindows('peec', current, prior)
    expect(r.compared).toBe(true)
    for (const x of r.rows) expect(x.prior).toEqual({ usedPct: null, citationRate: null })
  })

  it('an incomplete comparison window gives dashes on every row, matched or not', () => {
    const current = win([row('a'), row('b'), row('c')], { totalAnswers: 400 })
    const prior = win([row('a', { answersUsing: 4 })], { totalAnswers: 40, complete: false })
    const r = joinWindows('peec', current, prior)
    expect(r.compared).toBe(true)
    expect(r.complete).toBe(false)
    for (const x of r.rows) expect(x.prior).toEqual({ usedPct: null, citationRate: null })
  })

  it('an empty comparison window gives dashes, not New', () => {
    const r = joinWindows('peec', win([row('a'), row('b')]), { rows: [], totalAnswers: 0, totalCitations: 0, complete: true })
    expect(r.compared).toBe(true)
    for (const x of r.rows) {
      expect(x.prior).not.toBeNull()
      expect(x.prior?.usedPct).toBeNull()
    }
  })

  it('computes used % and rate', () => {
    const r = joinWindows('peec', win([row('a', { answersUsing: 50, citations: 75 })], { totalAnswers: 200 }), null)
    expect(r.rows[0].usedPct).toBe(25)
    expect(r.rows[0].citationRate).toBe(1.5)
  })

  it('marks rows missing from prior as new', () => {
    const cur = win([row('a'), row('b')])
    const prior = win([row('a', { answersUsing: 20 })], { totalAnswers: 50 })
    const r = joinWindows('peec', cur, prior)
    const a = r.rows.find((x) => x.key === 'a')!
    const b = r.rows.find((x) => x.key === 'b')!
    expect(r.compared).toBe(true)
    expect(b.prior).toBeNull()
    expect(a.prior?.usedPct).toBe(40)
    const none = joinWindows('peec', cur, null)
    expect(none.compared).toBe(false)
    expect(none.rows.every((x) => x.prior === null)).toBe(true)
  })

  it('zero denominators give null', () => {
    const r = joinWindows(
      'peec',
      win([row('a', { answersUsing: 0, citations: 4 })], { totalAnswers: 0 }),
      null,
    )
    expect(r.rows[0].usedPct).toBeNull()
    expect(r.rows[0].citationRate).toBeNull()
    const r2 = joinWindows('peec', win([row('a', { answersUsing: 0, citations: 4 })]), null)
    expect(r2.rows[0].usedPct).toBe(0)
    expect(r2.rows[0].citationRate).toBeNull()
  })

  it('ranks and ties are deterministic', () => {
    const r = joinWindows(
      'peec',
      win([
        row('c', { citations: 5 }),
        row('b', { citations: 9 }),
        row('a', { citations: 9 }),
        row('z', { answersUsing: 30 }),
      ]),
      null,
    )
    expect(r.rows.map((x) => x.key)).toEqual(['z', 'a', 'b', 'c'])
    expect(r.rows.map((x) => x.rank)).toEqual([1, 2, 3, 4])
  })

  it('cap keeps every own row', () => {
    // totalAnswers 10000, so usedPct = answersUsing / 100. Integer answersUsing, all distinct.
    const rows: UrlWindowRow[] = []
    for (let i = 0; i < 600; i++) {
      rows.push(row(`t${String(i).padStart(3, '0')}`, { answersUsing: 9000 - i * 10 }))
    }
    // t000..t548 (3520 and up) rank 1..549; own rows sit just below t548 and above t549 (3510).
    for (let i = 0; i < 3; i++) {
      rows.push(row(`own${i}`, { sourceType: 'own', answersUsing: 3515 - i }))
    }
    const r = joinWindows('peec', win(rows, { totalAnswers: 10000 }), null, { cap: 500 })
    expect(r.rows).toHaveLength(503)
    expect(r.totalRows).toBe(603)
    const own = r.rows.filter((x) => x.sourceType === 'own')
    expect(own.map((x) => x.rank)).toEqual([550, 551, 552])
  })

  it('own rows below the cap are themselves capped', () => {
    const rows: UrlWindowRow[] = []
    for (let i = 0; i < 10; i++) rows.push(row(`t${i}`, { answersUsing: 100 - i }))
    for (let i = 0; i < 5; i++) rows.push(row(`own${i}`, { sourceType: 'own', answersUsing: 50 - i }))
    const r = joinWindows('peec', win(rows, { totalAnswers: 1000 }), null, { cap: 3, ownExtraCap: 2 })
    expect(r.rows.map((x) => x.key)).toEqual(['t0', 't1', 't2', 'own0', 'own1'])
    expect(r.totalRows).toBe(15)
  })

  it('complete needs both windows', () => {
    expect(joinWindows('peec', win([]), win([], { complete: false })).complete).toBe(false)
    expect(joinWindows('peec', win([]), null).complete).toBe(true)
  })

  it('page type follows the provider', () => {
    expect(joinWindows('peec', win([]), null).hasPageType).toBe(true)
    expect(joinWindows('profound', win([]), null).hasPageType).toBe(false)
    expect(emptyCitedUrls('profound').hasPageType).toBe(false)
  })
})

describe('windowsTooLong', () => {
  // Thomas, #582: custom:2025-01-01,2025-04-02 is 92 days; its year-ago window 2024-01-01..2024-04-02 is 93.
  it('lets a year-ago comparison window carry 29 February', () => {
    expect(windowsTooLong({ startDate: '2025-01-01', endDate: '2025-04-02' }, { startDate: '2024-01-01', endDate: '2024-04-02' })).toBe(false)
  })
  it('refuses a comparison window two days over, and the page window one day over', () => {
    expect(windowsTooLong({ startDate: '2025-01-01', endDate: '2025-04-02' }, { startDate: '2024-01-01', endDate: '2024-04-03' })).toBe(true)
    expect(windowsTooLong({ startDate: '2025-01-01', endDate: '2025-04-03' }, null)).toBe(true)
    expect(windowsTooLong({ startDate: '2025-01-01', endDate: '2025-04-02' }, null)).toBe(false)
  })
})

describe('windowTooLong', () => {
  it('counts days inclusively against 92', () => {
    expect(windowTooLong({ startDate: '2026-01-01', endDate: '2026-04-02' })).toBe(false)
    expect(windowTooLong({ startDate: '2026-01-01', endDate: '2026-04-03' })).toBe(true)
  })

  it('fails closed on malformed or inverted windows', () => {
    expect(windowTooLong({ startDate: 'banana', endDate: '2026-03-01' })).toBe(true)
    expect(windowTooLong({ startDate: '2026-03-01', endDate: 'banana' })).toBe(true)
    expect(windowTooLong({ startDate: '2026-13-45', endDate: '2026-03-01' })).toBe(true)
    expect(windowTooLong({ startDate: '2026-03-02', endDate: '2026-03-01' })).toBe(true)
    expect(windowTooLong({ startDate: '2026-03-01', endDate: '2026-03-01' })).toBe(false)
  })
})
