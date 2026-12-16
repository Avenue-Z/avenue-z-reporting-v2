import { describe, expect, test } from 'vitest'
import { botVsHumanState, computeBotVsHumanScatter, crawlerChartInputs, formatLogTick, fromLogAxis, humanSessionsFilter, logAxis, logTicks, toLogAxis } from './bot-vs-human-scatter'
import { AI_REFERRER_DOMAINS, isAiSource } from '@/lib/constants'

describe('computeBotVsHumanScatter maxPoints', () => {
  // 10 pages: /p0..p9 with bots = humans = i. /p0 has no traffic and is left out.
  const pathBots = new Map(Array.from({ length: 10 }, (_, i) => [`/p${i}`, i] as [string, number]))
  const pathHumans = new Map(Array.from({ length: 10 }, (_, i) => [`/p${i}`, i] as [string, number]))

  test('keeps medians, quadrants and the page count over every page', () => {
    const all = computeBotVsHumanScatter({ pathBots, pathHumans })
    const capped = computeBotVsHumanScatter({ pathBots, pathHumans, maxPoints: 4 })
    expect(capped.points).toHaveLength(4)
    expect(capped.totalPages).toBe(9)
    expect(capped.medianBot).toBe(all.medianBot)
    expect(capped.medianHuman).toBe(all.medianHuman)
    // Quadrants come from the full-population medians, not the drawn subset.
    for (const p of capped.points) expect(p.quadrant).toBe(all.points.find((q) => q.path === p.path)!.quadrant)
  })

  test('every quadrant keeps its share, so the quiet bottom left is still drawn', () => {
    // 9 pages: 5 at or under both medians (bottom left), 4 busy (top right).
    const capped = computeBotVsHumanScatter({ pathBots, pathHumans, maxPoints: 4 })
    const byQ = (q: string) => capped.points.filter((p) => p.quadrant === q).map((p) => p.path)
    expect(byQ('low-bot-low-human')).toEqual(['/p5', '/p4']) // 5/9 of 4 = 2.2 → 2, busiest first
    expect(byQ('high-bot-high-human')).toEqual(['/p9', '/p8']) // 4/9 of 4 = 1.8 → 2
  })

  test('at a realistic scale the sample mirrors the quadrant sizes', () => {
    // 3,000 pages, about half of them quiet on both axes (as on avenuez.com).
    const bots = new Map<string, number>()
    const humans = new Map<string, number>()
    for (let i = 0; i < 3000; i++) {
      bots.set(`/p${i}`, i % 7 === 0 ? 0 : (i * 37) % 50)
      humans.set(`/p${i}`, (i * 53) % 40)
    }
    const all = computeBotVsHumanScatter({ pathBots: bots, pathHumans: humans })
    const capped = computeBotVsHumanScatter({ pathBots: bots, pathHumans: humans, maxPoints: 1000 })
    expect(capped.points).toHaveLength(1000)
    for (const q of ['low-bot-low-human', 'low-bot-high-human', 'high-bot-low-human', 'high-bot-high-human']) {
      const share = all.points.filter((p) => p.quadrant === q).length / all.totalPages
      const drawn = capped.points.filter((p) => p.quadrant === q).length / 1000
      expect(Math.abs(drawn - share)).toBeLessThan(0.002)
    }
  })

  test('ties on traffic break by path so the drawn set is stable', () => {
    const tied = new Map([['/b', 1], ['/a', 1], ['/c', 1]])
    const r = computeBotVsHumanScatter({ pathBots: tied, pathHumans: new Map(), maxPoints: 2 })
    expect(r.points.map((p) => p.path)).toEqual(['/a', '/b'])
  })

  test('no cap, or a cap above the page count, returns every page', () => {
    expect(computeBotVsHumanScatter({ pathBots, pathHumans }).points).toHaveLength(9)
    expect(computeBotVsHumanScatter({ pathBots, pathHumans, maxPoints: 50 }).points).toHaveLength(9)
  })

  test('the empty state is judged on every page, not the drawn sample', () => {
    // Thomas's case: 800 crawled pages, 1,100 busier pages no AI bot visited.
    const bots = new Map(Array.from({ length: 800 }, (_, i) => [`/crawled${i}`, 1] as [string, number]))
    const humans = new Map<string, number>([
      ...Array.from({ length: 800 }, (_, i) => [`/crawled${i}`, 1] as [string, number]),
      ...Array.from({ length: 1100 }, (_, i) => [`/busy${i}`, 100] as [string, number]),
    ])
    const r = computeBotVsHumanScatter({ pathBots: bots, pathHumans: humans, maxPoints: 1000 })
    expect(r.anyBots).toBe(true)
    expect(botVsHumanState(r)).toBe('ok')
  })
})

describe('humanSessionsFilter', () => {
  test('excludes exactly the sources isAiSource flags', () => {
    const exprs = humanSessionsFilter()?.notExpression?.orGroup?.expressions ?? []
    expect(exprs).toHaveLength(AI_REFERRER_DOMAINS.length)
    // Simulate GA4's case-insensitive CONTAINS over the OR group.
    const excluded = (source: string) => exprs.some((e) =>
      source.toLowerCase().includes(String(e.filter?.stringFilter?.value).toLowerCase()))
    for (const s of ['chatgpt.com', 'ChatGPT.com', 'perplexity.ai', 'google', '(direct)', 'bing', 'news.ycombinator.com']) {
      expect(excluded(s)).toBe(isAiSource(s))
    }
  })
})

describe('crawlerChartInputs', () => {
  const ok = (from: string, to: string) => ({ status: 'ok' as const, domain: 'acme.com', byPath: { '/a': 1 }, from, to })

  test('the GA4 human axis covers exactly the crawler days', () => {
    expect(crawlerChartInputs(ok('2026-11-08', '2026-12-07'), '2026-11-08', '2026-12-07')).toEqual({
      state: 'ok', from: null, to: null, humanRange: '2026-11-08,2026-12-07', domain: 'acme.com',
    })
    // Tracking began inside the range: both axes start there, and the chart notes it.
    expect(crawlerChartInputs(ok('2026-03-12', '2026-06-30'), '2026-01-01', '2026-06-30')).toEqual({
      state: 'ok', from: '2026-03-12', to: null, humanRange: '2026-03-12,2026-06-30', domain: 'acme.com',
    })
    // The feed stopped inside the range: both axes stop there, and the chart notes it.
    expect(crawlerChartInputs(ok('2026-11-08', '2026-11-20'), '2026-11-08', '2026-12-07')).toEqual({
      state: 'ok', from: null, to: '2026-11-20', humanRange: '2026-11-08,2026-11-20', domain: 'acme.com',
    })
  })

  test('no crawler chart means no GA4 query and no link domain', () => {
    const none = { humanRange: null, domain: '' }
    expect(crawlerChartInputs(null, '2026-11-08', '2026-12-07')).toEqual({ ...none, state: 'error', from: null, to: null })
    expect(crawlerChartInputs({ status: 'not-connected' }, '2026-11-08', '2026-12-07')).toEqual({ ...none, state: 'not-connected', from: null, to: null })
    expect(crawlerChartInputs({ status: 'no-data' }, '2026-11-08', '2026-12-07')).toEqual({ ...none, state: 'no-data', from: null, to: null })
    expect(crawlerChartInputs({ status: 'not-tracked-yet', trackedFrom: '2026-03-12' }, '2026-01-01', '2026-01-31'))
      .toEqual({ ...none, state: 'not-tracked-yet', from: '2026-03-12', to: null })
    expect(crawlerChartInputs({ status: 'stopped', trackedTo: '2026-10-15' }, '2026-11-08', '2026-12-07'))
      .toEqual({ ...none, state: 'stopped', from: null, to: '2026-10-15' })
  })
})

describe('log axes', () => {
  test('0 sits on the axis and the position round-trips to the raw count', () => {
    expect(toLogAxis(0)).toBe(0)
    expect(toLogAxis(9)).toBe(1)
    expect(toLogAxis(99)).toBe(2)
    for (const v of [0, 1, 2, 3, 10, 57, 999, 3_208, 6_000, 123_456]) expect(fromLogAxis(toLogAxis(v))).toBe(v)
    expect(toLogAxis(-5)).toBe(0) // never below the axis
  })

  test('ticks run 0, 1, 10, … up to the first power of ten at or above the max', () => {
    expect(logTicks(0)).toEqual([0, 1])
    expect(logTicks(1)).toEqual([0, 1])
    expect(logTicks(2)).toEqual([0, 1, 10])
    expect(logTicks(3_208)).toEqual([0, 1, 10, 100, 1_000, 10_000])
    expect(logTicks(10_000)).toEqual([0, 1, 10, 100, 1_000, 10_000])
  })

  test('tick labels are short', () => {
    expect([0, 1, 10, 100, 1_000, 10_000, 100_000, 1_000_000].map(formatLogTick))
      .toEqual(['0', '1', '10', '100', '1k', '10k', '100k', '1M'])
  })

  test('every tick label matches its own position', () => {
    for (const t of logTicks(1_000_000)) expect(formatLogTick(fromLogAxis(toLogAxis(t)))).toBe(formatLogTick(t))
  })

  test('the axis ends just past the busiest page, with the powers of ten inside it', () => {
    const labels = (max: number) => logAxis(max).ticks.map((t) => formatLogTick(fromLogAxis(t)))
    // 1,001 used to run to 10k, leaving most of a decade empty.
    expect(labels(1_001)).toEqual(['0', '1', '10', '100', '1k'])
    expect(fromLogAxis(logAxis(1_001).top)).toBeLessThan(2_000)
    expect(labels(3_208)).toEqual(['0', '1', '10', '100', '1k'])
    expect(labels(10_000)).toEqual(['0', '1', '10', '100', '1k', '10k'])
    // Near-empty charts still run to 10, so they get three ticks, not just 0 and 1.
    for (const max of [0, 1, 3, 8, 9, 10]) expect(labels(max)).toEqual(['0', '1', '10'])
    for (const max of [0, 1, 3, 8, 9, 10, 1_001, 3_208, 6_000, 10_000]) expect(logAxis(max).top).toBeGreaterThanOrEqual(toLogAxis(max)) // busiest page always on the chart
  })
})
