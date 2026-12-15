// lib/organic-social/youtube/availability.test.ts
// Spec 4.6: the YouTube tab is offered only to a client on locked months with a valid designFrom, and its first month is
// the later of channelStartMonth.youtube and designFrom.
import { describe, it, expect } from 'vitest'
import { hasYoutubeTab, parseChannelStartMonth, youtubeFirstMonth, youtubeStartText } from './availability'

const cfg = (extra: Record<string, unknown>) => ({
  dashSocialConfig: { brandId: 1, channels: ['instagram', 'youtube'], reportingMonths: { firstMonth: '2026-08' }, designFrom: '2026-11', ...extra },
})

describe('hasYoutubeTab', () => {
  it('true with youtube in channels, reporting months and a valid designFrom', () => {
    expect(hasYoutubeTab(cfg({}))).toBe(true)
  })
  it('false without youtube in channels, or with no allowlist', () => {
    expect(hasYoutubeTab(cfg({ channels: ['instagram'] }))).toBe(false)
    expect(hasYoutubeTab({ dashSocialConfig: { reportingMonths: {}, designFrom: '2026-11' } })).toBe(false)
  })
  it('false without reportingMonths', () => {
    const c = cfg({}); delete (c.dashSocialConfig as Record<string, unknown>).reportingMonths
    expect(hasYoutubeTab(c)).toBe(false)
  })
  it('false with an absent or malformed designFrom', () => {
    const c = cfg({}); delete (c.dashSocialConfig as Record<string, unknown>).designFrom
    expect(hasYoutubeTab(c)).toBe(false)
    expect(hasYoutubeTab(cfg({ designFrom: 'November' }))).toBe(false)
    expect(hasYoutubeTab(cfg({ designFrom: null }))).toBe(false)
  })
  it('false for anything that is not a client row', () => {
    for (const v of [null, undefined, 'x', [], { dashSocialConfig: [] }]) expect(hasYoutubeTab(v)).toBe(false)
  })
})

describe('parseChannelStartMonth', () => {
  it('absent without its own key', () => expect(parseChannelStartMonth(cfg({}))).toEqual({ kind: 'absent' }))
  it('ok with a YYYY-MM per channel', () => {
    expect(parseChannelStartMonth(cfg({ channelStartMonth: { youtube: '2026-11' } }))).toEqual({ kind: 'ok', months: { youtube: '2026-11' } })
  })
  it('malformed for a non-object, a bad month or an unknown key', () => {
    for (const v of [null, '2026-11', ['2026-11'], { youtube: '2026-13' }, { youtube: 202611 }, { tiktok: '2026-11' }]) {
      expect(parseChannelStartMonth(cfg({ channelStartMonth: v })).kind, JSON.stringify(v)).toBe('malformed')
    }
  })
})

describe('youtubeFirstMonth', () => {
  it('the later of channelStartMonth.youtube and designFrom', () => {
    expect(youtubeFirstMonth(cfg({ channelStartMonth: { youtube: '2026-11' } }))).toBe('2026-11')
    expect(youtubeFirstMonth(cfg({ channelStartMonth: { youtube: '2026-11' }, designFrom: '2026-12' }))).toBe('2026-12')
    expect(youtubeFirstMonth(cfg({ channelStartMonth: { youtube: '2027-01' } }))).toBe('2027-01')
  })
  it('designFrom when the key is absent or malformed', () => {
    expect(youtubeFirstMonth(cfg({}))).toBe('2026-11')
    expect(youtubeFirstMonth(cfg({ channelStartMonth: { youtube: 'soon' } }))).toBe('2026-11')
  })
  it('null when the tab is not offered', () => {
    expect(youtubeFirstMonth(cfg({ channels: ['instagram'] }))).toBeNull()
  })
})

it('the start text names the month in full', () => {
  expect(youtubeStartText('2026-11')).toBe('YouTube reporting starts with November 2026.')
  expect(youtubeStartText('2027-01')).toBe('YouTube reporting starts with January 2027.')
})
