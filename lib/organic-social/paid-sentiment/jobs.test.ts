import { describe, expect, it } from 'vitest'
import {
  LABEL_BATCH, TAG_BATCH, SPREAD_MAX, checkLabels, numbersIn, checkTags, checkTakeaways, checkThemes, examplesRequest, keepPicks, labelRequest,
  proposeRequest, shortlist, spreadSample, startsWithTaggedName, tagRequest, takeawaysRequest, themeList,
} from './jobs'
import type { PaidComment } from './types'

// Made-up comments only: the repo is public.
const c = (cid: number, text: string, cut = false): PaidComment => ({ cid, interactionId: `i${cid}`, commentAt: '2026-11-03T10:00:00Z', text, textHash: `h${cid}`, cut })
const DASHES = /[\u2013\u2014]/

describe('sizes', () => {
  it('are the spec 7.1 sizes', () => {
    expect([LABEL_BATCH, TAG_BATCH, SPREAD_MAX]).toEqual([100, 150, 200])
  })
})

describe('labelRequest and checkLabels', () => {
  const cs = [c(1, 'Thank you so much'), c(2, 'x'.repeat(2500), true)]
  it('sends ids and texts cut at 2,000, a strict schema, and the brand in the prompt', () => {
    const r = labelRequest(cs, 'Acme Care')
    expect(r.user).toEqual({ comments: [{ id: 'c1', text: 'Thank you so much' }, { id: 'c2', text: 'x'.repeat(2000) }] })
    expect(r.system).toContain('Acme Care')
    expect(r.system).not.toMatch(DASHES)
    expect(r.schema).toMatchObject({ type: 'object', additionalProperties: false, required: ['labels'] })
  })
  it('passes only when every id sent appears once and none is invented', () => {
    const lab = (id: string) => ({ id, sentiment: 'positive' as const, ambiguous: false })
    expect(checkLabels([1, 2], { labels: [lab('c1'), lab('c2')] })).toBe(true)
    expect(checkLabels([1, 2], { labels: [lab('c1')] })).toBe(false)
    expect(checkLabels([1, 2], { labels: [lab('c1'), lab('c1'), lab('c2')] })).toBe(false)
    expect(checkLabels([1, 2], { labels: [lab('c1'), lab('c2'), lab('c9')] })).toBe(false)
    expect(checkLabels([1], { labels: [{ id: 'c1', sentiment: 'happy', ambiguous: false }] } as never)).toBe(false)
  })
})

describe('themes', () => {
  it('checkThemes wants 1 to 8 distinct keys and plain titles of 3 to 90 characters', () => {
    const t = (key: string, title = 'Help finding memory care') => ({ key, title })
    expect(checkThemes({ themes: [t('a'), t('b')] })).toBe(true)
    // Zero themes is valid: a sentiment of only generic reactions has none (D9, E7; review 10).
    expect(checkThemes({ themes: [] })).toBe(true)
    expect(checkThemes({ themes: Array.from({ length: 9 }, (_, i) => t(`k${i}`)) })).toBe(false)
    expect(checkThemes({ themes: [t('a'), t('a')] })).toBe(false)
    expect(checkThemes({ themes: [t('a', 'Ok')] })).toBe(false)
    expect(checkThemes({ themes: [t('a', 'Cost \u2013 and coverage')] })).toBe(false)
  })
  it('themeList hashes the list in order', () => {
    const a = themeList([{ key: 'a', title: 'Alpha theme' }, { key: 'b', title: 'Beta theme' }])
    const b = themeList([{ key: 'b', title: 'Beta theme' }, { key: 'a', title: 'Alpha theme' }])
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(a.hash).not.toBe(b.hash)
  })
  it('proposeRequest cuts texts to 300 and says generic reactions take no theme', () => {
    const r = proposeRequest([c(1, 'y'.repeat(400))], 'negative', 'Acme Care')
    expect(r.user).toEqual({ sentiment: 'negative', comments: [{ id: 'c1', text: 'y'.repeat(300) }] })
    expect(r.system.toLowerCase()).toContain('generic reactions')
  })
  it('checkTags wants each id once, with a key from the list or null', () => {
    const list = themeList([{ key: 'cost', title: 'High cost of care' }])
    expect(checkTags([1, 2], list, { tags: [{ id: 'c1', theme: 'cost' }, { id: 'c2', theme: null }] })).toBe(true)
    expect(checkTags([1, 2], list, { tags: [{ id: 'c1', theme: 'other' }, { id: 'c2', theme: null }] })).toBe(false)
    expect(checkTags([1, 2], list, { tags: [{ id: 'c1', theme: 'cost' }, { id: 'c3', theme: null }] })).toBe(false)
    expect(checkTags([1], list, { tags: [{ id: 'c1', theme: 'cost' }, { id: 'c1', theme: 'cost' }] })).toBe(false)
  })
  it('tagRequest lists only that sentiment\'s keys, plus null, in the schema', () => {
    const list = themeList([{ key: 'cost', title: 'High cost of care' }])
    const r = tagRequest([c(1, 'Too expensive')], 'negative', list, 'Acme Care')
    expect(JSON.stringify(r.schema)).toContain('"enum":["cost",null]')
  })
})

describe('spreadSample', () => {
  it('returns all when small, else an even spread in cid order', () => {
    const few = Array.from({ length: 150 }, (_, i) => c(i + 1, 'a'))
    expect(spreadSample(few, 200)).toHaveLength(150)
    const many = Array.from({ length: 450 }, (_, i) => c(i + 1, 'a'))
    const s = spreadSample(many, 200)
    expect(s).toHaveLength(200)
    expect(s[0].cid).toBe(1)
    expect(s.map((x) => x.cid)).toEqual([...s.map((x) => x.cid)].sort((a, b) => a - b))
    expect(s.at(-1)!.cid).toBeGreaterThan(440)
  })
})

describe('the example shortlist (spec 7.4)', () => {
  it('spots a comment that opens with a tagged name, but not the brand or a sentence', () => {
    expect(startsWithTaggedName('Jane Doe Smith so true', 'Acme Care')).toBe(true)
    expect(startsWithTaggedName('Jane Doe I am sorry', 'Acme Care')).toBe(true)
    expect(startsWithTaggedName('Acme Care helped us find a place', 'Acme Care')).toBe(false)
    expect(startsWithTaggedName('My Mom loved the staff there', 'Acme Care')).toBe(false)
    expect(startsWithTaggedName('Thank You for everything', 'Acme Care')).toBe(false)
    expect(startsWithTaggedName('great service and kind people', 'Acme Care')).toBe(false)
  })
  it('keeps 40 to 400 characters, not cut, no tagged name, cid order, at most 40 a theme', () => {
    const ok = (cid: number) => c(cid, `A real and readable comment number ${cid} about the help we got`)
    const list = shortlist([
      { theme: 'help', comments: [c(1, 'Too short'), c(2, 'x'.repeat(401)), c(3, 'y'.repeat(50), true), c(4, 'Jane Doe Smith this is so true for our family'), ok(6), ok(5)] },
      { theme: 'big', comments: Array.from({ length: 60 }, (_, i) => ok(100 + i)) },
    ], 'Acme Care')
    expect(list[0]).toEqual({ theme: 'help', comments: [ok(5), ok(6)] })
    expect(list[1].comments).toHaveLength(40)
  })
  it('a repeated text is shortlisted once, at its first cid, so it can never be two examples (spec D23)', () => {
    const t = (cid: number, hash: string): PaidComment => ({ ...c(cid, `A real and readable comment that repeats in the list ${hash}`), textHash: hash })
    const list = shortlist([{ theme: 'help', comments: [t(9, 'same'), t(3, 'same'), t(5, 'other')] }], 'Acme Care')
    expect(list[0].comments.map((x) => x.cid)).toEqual([3, 5])
  })
  it('keepPicks keeps shortlist ids once, at most 5', () => {
    const list = [{ theme: 'help', comments: [c(5, 'a'), c(6, 'b')] }]
    expect(keepPicks(list, { picks: [{ id: 'c5', theme: 'help' }, { id: 'c5', theme: 'help' }, { id: 'c9', theme: 'help' }, { id: 'c6', theme: 'help' }] })).toEqual([5, 6])
  })
  it('examplesRequest sends the shortlist', () => {
    const r = examplesRequest([{ theme: 'help', comments: [c(5, 'A real comment about help')] }], 'positive')
    expect(r.user).toEqual({ sentiment: 'positive', themes: [{ theme: 'help', comments: [{ id: 'c5', text: 'A real comment about help' }] }] })
  })
})

describe('numbersIn', () => {
  it('finds the whole numbers written in theme titles', () => {
    expect(numbersIn(['Help with 24/7 care', 'Top 5 cities', 'No numbers'])).toEqual([24, 7, 5])
  })
})

describe('takeaways (spec 7.3, 7.5)', () => {
  const input = { shares: { positive: 18, neutral: 35, negative: 47 }, changes: { positive: -16, neutral: 13, negative: -1 }, themes: { positive: ['Kind advisors'], neutral: ['Questions about cost'], negative: ['Affordability'] } }
  it('the request carries shares, changes and theme titles, never counts', () => {
    const r = takeawaysRequest(input, 'Acme Care')
    expect(r.user).toEqual(input)
    expect(r.system).toContain('Acme Care')
  })
  it('checkTakeaways allows only the given numbers, the bounds, and no dashes', () => {
    const allowed = [18, 35, 47, 16, 13, 1]
    const good = { insights: ['Negative held at 47% of comments.', 'Neutral rose 13%.'], strategy: ['Answer cost questions plainly.'] }
    expect(checkTakeaways(good, allowed)).toBe(true)
    expect(checkTakeaways({ ...good, insights: ['Up 12 comments.', 'Neutral rose 13%.'] }, allowed)).toBe(false)
    expect(checkTakeaways({ ...good, insights: Array(6).fill('Fine.') }, allowed)).toBe(false)
    expect(checkTakeaways({ ...good, strategy: [] }, allowed)).toBe(false)
    expect(checkTakeaways({ ...good, strategy: ['Cost \u2014 first.'] }, allowed)).toBe(false)
  })
})
