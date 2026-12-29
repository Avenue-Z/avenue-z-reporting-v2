// lib/organic-social/aeo-informed/channel-names.test.ts
// Peec leaves the channel name off some rows (most social posts before 2026-09-08). A post it names on any day of the pull keeps that name on every day.
import { describe, it, expect } from 'vitest'
import { learnNames, nameUrls, withNames } from './channel-names'
import { getAeoInformedSocial } from './index'
import { inspectAeoInformedSocial } from './inspect'
import { runGate } from './gate'
import { aggregateByUrl } from './urls'
import { OWN, OWN_URL, GLOBEX_URL, BY_DAY, CHAT_ROWS, RICH, urlRow, world, input } from './test-world'
import type { PeecUrlRow } from './types'

type Over = NonNullable<Parameters<typeof world>[0]>
const row = (url: string, date: string, o: Record<string, unknown> = {}) => urlRow(url, date, o) as unknown as PeecUrlRow
const unnamed = <T extends { url: unknown; date: string }>(rows: T[], url: string, before = '9999') => rows.map((r) => (r.url === url && r.date < before ? { ...r, channel_title: null } : r))
const run = (over: Over = {}, o: Record<string, unknown> = {}) => getAeoInformedSocial(input(world(over).reader, o))

describe('learnNames', () => {
  it('takes the name from the row with the most retrievals, over every pull, ties to the smallest name', () => {
    const names = learnNames(
      [row('u1', '2026-09-01'), row('u1', '2026-09-09', { channel_title: 'Old', retrieval_count: 2 }), row('u2', '2026-09-09', { channel_title: 'B' })],
      [row('u1', '2026-09-10', { channel_title: 'New', retrieval_count: 5 }), row('u2', '2026-09-10', { channel_title: 'A' }), row('u3', '2026-09-10')],
    )
    expect([...names]).toEqual([['u1', 'New'], ['u2', 'A']])
  })
  it('does not depend on the order of the rows', () => {
    const rows = [row('u', '2026-09-09', { channel_title: 'B', retrieval_count: 3 }), row('u', '2026-09-10', { channel_title: 'A', retrieval_count: 3 }), row('u', '2026-09-11')]
    expect([...learnNames([...rows].reverse())]).toEqual([...learnNames(rows)])
  })
})

describe('withNames', () => {
  it('fills only the rows with no name, and changes nothing Peec sent', () => {
    const rows = [row('u', '2026-09-01'), row('u', '2026-09-09', { channel_title: 'Kept' }), row('x', '2026-09-01')]
    const before = structuredClone(rows)
    expect(withNames(rows, new Map([['u', 'Learned']])).map((r) => r.channel_title)).toEqual(['Learned', 'Kept', null])
    expect(rows).toEqual(before)
  })
})

describe('nameUrls', () => {
  it('names only a URL its window left without one, and changes nothing else', () => {
    const urls = aggregateByUrl([row('u', '2026-09-02', { retrieval_count: 5 }), row('v', '2026-09-15', { channel_title: 'Kept' }), row('x', '2026-09-15')])
    const before = structuredClone(urls)
    const out = nameUrls(urls, new Map([['u', 'Learned'], ['v', 'Other']]))
    expect(out.map((u) => u.channelTitle)).toEqual(['Learned', 'Kept', null])
    expect(out.map((u) => ({ ...u, channelTitle: null }))).toEqual(urls.map((u) => ({ ...u, channelTitle: null })))
    expect(urls).toEqual(before)
  })
})

// Paul, PR 875 (issue 877): Peec can give one URL two names. The name it gives inside a window always wins there, however many retrievals the
// days without a name have and whatever the URL is called outside the window.
describe('a name Peec gave inside the window is never replaced by one from outside it', () => {
  const others = BY_DAY.filter((r) => r.url !== OWN_URL)
  const at = (date: string, channel: string | null, retrievals: number, citations: number) => urlRow(OWN_URL, date, { channel_title: channel, retrieval_count: retrievals, citation_count: citations })
  const inThisWindow = { byDay: [...others, at('2026-09-20', 'Globex', 10, 4), at('2026-10-08', null, 5, 2), at('2026-10-15', 'Example Life', 2, 1)] }
  const inThePrevious = { byDay: [...others, at('2026-08-20', 'Globex', 10, 4), at('2026-09-10', null, 5, 2), at('2026-09-20', 'Example Life', 2, 1)] }
  it('in this window: the post keeps its name, its owner and its place in our table and list', async () => {
    const r = await run(inThisWindow)
    expect(r.socialsOwn.map((x) => [x.url, x.channelTitle, x.totalCitations, x.retrievals])).toEqual([[OWN_URL, 'Example Life', 3, 7]])
    expect(r.socialsCompetitor.map((x) => x.url)).toEqual([GLOBEX_URL])
    expect(r.lists.own.map((x) => x.url)).toEqual([OWN_URL])
    expect(r.totals).toMatchObject({ citations: 3, retrievals: 7 })
  })
  it('in the previous window: its days still count as ours', async () => {
    expect((await run(inThePrevious)).totals.prior).toMatchObject({ urlsCited: 1, citations: 3, retrievals: 7 })
  })
  it('a leave-out name from outside the window does not take the post away', async () => {
    const r = await run({ byDay: inThisWindow.byDay.map((x) => (x.channel_title === 'Globex' && x.url === OWN_URL ? { ...x, channel_title: 'Left Out' } : x)) }, { leaveOutChannels: ['Left Out'] })
    expect(r.socialsOwn.map((x) => x.url)).toEqual([OWN_URL])
  })
  it('the gate refuses previous totals that lost the post to a name from outside', async () => {
    const { result, raw } = await inspectAeoInformedSocial(input(world(inThePrevious).reader))
    result.totals.prior = { urlsCited: 0, retrievals: 0, citations: 0, citationRate: null }
    expect(runGate(result, raw).map((v) => v.code)).toContain('totals.prior-recount')
  })
})

describe('a post Peec names later is the same brand\'s post on the days before', () => {
  it('counts in the previous window, so the change is not blown up', async () => {
    const named = await run(), later = await run({ byDay: unnamed(BY_DAY, OWN_URL, '2026-10-01') })
    expect(named.totals.prior).toMatchObject({ citations: 1, retrievals: 3 })
    expect(later.totals).toEqual(named.totals)
  })
  it('counts in the chart and the graphs in the weeks before', async () => {
    const named = await run(RICH), later = await run({ ...RICH, byDay: unnamed(RICH.byDay, OWN_URL, '2026-10-01'), chatRows: unnamed(RICH.chatRows, OWN_URL, '2026-09-05') })
    expect(named.trend.series[0].values[0]).toBeGreaterThan(0)
    expect(later.trend).toEqual(named.trend)
    expect(later.graphs).toEqual(named.graphs)
  })
  it('the chart takes a name only the other pull has', async () => {
    const named = await run(), later = await run({ chatRows: unnamed(CHAT_ROWS, OWN_URL) })
    expect(later.trend).toEqual(named.trend)
  })
  it('holds for a competitor too', async () => {
    const byDay = [...unnamed(BY_DAY, GLOBEX_URL), urlRow(GLOBEX_URL, '2026-09-20', { channel_title: 'Globex' })]
    expect((await run({ byDay })).socialsCompetitor.map((x) => x.url)).toEqual([GLOBEX_URL])
  })
  it('a post never named has no owner, as before', async () => {
    const r = await run({ byDay: unnamed(BY_DAY, OWN_URL), chatRows: unnamed(CHAT_ROWS, OWN_URL) })
    expect(r.socialsOwn).toEqual([])
    expect(r.trend.series[0].values.every((v) => v === null)).toBe(true)
  })
  it('a left-out channel stays left out on the days Peec did not name it', async () => {
    const r = await run({ byDay: unnamed(BY_DAY, OWN_URL, '2026-10-01') }, { leaveOutChannels: ['Example Life'] })
    expect(r.socialsOwn).toEqual([])
    expect(r.totals.prior).toMatchObject({ citations: 0, retrievals: 0 })
  })
})

describe('the gate learns the names on its own, from the rows as Peec sent them', () => {
  const later = () => inspectAeoInformedSocial(input(world({ ...RICH, byDay: unnamed(RICH.byDay, OWN_URL, '2026-10-01'), chatRows: unnamed(RICH.chatRows, OWN_URL, '2026-09-05') }).reader))
  it('passes, and still holds the rows without a name', async () => {
    const { result, raw } = await later()
    expect(runGate(result, raw).filter((v) => v.severity === 'error')).toEqual([])
    expect(raw.selRows.some((r) => r.url === OWN_URL && r.channel_title === null)).toBe(true)
  })
  it('refuses previous totals and a chart that miss the unnamed days', async () => {
    const { result, raw } = await later()
    result.totals.prior = { urlsCited: 0, retrievals: 0, citations: 0, citationRate: null }
    result.trend.series.find((s) => s.brandId === OWN)!.values[0] = 0
    const codes = runGate(result, raw).map((v) => v.code)
    expect(codes).toContain('totals.prior-recount')
    expect(codes).toContain('trend.recount')
  })
  it('refuses a chart graph that says no source data when the only days it was used have no name', async () => {
    const { result, raw } = await inspectAeoInformedSocial(input(world({ chatRows: unnamed(CHAT_ROWS, OWN_URL) }).reader))
    for (const p of result.graphs) if (p.graphId === 'used_as_source_all') p.value = null
    expect(runGate(result, raw).map((v) => v.code)).toContain('graphs.source-present')
  })
})
