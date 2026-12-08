import { describe, expect, test } from 'vitest'
import { computeBotVsHumanScatter, crawlerChartInputs, humanSessionsFilter } from './bot-vs-human-scatter'
import { AI_REFERRER_DOMAINS, isAiSource } from '@/lib/constants'

describe('computeBotVsHumanScatter maxPoints', () => {
  // 10 pages: /p0..p9, bots = i, humans = 10 - i except the busiest few.
  const pathBots = new Map(Array.from({ length: 10 }, (_, i) => [`/p${i}`, i] as [string, number]))
  const pathHumans = new Map(Array.from({ length: 10 }, (_, i) => [`/p${i}`, i] as [string, number]))

  test('draws only the busiest pages but keeps medians over every page', () => {
    const all = computeBotVsHumanScatter({ pathBots, pathHumans })
    const capped = computeBotVsHumanScatter({ pathBots, pathHumans, maxPoints: 3 })
    expect(capped.points.map((p) => p.path)).toEqual(['/p9', '/p8', '/p7'])
    expect(capped.medianBot).toBe(all.medianBot)
    expect(capped.medianHuman).toBe(all.medianHuman)
    // Quadrants come from the full-population medians, not the drawn subset.
    expect(capped.points.every((p) => p.quadrant === 'high-bot-high-human')).toBe(true)
  })

  test('ties on traffic break by path so the drawn set is stable', () => {
    const tied = new Map([['/b', 1], ['/a', 1], ['/c', 1]])
    const r = computeBotVsHumanScatter({ pathBots: tied, pathHumans: new Map(), maxPoints: 2 })
    expect(r.points.map((p) => p.path)).toEqual(['/a', '/b'])
  })

  test('no cap, or a cap above the page count, returns every page', () => {
    expect(computeBotVsHumanScatter({ pathBots, pathHumans }).points).toHaveLength(9) // /p0 has 0 + 0
    expect(computeBotVsHumanScatter({ pathBots, pathHumans, maxPoints: 50 }).points).toHaveLength(9)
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

describe('crawlerChartInputs (page wiring)', () => {
  const ok = (from: string) => ({ status: 'ok' as const, domain: 'acme.com', byPath: { '/a': 1 }, from })

  test('the GA4 human axis starts where the crawler data starts, so both axes cover the same days', () => {
    expect(crawlerChartInputs(ok('2026-11-08'), '2026-11-08', '2026-12-07')).toEqual({
      state: 'ok', from: null, humanRange: '2026-11-08,2026-12-07', domain: 'acme.com',
    })
    // Range opened before tracking began: both axes start at the tracked day, and the chart notes it.
    expect(crawlerChartInputs(ok('2026-03-12'), '2026-01-01', '2026-06-30')).toEqual({
      state: 'ok', from: '2026-03-12', humanRange: '2026-03-12,2026-06-30', domain: 'acme.com',
    })
  })

  test('no crawler chart means no GA4 query and no link domain', () => {
    expect(crawlerChartInputs(null, '2026-11-08', '2026-12-07')).toEqual({ state: 'error', from: null, humanRange: null, domain: '' })
    expect(crawlerChartInputs({ status: 'not-connected' }, '2026-11-08', '2026-12-07')).toEqual({ state: 'not-connected', from: null, humanRange: null, domain: '' })
    expect(crawlerChartInputs({ status: 'not-tracked-yet', trackedFrom: '2026-03-12' }, '2026-01-01', '2026-01-31'))
      .toEqual({ state: 'not-tracked-yet', from: '2026-03-12', humanRange: null, domain: '' })
  })
})
