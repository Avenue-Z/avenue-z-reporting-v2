// The YouTube tab's tiles in the kit (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.2 and 4.3): the Data
// row and the Posts row under its heading, on synthetic answers. Jasmine removed Avg. View Duration and Watch Time from the
// Data row and Avg. Percentage Viewed and Dislikes from the Posts row (2026-12-16). Dash still sends all four.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'

vi.mock('@/lib/organic-social/headlines', () => import('./__mocks__/headlines'))
const { getOutlineKpis } = vi.hoisted(() => ({ getOutlineKpis: vi.fn() }))
vi.mock('@/lib/organic-social/outline-headlines', async () => ({
  ...(await vi.importActual<typeof import('@/lib/organic-social/outline-headlines')>('@/lib/organic-social/outline-headlines')),
  getOutlineKpis,
}))
const { getOutlineMediaKpis } = vi.hoisted(() => ({ getOutlineMediaKpis: vi.fn() }))
vi.mock('@/lib/organic-social/outline-media', () => ({ getOutlineMediaKpis }))
const { loadTileSheets } = vi.hoisted(() => ({ loadTileSheets: vi.fn() }))
vi.mock('@/lib/organic-social/tile-sheets', () => ({ loadTileSheets }))

import { buildOutlineKpis } from '@/lib/organic-social/outline-headlines'
import { outlineSpecsFor, OUTLINE_DATA_ROWS, OUTLINE_BREAKDOWN_ROWS, OUTLINE_BREAKDOWN_HEADING } from '@/lib/organic-social/outline-layout'
import { metricFor } from '@/lib/organic-social/metrics'
import type { TotalMetric } from '@/lib/dash-social/types'
import { KitBreakdownSection, KitOutlineDataSection } from './tiles-kit'
import { FIXTURE_ORGANIC_SOCIAL_CTX } from './__fixtures__/organic-social-ctx'
import kit from '../design/kit.module.css'
import labels from './kit-tiles.module.css'

const ctx = { ...FIXTURE_ORGANIC_SOCIAL_CTX, channel: 'YOUTUBE' as const }
const specs = outlineSpecsFor('YOUTUBE')
/** Every metric 100 against a prior of 80, unless named. */
const answer = (over: Record<string, Partial<TotalMetric>> = {}) => buildOutlineKpis('YOUTUBE',
  Object.fromEntries(specs.map((s) => [metricFor(s), { value: 100, context: 80, context_change: null, ...(over[metricFor(s)] ?? {}) }])), specs)
const DATA_SHOWN = ['SUBSCRIBERS_TOTAL', 'SUBSCRIBERS_NET_NEW', 'ENGAGEMENTS', 'VIEWS']
const POSTS = ['TOTAL_VIDEO_VIEWS', 'TOTAL_AVG_VIEW_DURATION', 'TOTAL_ESTIMATED_SECONDS_WATCHED',
  'TOTAL_ENGAGEMENTS', 'TOTAL_LIKES', 'TOTAL_COMMENTS', 'TOTAL_SHARES', 'TOTAL_VIDEOS_ADDED_TO_PLAYLIST']
const allPostsNull = Object.fromEntries(POSTS.map((m) => [m, { value: null, context: null }]))

const tiles = (el: HTMLElement) => [...el.querySelectorAll(`.${kit.kpi}`)].map((t) => t.textContent ?? '')
const values = (el: HTMLElement) => [...el.querySelectorAll(`.${kit.kpi} .${kit.v}`)].map((t) => (t.textContent ?? '').trim())
const changes = (el: HTMLElement) => [...el.querySelectorAll(`.${kit.kpi}`)].map((t) => t.querySelector(`.${kit.d}`)?.textContent ?? null)
const titles = (el: HTMLElement) => [...el.querySelectorAll(`.${kit.kpi} .${kit.t}`)].map((t) => t.textContent ?? '')
const dataRows = () => OUTLINE_DATA_ROWS.standard.YOUTUBE!
const postRows = () => OUTLINE_BREAKDOWN_ROWS.YOUTUBE!
const drawData = async () => render(<>{await KitOutlineDataSection({ ctx, channel: 'YOUTUBE', rows: dataRows() })}</>).container
const drawPosts = async () => render(<>{await KitBreakdownSection({ ctx, channel: 'YOUTUBE', rows: postRows() })}</>).container

beforeEach(() => {
  getOutlineKpis.mockReset()
  getOutlineMediaKpis.mockReset()
  loadTileSheets.mockReset(); loadTileSheets.mockResolvedValue(null)
})

describe('the Data row', () => {
  test('four tiles in the outline order, none of them the two she removed', async () => {
    getOutlineKpis.mockResolvedValue(answer({ AVG_VIEW_DURATION: { value: 42.5 }, ESTIMATED_SECONDS_WATCHED: { value: 18720 } }))
    const el = await drawData()
    expect(titles(el)).toEqual(['Subscribers', 'Subscribers - Net New', 'Engagements', 'Video Views'])
    expect(values(el)).toEqual(['100', '100', '100', '100'])
    expect(getOutlineMediaKpis).not.toHaveBeenCalled()
  })
  // PR 779 review: a null is a number Dash has not sent, so it must never read as 0 subscribers, down 100%.
  test('a null Data metric is a blank tile with no change, the rest as they are', async () => {
    for (const [i, m] of DATA_SHOWN.entries()) {
      getOutlineKpis.mockResolvedValue(answer({ [m]: { value: null, context: 90 } }))
      const el = await drawData()
      expect(titles(el), m).toHaveLength(4)
      expect(values(el).map((v) => v === ''), m).toEqual([0, 1, 2, 3].map((n) => n === i))
      expect(changes(el)[i], m).toBeNull()
    }
  })
  // The two removed metrics keep their values here: a number nobody can see must not hold off the no data card.
  test('all four shown Data metrics null: one no data card, while the Posts row keeps its values', async () => {
    getOutlineKpis.mockResolvedValue(answer(Object.fromEntries(DATA_SHOWN.map((m) => [m, { value: null, context: 90 }]))))
    const el = await drawData()
    expect(el.textContent).toContain('No data for this period.')
    expect(tiles(el)).toEqual([])
    expect(values(await drawPosts())[0]).toBe('100')
  })
  test('a team sheet for the month changes nothing on YouTube (the sheet has no YouTube column)', async () => {
    getOutlineKpis.mockResolvedValue(answer())
    const before = tiles(await drawData())
    const cells = Array.from({ length: 12 }, () => ({ kind: 'number' as const, value: 999 }))
    loadTileSheets.mockResolvedValue({ key: '2026-11', compareKey: '2026-10', sheets: { current: { followers: { INSTAGRAM: cells }, views: { INSTAGRAM: cells } }, prior: null } })
    expect(tiles(await drawData())).toEqual(before)
  })
  test('Subscribers - Net New keeps the net new rule: no placeholder without a change, the change when there is one', async () => {
    getOutlineKpis.mockResolvedValue(answer({ SUBSCRIBERS_NET_NEW: { value: 12, context: null } }))
    expect(tiles(await drawData())[1]).not.toContain('vs prior period')
    getOutlineKpis.mockResolvedValue(answer({ SUBSCRIBERS_NET_NEW: { value: 12, context: 8 } }))
    expect(tiles(await drawData())[1]).toContain('50% vs prior period')
  })
})

describe('the Posts row', () => {
  test('its heading in the Data label style, then eight tiles in the outline order, none of them the two she removed', async () => {
    getOutlineKpis.mockResolvedValue(answer())
    const el = await drawPosts()
    const head = el.querySelector(`h3.${labels.label}`)
    expect(head?.textContent).toBe('Posts Published During Reporting Period')
    expect(OUTLINE_BREAKDOWN_HEADING.YOUTUBE).toBe('Posts Published During Reporting Period')
    expect(titles(el)).toEqual(['Video Views', 'Avg. View Duration', 'Watch Time', 'Engagements', 'Likes', 'Comments', 'Shares', 'Added to Playlist'])
    expect(el.querySelector('[data-export-block]')).not.toBeNull()
  })
  test('its Avg. View Duration and Watch Time stay and read as durations', async () => {
    getOutlineKpis.mockResolvedValue(answer({ TOTAL_AVG_VIEW_DURATION: { value: 42.5 }, TOTAL_ESTIMATED_SECONDS_WATCHED: { value: 18720 } }))
    const v = values(await drawPosts())
    expect([v[1], v[2]]).toEqual(['42.5s', '5h:12m'])
  })
  test('a zero prior shows the no-prior mark', async () => {
    getOutlineKpis.mockResolvedValue(answer({ TOTAL_COMMENTS: { value: 5, context: 0 } }))
    const t = tiles(await drawPosts())[5]
    expect(t).toContain('—')
    expect(t).not.toMatch(/[↑↓]/)
  })
  test('Likes falling reads as bad', async () => {
    getOutlineKpis.mockResolvedValue(answer({ TOTAL_LIKES: { value: 50, context: 100 } }))
    expect((await drawPosts()).querySelectorAll(`.${kit.kpi}`)[4].querySelector(`.${kit.d} span`)!.className).toContain(kit.down)
  })
  test('all eight shown Posts metrics null: the no data card under the heading, while the Data row keeps its values', async () => {
    getOutlineKpis.mockResolvedValue(answer(allPostsNull))
    const posts = await drawPosts()
    expect(posts.querySelector(`h3.${labels.label}`)?.textContent).toBe('Posts Published During Reporting Period')
    expect(posts.textContent).toContain('No data for this period.')
    expect(tiles(posts)).toEqual([])
    expect(tiles(await drawData())[0]).toContain('100')
  })
  test('one null Posts metric is a blank tile with no change, the rest as they are', async () => {
    getOutlineKpis.mockResolvedValue(answer({ TOTAL_SHARES: { value: null, context: 90 } }))
    const el = await drawPosts()
    expect(titles(el)).toHaveLength(8)
    expect(titles(el)[6]).toBe('Shares')
    expect(values(el)).toEqual(['100', '1m:40s', '1m:40s', '100', '100', '100', '', '100'])
    expect(changes(el)[6]).toBeNull()
  })
  test('a real 0 still reads 0 with its change', async () => {
    getOutlineKpis.mockResolvedValue(answer({ TOTAL_SHARES: { value: 0, context: 90 } }))
    const el = await drawPosts()
    expect(values(el)[6]).toBe('0')
    expect(changes(el)[6]).toContain('100%')
  })
})
