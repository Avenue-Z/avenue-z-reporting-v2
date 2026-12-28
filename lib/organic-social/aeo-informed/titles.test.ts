// lib/organic-social/aeo-informed/titles.test.ts
// R8 and the lookups (spec docs/superpowers/specs/2026-12-28-aeo-tab-concept-rebuild.md, 4.3 and 4.4), on made-up titles and pages.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOOKUP_BUDGET_MS, MAX_LOOKUPS, baseTitle, cleanTitle, isOnlyHashtags, openingLine, resolveTitles } from './titles'
import { PeecHttpError, type PeecReader } from './peec-read'
import { withTitles, buildLists } from './lists'
import { world } from './test-world'

describe('cleanTitle (step 1)', () => {
  it.each([
    ['A guide | Acme | LinkedIn', 'Acme', 'A guide'],
    ['A guide | Acme posted on the topic | LinkedIn', 'Acme', 'A guide'],
    ['A guide | 12 comments', null, 'A guide'],
    ['A guide | 1,204 comments', null, 'A guide'],
    ['A guide | 1 comment', null, 'A guide'],
    ['Acme | LinkedIn', 'Acme', 'Acme'],
    ['LinkedIn', null, 'LinkedIn'],
    ['Plans | Dental', 'Acme', 'Plans | Dental'],
    ['#a #b | Acme | LinkedIn', 'Acme', '#a #b'],
    ['  A   guide \n for teams ', null, 'A guide for teams'],
  ])('%j from %j is %j', (raw, channel, want) => expect(cleanTitle(raw, channel)).toBe(want))
})

it('isOnlyHashtags: hashtags, punctuation and emoji are no title; a word is', () => {
  for (const s of ['#a #b', '#employeeBenefits, #HR', '# benefits', '🎉 #a', '']) expect(isOnlyHashtags(s), s).toBe(true)
  for (const s of ['A guide #a', '#a and more', '401k']) expect(isOnlyHashtags(s), s).toBe(false)
})

describe('baseTitle', () => {
  const base = (title: string | null, channelTitle: string | null = 'Acme') => baseTitle({ url: 'https://example.com/a', title, channelTitle })
  it('no Peec title is the link, with no lookup', () => {
    for (const t of [null, '', '  ']) expect(base(t)).toEqual({ title: 'example.com/a', titleSource: 'link', needsLookup: false })
  })
  it('a real title is cleaned, with no lookup', () => expect(base('A guide | Acme | LinkedIn')).toEqual({ title: 'A guide', titleSource: 'peec', needsLookup: false }))
  it('a hashtag title asks for a lookup and stays as it came until one answers', () => {
    expect(base('#a #b | Acme')).toEqual({ title: '#a #b | Acme', titleSource: 'peec', needsLookup: true })
  })
  it('a title over the limit ends on a whole word with an ellipsis, never inside one', () => {
    const t = base('benefits that help brokers '.repeat(12)).title
    expect(t.length).toBeLessThanOrEqual(200)
    expect(t).toMatch(/ (benefits|that|help|brokers)…$/)
    expect(t.length).toBeGreaterThan(180)
  })
  it('control and text-direction characters go, and 200 characters is the limit, never half an emoji', () => {
    expect(base(`a\u0000b\u202e${'x'.repeat(300)}`).title).toBe(`ab${'x'.repeat(197) + '…'}`)
    expect(base('🎉'.repeat(300) + 'word').title).toBe('🎉'.repeat(199) + '…')
    expect(base('🎉'.repeat(200)).title).toBe('🎉'.repeat(200))
  })
})

const PAGE = ['## Accept cookies to see more of this site', 'Sign in', '[Acme](https://a.com)', '1,204 followers and counting on this page', '3d', '![a photo](https://a.com/p.png)',
  'Our **new plan** helps [small teams](https://a.com/x) save time', '#benefits #hr'].join('\n')
const TAGS = '#benefits #hr'
describe('openingLine (step 3)', () => {
  it('starts after the channel name, without markdown marks or link targets', () => expect(openingLine(PAGE, TAGS, 'Acme')).toBe('Our new plan helps small teams save time'))
  it('the text before the hashtag on its own line counts', () => expect(openingLine('Acme\nA long enough opening line here #benefits', '#benefits', 'Acme')).toBe('A long enough opening line here'))
  it('a hashtag heading at the top of the page is not the post', () => expect(openingLine(`# #benefits #hr\n${PAGE}`, TAGS, 'Acme')).toBe('Our new plan helps small teams save time'))
  it.each([
    ['no line with just the channel name', PAGE.replace('[Acme](https://a.com)', 'Acme and friends')],
    ['a sign-in wall', 'Sign in to continue to this website\nJoin now to see who you already know'],
    ['a page without the hashtag', PAGE.replace('#benefits #hr', '')],
    ['nothing long enough', 'Acme\nShort line\n#benefits'],
    ['an empty page', ''],
  ])('%s gives nothing, never cookie or sign-in text', (_name, page) => expect(openingLine(page, TAGS, 'Acme')).toBeNull())
  it('no channel at all gives nothing', () => expect(openingLine(PAGE, TAGS, null)).toBeNull())
  it('a hostile page is read in well under a second', () => {
    const t0 = performance.now()
    openingLine('!['.repeat(30_000), TAGS, 'Acme'); openingLine('['.repeat(60_000), TAGS, 'Acme'); cleanTitle(`${' '.repeat(60_000)}x`, 'Acme')
    expect(performance.now() - t0).toBeLessThan(1000)
  })
})

const url = (n: number | string) => `https://www.linkedin.com/posts/p${n}`
const ask = (n: number | string, title: string | null = '#benefits #hr') => ({ url: url(n), title, channelTitle: 'Acme' })
/** A reader that answers each link from `answers`: a value is `data`, a number a status, a promise itself. */
function reader(answers: (u: string) => unknown) {
  const calls: { path: string; body: Record<string, unknown> }[] = []
  const r: PeecReader = {
    get: async () => { throw new Error('no GET here') },
    post: async (path, body) => {
      calls.push({ path, body })
      const a = answers(String(body.url))
      if (typeof a === 'number') throw new PeecHttpError(a, path, 'x')
      if (a instanceof Promise) return a
      return { data: a }
    },
  }
  return { r, calls }
}

describe('resolveTitles', () => {
  afterEach(() => { vi.useRealTimers() })
  it('asks for hashtag titles only, in order, each link once, with the read the spec names', async () => {
    const { r, calls } = reader(() => ({ title: 'Found' }))
    await resolveTitles([ask(1), ask(2, 'A guide'), ask(3, null), ask(4), ask(1)], r)
    expect(calls).toEqual([1, 4].map((n) => ({ path: '/sources/urls/content', body: { url: url(n), max_length: 60_000 } })))
  })
  it('nothing to ask makes no call', async () => {
    const { r, calls } = reader(() => 500)
    expect(await resolveTitles([ask(1, 'A guide')], r)).toEqual({ titles: new Map(), counts: { asked: 0, resolved: 0, unresolved: 0, failed: 0 } })
    expect(calls).toEqual([])
  })
  it('at most 24, the first ones', async () => {
    const { r, calls } = reader(() => ({ title: 'Found' }))
    const { counts } = await resolveTitles(Array.from({ length: 30 }, (_, i) => ask(i)), r)
    expect(MAX_LOOKUPS).toBe(24)
    expect(calls.map((c) => c.body.url)).toEqual(Array.from({ length: 24 }, (_, i) => url(i)))
    expect(counts).toEqual({ asked: 24, resolved: 24, unresolved: 0, failed: 0 })
  })
  it('the page\'s own title, cleaned; then the opening line; then nothing', async () => {
    const { r } = reader((u) => ({ [url(1)]: { title: 'A guide | Acme | LinkedIn', content: PAGE }, [url(2)]: { title: '#benefits #hr | Acme', content: PAGE }, [url(3)]: { title: null, content: null } })[u])
    const { titles, counts } = await resolveTitles([ask(1), ask(2), ask(3)], r)
    expect([...titles]).toEqual([[url(1), { title: 'A guide', titleSource: 'page' }], [url(2), { title: 'Our new plan helps small teams save time', titleSource: 'opening' }]])
    expect(counts).toEqual({ asked: 3, resolved: 2, unresolved: 1, failed: 0 })
  })
  it('a refusal or a wrong shape will repeat, so it is answered; a failure that can pass is failed, and the rest still resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const answers: Record<string, unknown> = {
      [url(1)]: 404, [url(2)]: 400, [url(3)]: 403, [url(4)]: ['not an object'], [url(5)]: { title: 7 }, // answered: asking again gives the same
      [url(6)]: 500, [url(7)]: 0, [url(8)]: 429, [url(9)]: 408, [url(10)]: 425, [url(11)]: 200, // may pass: 200 is a body that was not JSON
      [url(12)]: { title: 'Found' },
    }
    const { r } = reader((u) => (answers as never)[u])
    const { titles, counts } = await resolveTitles([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => ask(n)), r)
    expect([...titles.keys()]).toEqual([url(12)])
    expect(counts).toEqual({ asked: 12, resolved: 1, unresolved: 5, failed: 6 })
    // A 404 is ordinary. The rest are counted by kind in one line, with no link and nothing Peec sent.
    expect(warn.mock.calls.map((c) => c[0])).toEqual(['[aeo-informed] title lookups refused count=4 kinds=HTTP 400 x1, HTTP 403 x1, wrong shape x2'])
    warn.mockRestore()
  })
  it('stops at its budget: what has not answered is failed, what has keeps its title', async () => {
    vi.useFakeTimers()
    const { r } = reader((u) => (u === url(1) ? { title: 'Found' } : new Promise(() => {})))
    const done = resolveTitles([ask(1), ask(2)], r)
    await vi.advanceTimersByTimeAsync(LOOKUP_BUDGET_MS - 1)
    let settled = false; void done.then(() => { settled = true })
    await vi.advanceTimersByTimeAsync(0); expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await done).counts).toEqual({ asked: 2, resolved: 1, unresolved: 0, failed: 1 })
    expect(LOOKUP_BUDGET_MS).toBe(20_000)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('a link in the competitor and the gap list is looked up once and gets one title in both', async () => {
    const t = { rank: 1, url: url('c'), title: '#benefits', channelTitle: 'Acme', urlType: null, domainType: 'x', mentionedBrandCount: 2, mentionedBrandNames: null, mentionedBrandIds: null,
      retrievals: 1, retrievalsDelta: null, totalCitations: 1, totalCitationsDelta: null, citationRate: 1, citationRateDelta: null }
    const { lists, asks } = buildLists({
      own: [], competitor: [{ ...t, ownerBrandId: 'a', isOwnChannel: false, ownBrandMentioned: false, retrievedPct: 0, retrievedPctDelta: null }], gaps: [{ ...t, citationShare: 1, citationPosition: null }],
      brands: [{ id: 'a', name: 'Acme', isOwn: false, platforms: ['linkedin'] }],
    })
    const w = world({ content: { [url('c')]: { title: 'Found', content: null, channel_title: 'Acme' } } })
    const { titles, counts } = await resolveTitles(asks, w.reader)
    expect(counts.asked).toBe(1)
    const out = withTitles(lists, titles)
    expect([out.competitor[0].title, out.gaps[0].title]).toEqual(['Found', 'Found'])
  })
})
