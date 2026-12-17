// @vitest-environment node
import { describe, expect, test, vi, beforeEach } from 'vitest'
import type { PaidMediaGoal } from '@/lib/db/schema'

const h = vi.hoisted(() => ({ rows: [] as unknown[], select: vi.fn(), where: vi.fn() }))
vi.mock('@/lib/db/client', () => ({
  db: {
    select: () => { h.select(); return { from: () => ({ where: (w: unknown) => { h.where(w); return Promise.resolve(h.rows) } }) } },
  },
}))

import { getGoals, goalStatus, goalTarget, pacing, prorate, PACING_BAND, WATCH_BAND } from './goals'

const goal = (over: Partial<PaidMediaGoal>): PaidMediaGoal => ({
  id: 'g', clientId: 'c', month: '2026-11-01', channel: null, metric: 'spend_budget', kind: 'goal',
  target: 30000, direction: 'lower', ...over,
})

describe('prorate', () => {
  test('a November budget of 30,000 prorates to 10,000 for the first ten days', () => {
    expect(prorate([goal({})], 'spend_budget', null, { start: '2026-11-01', end: '2026-11-10' })).toBe(10000)
  })
  test('a span over two months sums both shares', () => {
    const goals = [goal({}), goal({ month: '2026-12-01', target: 31000 })]
    // Nov 21-30 = 10 of 30 days, Dec 1-15 = 15 of 31 days
    expect(prorate(goals, 'spend_budget', null, { start: '2026-11-21', end: '2026-12-15' })).toBeCloseTo(10000 + 15000, 6)
  })
  test('null when any touched month has no budget row', () => {
    expect(prorate([goal({})], 'spend_budget', null, { start: '2026-11-21', end: '2026-12-15' })).toBeNull()
    expect(prorate([], 'spend_budget', null, { start: '2026-11-01', end: '2026-11-10' })).toBeNull()
  })
  test('an empty span is null', () => {
    expect(prorate([goal({})], 'spend_budget', null, { start: '2026-11-10', end: '2026-11-01' })).toBeNull()
  })
  test('a channel never falls back to the client-wide row, and vice versa', () => {
    const span = { start: '2026-11-01', end: '2026-11-30' }
    expect(prorate([goal({})], 'spend_budget', 'meta', span)).toBeNull()
    expect(prorate([goal({ channel: 'meta', target: 5000 })], 'spend_budget', null, span)).toBeNull()
    expect(prorate([goal({ channel: 'meta', target: 5000 })], 'spend_budget', 'meta', span)).toBe(5000)
  })
})

describe('pacing', () => {
  test('18,000 spent by Nov 15 against 30,000 is over', () => {
    const p = pacing('2026-11-01', '2026-11-15', 30000, 18000, 90000, 3)
    expect(p.expected).toBe(15000)
    expect(p.projected).toBe(36000)
    expect(p.status).toBe('over')
    expect(p.spendShareOfRevenue).toBeCloseTo(0.2)
    expect(p.merGuardrail).toBeCloseTo(1 / 3)
  })
  test('under, on pace and the band edge', () => {
    expect(pacing('2026-11-01', '2026-11-15', 30000, 12000, null, null).status).toBe('under')
    expect(pacing('2026-11-01', '2026-11-15', 30000, 15500, null, null).status).toBe('on_pace')
    expect(pacing('2026-11-01', '2026-11-15', 30000, 15000 * (1 + PACING_BAND), null, null).status).toBe('on_pace')
  })
  test('no budget', () => {
    expect(pacing('2026-11-01', '2026-11-15', null, 5, null, null).status).toBe('no_budget')
  })
  test('null spend: projected null, status compares as 0', () => {
    const p = pacing('2026-11-01', '2026-11-15', 30000, null, 1000, 2)
    expect(p.projected).toBeNull()
    expect(p.spend).toBeNull()
    expect(p.status).toBe('under')
    expect(p.spendShareOfRevenue).toBeNull()
  })
  test('zero denominators give null, never NaN or Infinity', () => {
    const p = pacing('2026-11-01', '2026-11-15', 30000, 100, 0, 0)
    expect(p.spendShareOfRevenue).toBeNull()
    expect(p.merGuardrail).toBeNull()
  })
})

describe('goalStatus', () => {
  test('bands', () => {
    expect(WATCH_BAND).toBe(0.1)
    expect(goalStatus(3.5, 3.2, 'higher')).toBe('on_track')
    expect(goalStatus(3.2, 3.2, 'higher')).toBe('on_track')
    expect(goalStatus(3.0, 3.2, 'higher')).toBe('watch')
    expect(goalStatus(2.5, 3.2, 'higher')).toBe('off_track')
    expect(goalStatus(40, 45, 'lower')).toBe('on_track')
    expect(goalStatus(47, 45, 'lower')).toBe('watch')
    expect(goalStatus(60, 45, 'lower')).toBe('off_track')
  })
  test('no_goal when no target is set', () => {
    expect(goalStatus(40, null, 'lower')).toBe('no_goal')
    expect(goalStatus(null, null, 'higher')).toBe('no_goal')
  })
  test('no_data when a goal is set but the value is missing', () => {
    expect(goalStatus(null, 3, 'higher')).toBe('no_data')
  })
})

describe('goalTarget', () => {
  const all = goal({ metric: 'roas', target: 3, direction: 'higher' })
  const meta = goal({ metric: 'roas', channel: 'meta', target: 4, direction: 'higher' })
  test('a NULL channel goal is the client-wide one; a channel has only its own row, never the client-wide one (spec 7.1)', () => {
    expect(goalTarget([all, meta], 'roas', null, '2026-11-01')).toEqual({ target: 3, direction: 'higher' })
    expect(goalTarget([all, meta], 'roas', 'meta', '2026-11-01')).toEqual({ target: 4, direction: 'higher' })
    expect(goalTarget([all, meta], 'roas', 'google-ads', '2026-11-01')).toBeNull()
    expect(goalTarget([all], 'roas', 'meta', '2026-11-01')).toBeNull()
  })
  test('null when nothing matches the metric or month', () => {
    expect(goalTarget([all], 'cpa', null, '2026-11-01')).toBeNull()
    expect(goalTarget([all], 'roas', null, '2026-12-01')).toBeNull()
  })
})

describe('getGoals', () => {
  beforeEach(() => { h.select.mockClear(); h.rows = [] })
  test('an empty months list returns [] without querying', async () => {
    expect(await getGoals('c', [])).toEqual([])
    expect(h.select).not.toHaveBeenCalled()
  })
  test('queries once and returns the rows', async () => {
    h.rows = [goal({})]
    expect(await getGoals('c', ['2026-11-01'])).toEqual(h.rows)
    expect(h.select).toHaveBeenCalledTimes(1)
  })
})
