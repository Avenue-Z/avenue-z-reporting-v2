import { describe, expect, test } from 'vitest'
import { computeBotVsHumanScatter, humanSessionsFilter } from './bot-vs-human-scatter'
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
