// lib/organic-social/aeo-informed/lists.test.ts
// The post lists' rules (spec docs/superpowers/specs/2026-12-28-aeo-tab-concept-rebuild.md, 4.3: R2 to R5, T6), on made-up rows.
import { describe, expect, it } from 'vitest'
import { LIST_CAP, buildLists, withTitles, type PostRow } from './lists'
import type { GapRow, SocialsRow } from './tables'
import type { BrandChannels } from './ownership'

const post = (id: string) => `https://www.linkedin.com/posts/${id}`
const reddit = (id: string) => `https://www.reddit.com/r/benefits/comments/${id}/a_title`
const PROFILE = 'https://www.linkedin.com/company/example'
const BRANDS: BrandChannels[] = [
  { id: 'b_own', name: 'Example', isOwn: true, platforms: ['linkedin'] }, { id: 'b_acme', name: 'Acme', isOwn: false, platforms: ['linkedin'] },
]
const base = (url: string, citations: number, retrievals: number) => ({
  rank: 1, url, title: `T ${url}`, channelTitle: 'Example Life', urlType: 'Article', domainType: 'Organic Social', mentionedBrandCount: 0, mentionedBrandNames: null,
  mentionedBrandIds: null, retrievals, retrievalsDelta: null, totalCitations: citations, totalCitationsDelta: null, citationRate: retrievals ? citations / retrievals : null, citationRateDelta: null,
})
const soc = (url: string, citations: number, retrievals: number, over: Partial<SocialsRow> = {}): SocialsRow =>
  ({ ...base(url, citations, retrievals), ownerBrandId: 'b_own', isOwnChannel: true, ownBrandMentioned: false, retrievedPct: 0, retrievedPctDelta: null, ...over })
const acme = (url: string, citations: number, retrievals: number, channelTitle: string | null = 'Acme') => soc(url, citations, retrievals, { ownerBrandId: 'b_acme', isOwnChannel: false, channelTitle })
const gap = (url: string, citations: number, retrievals: number, over: Partial<GapRow> = {}): GapRow => ({ ...base(url, citations, retrievals), citationShare: 0, citationPosition: null, channelTitle: 'An Author', ...over })
const build = (i: { own?: SocialsRow[]; competitor?: SocialsRow[]; gaps?: GapRow[] }) => buildLists({ own: [], competitor: [], gaps: [], brands: BRANDS, ...i })
const urls = (rows: PostRow[]) => rows.map((r) => r.url)

describe('order (R2)', () => {
  it('citations, then retrievals, then the link in plain character order', () => {
    const { lists } = build({ own: [soc(post('b'), 5, 9), soc(post('a'), 5, 9), soc(post('c'), 5, 10), soc(post('d'), 6, 1), soc(post('B'), 5, 9)] })
    expect(urls(lists.own)).toEqual([post('d'), post('c'), post('B'), post('a'), post('b')])
    expect(lists.own.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5])
  })
  it('does not reorder the tables it was given', () => {
    const rows = [soc(post('b'), 1, 1), soc(post('a'), 2, 2)]
    build({ own: rows })
    expect(rows.map((r) => r.url)).toEqual([post('b'), post('a')])
  })
})

describe('own posts', () => {
  it('cited posts only, never a profile, the first 20, and how many there are', () => {
    const many = Array.from({ length: 23 }, (_, i) => soc(post(`p${i}`), 30 - i, 40))
    const { lists } = build({ own: [soc(PROFILE, 99, 99), soc(post('zero'), 0, 5), ...many] })
    expect(LIST_CAP).toBe(20)
    expect(urls(lists.own)).toEqual(many.slice(0, 20).map((r) => r.url))
    expect(lists.own.map((r) => r.rank)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
    expect(lists.ownTotal).toBe(23)
  })
  it('one row carries what the page shows, with the own brand\'s name', () => {
    expect(build({ own: [soc('https://www.linkedin.com/pulse/x', 91, 100, { title: 'A guide', channelTitle: 'Example Life' })] }).lists.own).toEqual([{
      rank: 1, url: 'https://www.linkedin.com/pulse/x', title: 'A guide', titleSource: 'peec', platform: 'linkedin', format: 'LinkedIn article', owner: 'Example',
      citations: 91, retrievals: 100, citationRate: 0.91,
    }])
  })
  it('a row with no title shows its link', () => {
    expect(build({ own: [soc(post('x'), 1, 1, { title: null })] }).lists.own[0]).toMatchObject({ title: 'www.linkedin.com/posts/x', titleSource: 'link' })
  })
})

describe('competitor posts', () => {
  it('keep posts with no citations, drop profiles, and are named by T6', () => {
    const { lists } = build({ competitor: [acme(post('a'), 1, 1, 'ACME'), acme(post('b'), 0, 1, 'Acme Gulf'), acme('https://www.linkedin.com/company/acme', 9, 9)] })
    expect(lists.competitor.map((r) => [r.url, r.owner])).toEqual([[post('a'), 'Acme'], [post('b'), 'Acme Gulf']])
    expect(lists.competitorTotal).toBe(2)
  })
})

// Paul, PR 861: a page that is neither a profile nor a post.
describe('pages that are not posts', () => {
  const PAGES = ['https://www.facebook.com/example/about', 'https://www.facebook.com/example/videos', 'https://www.youtube.com/playlist?list=PL1']
  it('are in neither post list nor their totals, and stay in the gaps', () => {
    const { lists } = build({ own: [...PAGES.map((u) => soc(u, 9, 9)), soc(post('a'), 1, 1)], competitor: [...PAGES.map((u) => acme(u, 9, 9)), acme(post('b'), 1, 1)], gaps: PAGES.map((u) => gap(u, 1, 1)) })
    expect([urls(lists.own), lists.ownTotal]).toEqual([[post('a')], 1])
    expect([urls(lists.competitor), lists.competitorTotal]).toEqual([[post('b')], 1])
    expect(lists.gapsTotal).toBe(3)
  })
  it('a link on none of the known platforms stays, since nothing in it says it is not a post', () => {
    expect(urls(build({ own: [soc('https://example.com/a', 1, 1)] }).lists.own)).toEqual(['https://example.com/a'])
  })
})

describe('URL gaps', () => {
  it('a repeated link keeps its first row in order and is never added up (R5)', () => {
    const { lists } = build({ gaps: [gap(post('a'), 2, 3), gap(post('a'), 5, 4), gap(post('b'), 3, 3)] })
    expect(lists.gaps.map((r) => [r.url, r.citations, r.retrievals])).toEqual([[post('a'), 5, 4], [post('b'), 3, 3]])
    expect(lists.gapsTotal).toBe(2)
    expect(lists.gapsByPlatform).toEqual([{ platform: 'linkedin', total: 2 }])
  })
  it('keep profiles, and show the channel title, or none', () => {
    const { lists } = build({ gaps: [gap(PROFILE, 1, 1), gap(post('a'), 0, 1, { channelTitle: null })] })
    expect(lists.gaps.map((r) => [r.format, r.owner])).toEqual([['LinkedIn page', 'An Author'], ['LinkedIn post', null]])
  })
  it('the first 20 overall and the first 20 of each platform, in rank order, each keeping its rank in the full list', () => {
    const gaps = [
      ...Array.from({ length: 30 }, (_, i) => gap(post(`p${i}`), 100 - i, 1)), ...Array.from({ length: 25 }, (_, i) => gap(reddit(`r${i}`), 50 - i, 1)), gap('https://example.com/x', 0, 1),
    ]
    const { lists } = build({ gaps })
    expect(lists.gapsTotal).toBe(56)
    expect(lists.gapsByPlatform).toEqual([{ platform: 'linkedin', total: 30 }, { platform: 'reddit', total: 25 }, { platform: null, total: 1 }])
    expect(lists.gaps.map((r) => r.rank)).toEqual([...Array.from({ length: 20 }, (_, i) => i + 1), ...Array.from({ length: 20 }, (_, i) => i + 31), 56])
  })
  it('platforms tie by name, with no platform last', () => {
    const { lists } = build({ gaps: [gap('https://example.com/x', 1, 1), gap(reddit('a'), 1, 1), gap(post('a'), 1, 1)] })
    expect(lists.gapsByPlatform.map((p) => p.platform)).toEqual(['linkedin', 'reddit', null])
  })
})

describe('titles to look up', () => {
  it('own, then competitor, then gaps, in rank order, and a link in two lists once', () => {
    const { asks } = build({ own: [soc(post('o'), 1, 1)], competitor: [acme(post('c'), 1, 1), acme(post('d'), 2, 1)], gaps: [gap(post('c'), 3, 1), gap(post('g'), 1, 1)] })
    expect(asks.map((a) => a.url)).toEqual([post('o'), post('d'), post('c'), post('g')])
    expect(asks[0]).toEqual({ url: post('o'), title: `T ${post('o')}`, channelTitle: 'Example Life' })
  })
  it('withTitles puts a found title in every list that holds the link, and changes nothing else', () => {
    const { lists } = build({ competitor: [acme(post('c'), 1, 1)], gaps: [gap(post('c'), 1, 1), gap(post('g'), 0, 1)] })
    const out = withTitles(lists, new Map([[post('c'), { title: 'Found', titleSource: 'page' as const }]]))
    expect(out.competitor[0]).toEqual({ ...lists.competitor[0], title: 'Found', titleSource: 'page' })
    expect(out.gaps[0]).toMatchObject({ title: 'Found', titleSource: 'page' })
    expect(out.gaps[1]).toEqual(lists.gaps[1])
  })
})

it('no rows give empty lists and zero totals', () => {
  expect(build({})).toEqual({ lists: { own: [], ownTotal: 0, competitor: [], competitorTotal: 0, gaps: [], gapsTotal: 0, gapsByPlatform: [] }, asks: [] })
})
