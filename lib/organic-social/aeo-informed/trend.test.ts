// lib/organic-social/aeo-informed/trend.test.ts
// The competitor chart's rule (spec docs/superpowers/specs/2026-12-28-aeo-tab-concept-rebuild.md, R9), on made-up chats.
import { describe, expect, it } from 'vitest'
import { TREND_COMPETITORS, buildTrend, flattenTrend } from './trend'
import { buildUsedAsSource } from './graphs'
import { eachDay } from './windows'
import type { BrandChannels } from './ownership'
import type { PeecUrlRow } from './types'

const ALL = ['linkedin', 'facebook', 'youtube']
const brand = (id: string, name: string, isOwn = false): BrandChannels => ({ id, name, isOwn, platforms: ALL })
const OWN = brand('b_own', 'Example', true)
const row = (channel: string, date: string, chat: string, over: Partial<PeecUrlRow> = {}): PeecUrlRow => ({
  url: `https://www.linkedin.com/posts/${channel}-${date}`, classification: null, title: null, channel_title: channel, citation_count: 0, retrieval_count: 1, citation_position: null,
  citation_position_sum: 0, citation_position_count: 0, mentioned_brands: [], date, chat: { id: chat }, ...over,
})
const FROM = '2026-11-01'
const chats = (perDay: number, skip: (d: string) => boolean = () => false) => new Map(eachDay({ start: FROM, end: '2026-11-30' }).filter((d) => !skip(d)).map((d) => [d, perDay]))
const run = (brands: BrandChannels[], rows: PeecUrlRow[], o: { weeks?: number; asOf?: string; chatsByDay?: Map<string, number> } = {}) =>
  buildTrend({ brands, rows, chatsByDay: o.chatsByDay ?? chats(1), from: FROM, weeks: o.weeks ?? 2, asOf: o.asOf ?? '2026-11-30' })
const names = (t: ReturnType<typeof run>) => t.series.map((s) => s.name)

describe('the share', () => {
  it('counts a chat once per brand and week, over every chat that week', () => {
    const rows = [row('Example', '2026-11-01', 'c1'), row('Example Life', '2026-11-02', 'c1'), row('Example', '2026-11-03', 'c2'), row('Acme', '2026-11-08', 'c3')]
    expect(run([OWN, brand('b_acme', 'Acme')], rows, { chatsByDay: chats(2) })).toEqual({
      weeks: [{ start: '2026-11-01', end: '2026-11-07', partial: false }, { start: '2026-11-08', end: '2026-11-14', partial: false }],
      series: [
        { brandId: 'b_own', name: 'Example', isOwn: true, values: [2 / 14, 0] },
        { brandId: 'b_acme', name: 'Acme', isOwn: false, values: [0, 1 / 14] },
      ],
    })
  })
  it('a week with chats and no use is 0; a week with no chats is empty, for every brand', () => {
    const t = run([OWN, brand('b_acme', 'Acme')], [row('Example', '2026-11-01', 'c1'), row('Acme', '2026-11-01', 'c1')], { weeks: 3, chatsByDay: chats(1, (d) => d >= '2026-11-08' && d <= '2026-11-14') })
    expect(t.series.map((s) => s.values)).toEqual([[1 / 7, null, 0], [1 / 7, null, 0]])
  })
  it('a week that crosses the last day is partial and stops there', () => {
    const t = run([OWN], [row('Example', '2026-11-08', 'c1'), row('Example', '2026-11-12', 'c2')], { asOf: '2026-11-10' })
    expect(t.weeks[1]).toEqual({ start: '2026-11-08', end: '2026-11-14', partial: true })
    expect(t.series[0].values).toEqual([0, 1 / 3])
  })
  it('a retrieval of 0, and a platform the chart does not name, count for nothing', () => {
    const fb = row('Acme', '2026-11-01', 'c1', { url: 'https://www.facebook.com/acme/posts/1' })
    expect(names(run([OWN, brand('b_acme', 'Acme')], [fb, row('Acme', '2026-11-01', 'c2', { retrieval_count: 0 })]))).toEqual(['Example'])
  })
})

describe('the lines', () => {
  it('the client is there, all empty, when it was never used, even when a competitor was', () => {
    const t = run([brand('b_acme', 'Acme'), OWN], [row('Acme', '2026-11-01', 'c1')])
    expect(t.series).toEqual([{ brandId: 'b_own', name: 'Example', isOwn: true, values: [null, null] }, { brandId: 'b_acme', name: 'Acme', isOwn: false, values: [1 / 7, 0] }])
  })
  it('competitors come most chats first, then by name', () => {
    const rows = [row('Zed', '2026-11-01', 'c1'), row('Acme', '2026-11-01', 'c1'), row('Globex', '2026-11-01', 'c1'), row('Globex', '2026-11-02', 'c2')]
    expect(names(run([OWN, brand('z', 'Zed'), brand('g', 'Globex'), brand('a', 'Acme')], rows))).toEqual(['Example', 'Globex', 'Acme', 'Zed'])
  })
  it('at most five, and one never used is left out', () => {
    const others = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'].map((n) => brand(n, n))
    const rows = others.slice(0, 6).flatMap((b, i) => Array.from({ length: 6 - i }, (_, k) => row(b.name, '2026-11-01', `c${k}`)))
    expect(TREND_COMPETITORS).toBe(5)
    expect(names(run([OWN, ...others], rows))).toEqual(['Example', 'A1', 'A2', 'A3', 'A4', 'A5'])
    expect(names(run([OWN, ...others.slice(5)], rows))).toEqual(['Example', 'A6'])
  })
  it("the client's values are the used-as-source graph's, for the same input", () => {
    const rows = [row('Example', '2026-11-01', 'c1'), row('Example', '2026-11-09', 'c2'), row('Acme', '2026-11-09', 'c2')]
    const i = { brands: [OWN, brand('b_acme', 'Acme')], rows, chatsByDay: chats(3), from: FROM, weeks: 5, asOf: '2026-11-30' }
    expect(buildTrend(i).series[0].values).toEqual(buildUsedAsSource({ ...i, ownBrandId: 'b_own', ownBrandName: 'Example' }).map((p) => p.value))
  })
})

it('flattenTrend lays it out one row per brand and week', () => {
  const t = run([OWN], [row('Example', '2026-11-01', 'c1')])
  expect(flattenTrend(t)).toEqual([
    { brandId: 'b_own', series: 'Example', isOwn: true, weekStart: '2026-11-01', weekEnd: '2026-11-07', value: 1 / 7, partial: false },
    { brandId: 'b_own', series: 'Example', isOwn: true, weekStart: '2026-11-08', weekEnd: '2026-11-14', value: 0, partial: false },
  ])
})
