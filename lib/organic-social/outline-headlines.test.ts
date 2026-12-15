import { beforeEach, expect, test, vi } from 'vitest'

const { getReportsData } = vi.hoisted(() => ({ getReportsData: vi.fn() }))
vi.mock('./base', () => ({
  dashClientFor: vi.fn(async () => ({ client: { getReportsData }, brandId: 1, channels: ['INSTAGRAM', 'FACEBOOK', 'LINKEDIN'] })),
  isoRangeTz: () => ({ start: 'S', end: 'E' }),
  resolveCompareIso: () => ({ start: 'CS', end: 'CE' }),
}))

import { buildOutlineKpis, getOutlineKpis, selectOutlineRows } from './outline-headlines'
import { outlineSpecsFor, OUTLINE_DATA_ROWS } from './outline-layout'
import { PLATFORM_KPIS, metricFor } from './metrics'
import type { TotalMetric } from '@/lib/dash-social/types'

const m = (value: number | null, context: number | null = null): TotalMetric => ({ value, context, context_change: null })
// Every requested metric present with made-up values.
const allOf = (ch: 'INSTAGRAM' | 'FACEBOOK' | 'LINKEDIN', value: number | null = 10) =>
  Object.fromEntries(outlineSpecsFor(ch).map((s) => [metricFor(s), m(value)]))

beforeEach(() => getReportsData.mockReset())

// One getOutlineKpis call sends one request. That the Data part and the breakdown then share
// it comes from React.cache within one server render, which a unit test cannot observe:
// outside a render, cache does not dedupe.
test('one getOutlineKpis call sends one request: shared tile metrics plus the extras, in the tiles request shape', async () => {
  getReportsData.mockResolvedValue({ data: { '1': { metrics: allOf('INSTAGRAM') } } })
  await getOutlineKpis('c', 'range-a', 'previous_period', 'INSTAGRAM')
  expect(getReportsData).toHaveBeenCalledTimes(1)
  const p = getReportsData.mock.calls[0][0]
  expect(p).toMatchObject({
    brandId: 1, channels: ['INSTAGRAM'], reportType: 'TOTAL_GROUPED_METRIC', aggregateBy: 'BRAND', requirePosts: true,
    startDate: 'S', endDate: 'E', contextStartDate: 'CS', contextEndDate: 'CE',
  })
  // Engagement Rate follows the decks in the outline block (Jasmine, 2026-09-21); the rest are the shared tiles.
  const shared = PLATFORM_KPIS.INSTAGRAM.map((k) => (k.key === 'engagementRate' ? 'AVG_ENGAGEMENT_RATE_VIEWS' : metricFor(k)))
  expect(p.metrics).toEqual([...shared, 'PROFILE_CLICKS'])
})

// Pinned: ytd-review@3 sends this request on X for any month the sheet has not filled. Renaissance's brand was
// probed read-only on 2026-10-05 with exactly these metrics and returned every one, so a change here needs a new probe.
test('the X request matches the one probed live for Renaissance', () => {
  expect(outlineSpecsFor('TWITTER').map(metricFor)).toEqual([
    'TOTAL_FOLLOWERS', 'NET_NEW_FOLLOWERS', 'IMPRESSIONS_BY_POST', 'TOTAL_ENGAGEMENTS_POSTS', 'AVG_ENGAGEMENT_RATE',
    'PROFILE_CLICKS', 'LIKES', 'REPLIES', 'RETWEETS', 'LINK_CLICKS',
  ])
})

test('a tab for a channel outside the client allowlist errors, as the tiles do', async () => {
  await expect(getOutlineKpis('c', 'range-b', 'previous_period', 'TWITTER')).rejects.toThrow(/allowlist/)
  expect(getReportsData).not.toHaveBeenCalled()
})

test('a 200 with no entry for the brand errors instead of showing zeros', async () => {
  getReportsData.mockResolvedValue({ data: {} })
  await expect(getOutlineKpis('c', 'range-c', 'previous_period', 'FACEBOOK')).rejects.toThrow(/no metrics/)
})

test('a requested metric missing from a 200 throws and names it', () => {
  const metrics = allOf('FACEBOOK')
  delete metrics.PAID_AND_ORGANIC_VIDEO_VIEWS
  expect(() => buildOutlineKpis('FACEBOOK', metrics, outlineSpecsFor('FACEBOOK'))).toThrow(/PAID_AND_ORGANIC_VIDEO_VIEWS/)
})

test('every metric null is no data, with zero values', () => {
  const b = buildOutlineKpis('LINKEDIN', allOf('LINKEDIN', null), outlineSpecsFor('LINKEDIN'))
  expect(b.noData).toBe(true)
  expect(b.kpis.videoViews.value).toBe(0)
})

test('percents scale by 100, deltas come from the context value; outline tiles carry no footnote (2026-10-02 walkthrough)', () => {
  const metrics = allOf('FACEBOOK')
  metrics.AVG_ENGAGEMENT_RATE_V2 = m(0.25)
  metrics.PAID_AND_ORGANIC_VIDEO_VIEWS = m(150, 100)
  metrics.REACTIONS = m(5, 0)
  const b = buildOutlineKpis('FACEBOOK', metrics, outlineSpecsFor('FACEBOOK'))
  expect(b.noData).toBe(false)
  expect(b.kpis.engagementRate.value).toBe(25)
  expect(b.kpis.videoViews.delta).toBe(50)
  expect(b.kpis.reactions.delta).toBeUndefined()
  for (const k of Object.values(b.kpis)) expect(k.footnote).toBeUndefined()
  // The shared spec no longer carries it either (removed for Renaissance too; headline-build.test.ts).
  expect(outlineSpecsFor('FACEBOOK').find((s) => s.key === 'engagements')?.footnote).toBeUndefined()
})

test('selectOutlineRows picks the rows in outline order with the outline labels', () => {
  const b = buildOutlineKpis('INSTAGRAM', allOf('INSTAGRAM'), outlineSpecsFor('INSTAGRAM'))
  // The Data part merges Views on Reels (its own request) into the tiles before picking the rows.
  const reels = { videoViews: { key: 'videoViews', label: 'Video Views', format: 'number' as const, value: 3 } }
  const h = selectOutlineRows('INSTAGRAM', { ...b, kpis: { ...b.kpis, ...reels } }, OUTLINE_DATA_ROWS.standard.INSTAGRAM!)
  expect(h).toMatchObject({ channel: 'INSTAGRAM', label: 'Instagram', noData: false })
  expect(h.kpis.map((k) => [k.key, k.label])).toEqual([
    ['followers', 'Total Followers'], ['netNewFollowers', 'Net New Followers'], ['exposure', 'Views'],
    ['engagements', 'Total Engagements'], ['engagementRate', 'Engagement Rate'], ['profileViews', 'Profile Views'],
    ['videoViews', 'Video Views'],
  ])
})

test('selectOutlineRows throws on a row with no tile', () => {
  const b = buildOutlineKpis('INSTAGRAM', allOf('INSTAGRAM'), outlineSpecsFor('INSTAGRAM'))
  expect(() => selectOutlineRows('INSTAGRAM', b, [{ key: 'nope', label: 'Nope' }])).toThrow(/nope/)
})

test('a flagged row becomes a blank tile carrying its flag, with no tile or metric behind it', () => {
  const b = buildOutlineKpis('FACEBOOK',
    Object.fromEntries(outlineSpecsFor('FACEBOOK').map((s) => [metricFor(s), { value: 5, context: null, context_change: null }])),
    outlineSpecsFor('FACEBOOK'))
  const h = selectOutlineRows('FACEBOOK', b, [
    { key: 'followers', label: 'Total Followers' },
    { key: 'profileViews', label: 'Profile Views', unavailable: 'Not available from Dash' },
  ])
  expect(h.kpis.map((k) => [k.label, k.unavailable])).toEqual([['Total Followers', undefined], ['Profile Views', 'Not available from Dash']])
  // No value, no change arrow, nothing a number-printing component could show.
  expect(h.kpis[1]).toEqual({ key: 'profileViews', label: 'Profile Views', format: 'number', value: null, unavailable: 'Not available from Dash' })
})

test('an alias row reads the tile it names and keeps its own key and label', () => {
  const built = buildOutlineKpis('INSTAGRAM', { A: { value: 7, context: 5, context_change: null } } as never,
    [{ key: 'exposure', label: 'Views', format: 'number', metric: { allPosts: 'A', byPost: 'A' } }] as never)
  const h = selectOutlineRows('INSTAGRAM', built, [{ key: 'videoViews', label: 'Video Views', from: 'exposure' }])
  expect(h.kpis[0]).toMatchObject({ key: 'videoViews', label: 'Video Views', value: 7 })
})

// PR 779 review: on YouTube a null is drawn as a blank, since Dash sent no number. Every other channel keeps today's 0.
test('a null tile is a blank on YouTube and still 0 on Instagram', () => {
  const oneNull = (ch: 'YOUTUBE' | 'INSTAGRAM') => {
    const specs = outlineSpecsFor(ch)
    return buildOutlineKpis(ch, Object.fromEntries(specs.map((s, i) => [metricFor(s), m(i === 0 ? null : 5, 4)])), specs)
  }
  const y = selectOutlineRows('YOUTUBE', oneNull('YOUTUBE'), OUTLINE_DATA_ROWS.standard.YOUTUBE!)
  expect(y.kpis[0]).toEqual({ key: y.kpis[0].key, label: 'Subscribers', format: 'number', value: null })
  expect(y.kpis[1].value).toBe(5)
  expect(y.noData).toBe(false)
  const i = selectOutlineRows('INSTAGRAM', oneNull('INSTAGRAM'), [{ key: outlineSpecsFor('INSTAGRAM')[0].key, label: 'First' }])
  expect(i.kpis[0]).toMatchObject({ value: 0, delta: -100 })
  expect(i.noData).toBe(false)
})

test('a row of nothing but nulls is no data on YouTube; on Instagram only a whole empty answer is', () => {
  for (const [ch, noData] of [['YOUTUBE', true], ['INSTAGRAM', false]] as const) {
    const specs = outlineSpecsFor(ch)
    const built = buildOutlineKpis(ch, Object.fromEntries(specs.map((s, i) => [metricFor(s), m(i < 2 ? null : 5)])), specs)
    expect(selectOutlineRows(ch, built, specs.slice(0, 2).map((s) => ({ key: s.key, label: s.label }))).noData, ch).toBe(noData)
  }
})
