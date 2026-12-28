import { describe, expect, it } from 'vitest'
import * as copy from './copy'
import { aeoPct, countText, emptyOwned, gapsLine, gapsTooltip, listLine, ownedLine, ownedTitle, ownedTooltip, quietDaysLine, rateText, sharePct } from './copy'

// The words of the rebuilt tab (spec docs/superpowers/specs/2026-12-28-aeo-tab-concept-rebuild.md, section 6), checked letter for letter.
describe('numbers in words', () => {
  it.each([[0, '0 citations'], [1, '1 citation'], [20, '20 citations'], [21, '21 citations'], [1204, '1,204 citations']])('countText(%i)', (n, want) => expect(countText(n, 'citation')).toBe(want))
  it('rateText: a whole percent, past 100 as it is, and the empty mark with no retrievals', () => {
    expect(rateText(0.91)).toBe('91% citation rate')
    expect(rateText(1.23)).toBe('123% citation rate')
    expect(rateText(0)).toBe('0% citation rate')
    expect(rateText(null)).toBe(`${copy.EMPTY_MARK} citation rate`)
  })
  it('aeoPct: zero is 0%, and a share above zero never reads as zero', () => {
    expect([0, 0.0004, 0.0005, 0.004, 0.0123, 0.12, 1.23].map(aeoPct)).toEqual(['0%', '<0.1%', '0.1%', '0.4%', '1%', '12%', '123%'])
  })
  it('sharePct: the chart\'s values, to one decimal', () => {
    expect([0, 0.0004, 0.051, 0.0754, 0.1, 1].map(sharePct)).toEqual(['0%', '<0.1%', '5.1%', '7.5%', '10.0%', '100.0%'])
  })
  it('quiet days', () => {
    expect([1, 2].map(quietDaysLine)).toEqual(['Peec has no data for 1 day in this period.', 'Peec has no data for 2 days in this period.'])
  })
})

describe('the sections\' words', () => {
  it('sections, chart and lists', () => {
    expect([copy.VISIBILITY, copy.OPPORTUNITIES]).toEqual(['01 / Visibility', '02 / Opportunities'])
    expect(copy.TREND).toEqual({
      title: 'AI source visibility vs. competitors',
      line: "How often each brand's social channels were used as a source in AI answers.",
      note: 'Reddit, YouTube, Instagram, TikTok and LinkedIn · Weekly · Each name shows its latest week',
      tooltip: "The share of AI answers each week that used at least one of the brand's social posts or pages as a source.",
    })
    expect(ownedTitle('Example')).toBe('Top cited Example posts')
    expect([1, 3, 4].map(ownedLine)).toEqual(['Top post · Bars show citations', 'Top 3 posts · Bars show citations', 'Top 4 posts · Bars show citations'])
    expect(ownedTooltip('Example')).toBe('The Example posts AI answers cited most in this period. Profile pages are left out.')
    expect(copy.OWNED_NOTE).toBe('Illustrative covers · Links open the original post')
    expect([copy.CITED_POSTS_TITLE, copy.COMPETITOR_POSTS_TITLE, copy.LIST_MAX]).toEqual(['Additional Cited Posts', 'Explore competitor posts', 'Top 20 max'])
    expect([1, 20, 21, 1204].map((n) => listLine(n, 'cited posts'))).toEqual([
      '1 cited post, ranked by citations.', '20 cited posts, ranked by citations.', 'Top 20 of 21 cited posts, ranked by citations.', 'Top 20 of 1,204 cited posts, ranked by citations.',
    ])
    expect([1, 21].map((n) => listLine(n, 'competitor posts'))).toEqual(['1 competitor post, ranked by citations.', 'Top 20 of 21 competitor posts, ranked by citations.'])
    expect(copy.TOP_COMPETITOR).toEqual({
      title: 'Top cited competitor posts', line: 'The competitor posts AI answers cited most in this period.',
      tooltip: 'The competitor posts AI answers cited most in this period. Profile pages are left out.',
    })
  })
  it('gaps: the line names the action only when one is on show, the tooltip the client\'s own min', () => {
    expect([copy.GAPS_TITLE, copy.GAPS_RANKED]).toEqual(['URL gaps to act on', 'Ranked by total citations'])
    expect(gapsLine('Example', false)).toBe('Sources that mention competitors but not Example.')
    expect(gapsLine('Example', true)).toBe('Sources that mention competitors but not Example, with a recommended organic social action.')
    expect(gapsTooltip(2, 'Example')).toBe('Sources where AI answers name at least 2 competitors and not Example.')
    expect(gapsTooltip(1, 'Example')).toBe('Sources where AI answers name at least 1 competitor and not Example.')
  })
  it('nothing to show', () => {
    expect([emptyOwned('Example'), copy.EMPTY_COMPETITOR, copy.EMPTY_GAPS]).toEqual(['No Example posts were cited in this period.', 'No competitor posts were cited in this period.', 'No URL gaps in this period.'])
  })
  it('sources and methodology', () => {
    expect(copy.SOURCES_TITLE).toBe('Sources & methodology')
    expect(copy.SOURCES_TEXT).toBe('All numbers come from Peec for the period shown. A citation is a recorded reference in an AI answer. A retrieval is a recorded instance of a source being pulled for an answer. Citation rate is citations divided by retrievals, and can pass 100% when a source is cited more than once per retrieval. Posts are ranked by citations, then retrievals. Posts may have been published before this period. Recommended actions are suggestions from our team, not tracked results.')
  })
  it('no dash character anywhere but the empty mark', () => {
    const { EMPTY_MARK, ...rest } = copy
    expect(EMPTY_MARK).toBe('\u2014')
    expect(JSON.stringify(rest)).not.toMatch(/[\u2013\u2014]/)
  })
})
