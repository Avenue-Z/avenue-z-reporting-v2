import { describe, expect, it } from 'vitest'
import { MAX_TEXT, REQUIRED_HEADERS, isListComment, isListRun, listTabFor, monthBounds, parseListTab, parsePaidTab, selectMonth, textHash } from './comments'
import type { PaidRow } from './types'

// Made-up comments only: the repo is public.
const HEAD = ['Priority', 'What they said', 'x', 'comment_at', 'is_ad_comment', 'interaction_id']
const row = (text: unknown, at: unknown, ad: unknown, id: unknown) => [1, text, 'y', at, ad, id]

describe('parseListTab (a monthly-list sheet, spec D23)', () => {
  // Made-up comments only. Column A only: a title row, the COMMENT header, a heading row, comments, blanks and a repeat.
  const grid = [['November'], ['Comment'], ['Needed Approval Below'], ['Great help'], [''], ['Too costly'], ['  '], ['great help'], ['Great help'], ['needed approval below']]

  it('reads column A under the COMMENT row (any case), skipping blanks and the heading, counting repeats, in sheet order', () => {
    const out = parseListTab(grid, '2026-11')
    if ('missing' in out) throw new Error('missing')
    expect(out.comments.map((c) => [c.cid, c.text])).toEqual([[1, 'Great help'], [2, 'Too costly'], [3, 'great help'], [4, 'Great help']])
  })

  it('ids are list-<hash>-<n>: a repeat is its own comment, and moving rows keeps every id', () => {
    const out = parseListTab(grid, '2026-11')
    if ('missing' in out) throw new Error('missing')
    const h = textHash('Great help')
    expect(out.comments.map((c) => c.interactionId)).toEqual([`list-${h}-1`, `list-${textHash('Too costly')}-1`, `list-${textHash('great help')}-1`, `list-${h}-2`])
    const moved = parseListTab([['COMMENT'], ['Too costly'], ['Great help'], ['great help'], ['Great help']], '2026-11')
    if ('missing' in moved) throw new Error('missing')
    expect(new Set(moved.comments.map((c) => c.interactionId))).toEqual(new Set(out.comments.map((c) => c.interactionId)))
  })

  it('dates every comment, and the month, on its first and last day at 12:00 UTC', () => {
    const out = parseListTab(grid, '2026-11')
    if ('missing' in out) throw new Error('missing')
    expect(new Set(out.comments.map((c) => c.commentAt))).toEqual(new Set(['2026-11-01T12:00:00Z']))
    expect([out.firstAt, out.lastAt]).toEqual(['2026-11-01T12:00:00Z', '2026-11-30T12:00:00Z'])
    const feb = parseListTab([['COMMENT'], ['x']], '2028-02')
    expect('missing' in feb ? null : feb.lastAt).toBe('2028-02-29T12:00:00Z')
  })

  it('a Sheets error value is not a comment: skipped and counted as bad; other ids and cids are unchanged (#618 item 5)', () => {
    const out = parseListTab([['COMMENT'], ['#ERROR!'], ['Great help'], ['#NAME?'], ['#N/A'], ['#REF!'], ['#VALUE!'], ['#DIV/0!'], ['#NUM!'], ['#NULL!'], ['#SPILL!'], ['#CALC!'], ['Too costly']], '2026-11')
    if ('missing' in out) throw new Error('missing')
    expect(out.comments.map((c) => [c.cid, c.text])).toEqual([[1, 'Great help'], [2, 'Too costly']])
    expect(out.comments.map((c) => c.interactionId)).toEqual([`list-${textHash('Great help')}-1`, `list-${textHash('Too costly')}-1`])
    expect(out.bad).toBe(10)
  })

  it('text that only starts with # or mentions an error is still a comment', () => {
    const out = parseListTab([['COMMENT'], ['#1 service'], ['#ERROR! on your site'], ['#hashtag']], '2026-11')
    if ('missing' in out) throw new Error('missing')
    expect(out.comments.map((c) => c.text)).toEqual(['#1 service', '#ERROR! on your site', '#hashtag'])
    expect(out.bad).toBe(0)
  })

  it('a long comment is cut and hashed like any comment; no COMMENT row names the header', () => {
    const long = 'x'.repeat(MAX_TEXT + 1)
    const out = parseListTab([['COMMENT'], [long]], '2026-11')
    expect('missing' in out ? null : out.comments[0]).toMatchObject({ cut: true, textHash: textHash(long) })
    expect(parseListTab([['November'], ['SECRET comment']], '2026-11')).toEqual({ missing: 'COMMENT' })
    expect(parseListTab([], '2026-11')).toEqual({ missing: 'COMMENT' })
  })
})

describe('the list-run rule and month bounds (spec D23)', () => {
  it('a list run is one whose every comment id starts list-; an empty run is not', () => {
    expect(isListComment('list-abc-1')).toBe(true)
    expect(isListComment('i1')).toBe(false)
    expect(isListRun([{ interactionId: 'list-a-1' }, { interactionId: 'list-b-1' }])).toBe(true)
    expect(isListRun([{ interactionId: 'list-a-1' }, { interactionId: 'i2' }])).toBe(false)
    expect(isListRun([])).toBe(false)
  })
  it('month bounds are the first and last day at 12:00 UTC', () => {
    expect(monthBounds('2026-11')).toEqual({ firstAt: '2026-11-01T12:00:00Z', lastAt: '2026-11-30T12:00:00Z' })
    expect(monthBounds('2028-02')).toEqual({ firstAt: '2028-02-01T12:00:00Z', lastAt: '2028-02-29T12:00:00Z' })
  })
})

describe('listTabFor (spec D23)', () => {
  it('prefers "<Month> <YYYY>", else "<Month>", else none', () => {
    expect(listTabFor(new Set(['November', 'November 2026', 'December']), '2026-11')).toBe('November 2026')
    expect(listTabFor(new Set(['November', 'FAQ']), '2026-11')).toBe('November')
    expect(listTabFor(new Set(['November 2025']), '2026-11')).toBeNull()
    expect(listTabFor(new Set(['FAQ']), '2026-11')).toBeNull()
  })
})

describe('parsePaidTab', () => {
  it('finds the four columns by header name, in any order', () => {
    const grid = [HEAD, row('Great help', '2026-11-03T10:00:00Z', 'Yes', 'i1')]
    expect(parsePaidTab(grid)).toEqual({ rows: [{ interactionId: 'i1', commentAt: '2026-11-03T10:00:00Z', text: 'Great help', isAd: true }], bad: 0 })
    const shuffled = [['interaction_id', 'is_ad_comment', 'comment_at', 'What they said'], ['i2', 'No', '2026-11-03T10:00:00Z', 'Hi']]
    expect(parsePaidTab(shuffled)).toEqual({ rows: [{ interactionId: 'i2', commentAt: '2026-11-03T10:00:00Z', text: 'Hi', isAd: false }], bad: 0 })
  })

  it('a missing header is named', () => {
    for (const h of REQUIRED_HEADERS) {
      expect(parsePaidTab([HEAD.filter((x) => x !== h), []])).toEqual({ missing: h })
    }
    expect(parsePaidTab([])).toEqual({ missing: 'What they said' })
  })

  it('is_ad_comment is exactly Yes after trimming', () => {
    const grid = [HEAD, row('a', '2026-11-03T10:00:00Z', ' Yes ', 'i1'), row('b', '2026-11-03T10:00:00Z', 'yes', 'i2'), row('c', '2026-11-03T10:00:00Z', 'No', 'i3')]
    const r = parsePaidTab(grid)
    expect('rows' in r && r.rows.map((x) => x.isAd)).toEqual([true, false, false])
  })

  it('a row with no interaction id is counted as bad', () => {
    const r = parsePaidTab([HEAD, row('a', '2026-11-03T10:00:00Z', 'Yes', ''), row('b', '2026-11-03T10:00:00Z', 'Yes', 'i2')])
    expect('rows' in r && r.bad).toBe(1)
    expect('rows' in r && r.rows.map((x) => x.interactionId)).toEqual(['i2'])
  })
})

const r = (interactionId: string, commentAt: string, text: string, isAd = true): PaidRow => ({ interactionId, commentAt, text, isAd })
const NY = 'America/New_York'

describe('selectMonth', () => {
  it('keeps ad comments with text in the month, in New York time', () => {
    const rows = [
      r('i1', '2026-11-10T12:00:00Z', 'Kept'),
      r('i2', '2026-11-10T12:00:00Z', 'Not an ad', false),
      r('i3', '2026-11-10T12:00:00Z', '   '),
      r('i4', '2026-12-01T04:30:00Z', 'Still November in New York'),
      r('i5', '2026-12-01T05:00:00Z', 'December in New York'),
      r('i6', '2026-11-01T03:59:59Z', 'October in New York'),
    ]
    const out = selectMonth(rows, '2026-11', NY)
    expect(out.comments.map((c) => c.interactionId)).toEqual(['i1', 'i4'])
    expect(out.firstAt).toBe('2026-11-10T12:00:00Z')
    expect(out.lastAt).toBe('2026-12-01T04:30:00Z')
  })

  it('a comment_at that is not ISO text with Z is skipped and counted as bad', () => {
    const rows = [r('i1', '46000' as string, 'a'), r('i2', '11/03/2026', 'b'), r('i3', '2026-11-03T10:00:00+05:00', 'c'), r('i4', '2026-11-03T10:00:00Z', 'd')]
    const out = selectMonth(rows, '2026-11', NY)
    expect(out.comments.map((c) => c.interactionId)).toEqual(['i4'])
    expect(out.bad).toBe(3)
  })

  it('a repeated interaction id keeps the first row', () => {
    const out = selectMonth([r('i1', '2026-11-03T10:00:00Z', 'first'), r('i1', '2026-11-04T10:00:00Z', 'second')], '2026-11', NY)
    expect(out.comments.map((c) => c.text)).toEqual(['first'])
  })

  it('orders by time, then id by code unit, and numbers cid from 1', () => {
    const at = '2026-11-03T10:00:00Z'
    const out = selectMonth([r('a', at, 'x'), r('B', at, 'y'), r('c', '2026-11-02T10:00:00Z', 'z')], '2026-11', NY)
    expect(out.comments.map((c) => [c.cid, c.interactionId])).toEqual([[1, 'c'], [2, 'B'], [3, 'a']])
  })

  it('keeps a long text whole and marks it cut; trims text', () => {
    const long = 'x'.repeat(MAX_TEXT + 1)
    const out = selectMonth([r('i1', '2026-11-03T10:00:00Z', `  ${long}  `), r('i2', '2026-11-03T11:00:00Z', ' short ')], '2026-11', NY)
    expect(out.comments[0]).toMatchObject({ text: long, cut: true })
    expect(out.comments[1]).toMatchObject({ text: 'short', cut: false, textHash: textHash('short') })
  })

  it('an emoji-only comment is a comment', () => {
    expect(selectMonth([r('i1', '2026-11-03T10:00:00Z', '❤️')], '2026-11', NY).comments).toHaveLength(1)
  })

  it('no comments gives nulls for first and last', () => {
    expect(selectMonth([], '2026-11', NY)).toEqual({ comments: [], bad: 0, firstAt: null, lastAt: null })
  })
})

describe('textHash', () => {
  it('is SHA-256 hex of the trimmed NFC text', () => {
    expect(textHash('  é ')).toBe(textHash('é'))
    expect(textHash('a')).toMatch(/^[0-9a-f]{64}$/)
    expect(textHash('a')).not.toBe(textHash('b'))
  })
})
