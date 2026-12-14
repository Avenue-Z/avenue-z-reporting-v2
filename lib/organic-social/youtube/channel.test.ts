// lib/organic-social/youtube/channel.test.ts
// Spec 4.1 and 4.2: YouTube is a channel whose tiles come from the contract, and it never reaches Overview.
import { describe, it, expect } from 'vitest'
import { PLATFORM_KPIS, CHANNELS, CHANNEL_LABEL, DEFAULT_CHANNELS, OVERVIEW_CHANNELS, resolveChannels, resolveTargets } from '../metrics'
import { CHART_BOX_IDS, CHART_BOX_LABEL } from '../chart-boxes'
import { completeReportsData } from '../locking-client'
import { tiles } from './contract'

describe('YouTube is a channel', () => {
  it('is the last channel, labelled YouTube, and not a default channel', () => {
    expect(CHANNELS[CHANNELS.length - 1]).toBe('YOUTUBE')
    expect(CHANNEL_LABEL.YOUTUBE).toBe('YouTube')
    expect(resolveChannels(undefined)).toEqual([...DEFAULT_CHANNELS])
    expect(resolveChannels(['youtube', 'instagram'])).toEqual(['INSTAGRAM', 'YOUTUBE'])
  })
  it('its 16 tiles are the contract tiles, the same metric in both basis columns', () => {
    const expected = [...tiles('data'), ...tiles('posts')].map((e) => [e.key, e.source.metric, e.source.metric, e.label, e.format])
    expect(PLATFORM_KPIS.YOUTUBE.map((k) => [k.key, k.metric.allPosts, k.metric.byPost, k.label, k.format])).toEqual(expected)
  })
})

describe('YouTube never reaches Overview', () => {
  it('Overview drops it, its own tab keeps it', () => {
    expect(OVERVIEW_CHANNELS(['INSTAGRAM', 'YOUTUBE'])).toEqual(['INSTAGRAM'])
    expect(resolveTargets(['INSTAGRAM', 'YOUTUBE'], null)).toEqual(['INSTAGRAM'])
    expect(resolveTargets(['INSTAGRAM', 'YOUTUBE'], 'YOUTUBE')).toEqual(['YOUTUBE'])
  })
  it('every other channel set is unchanged on Overview', () => {
    expect(resolveTargets(['INSTAGRAM', 'FACEBOOK', 'TWITTER', 'LINKEDIN', 'TIKTOK'], null)).toEqual(['INSTAGRAM', 'FACEBOOK', 'TWITTER', 'LINKEDIN', 'TIKTOK'])
  })
})

describe('YouTube chart boxes (spec 4.3)', () => {
  it('the existing 26 ids keep their order, then YouTube four, no YTD and no Overview KPI box', () => {
    expect(CHART_BOX_IDS.slice(0, 26)).toEqual([
      'instagram:followers', 'instagram:engagements', 'instagram:ytd-followers', 'instagram:ytd-views',
      'facebook:followers', 'facebook:engagements', 'facebook:ytd-followers', 'facebook:ytd-views',
      'twitter:followers', 'twitter:engagements', 'twitter:ytd-followers', 'twitter:ytd-views',
      'linkedin:followers', 'linkedin:engagements', 'linkedin:ytd-followers', 'linkedin:ytd-views',
      'tiktok:followers', 'tiktok:engagements', 'tiktok:ytd-followers', 'tiktok:ytd-views',
      'overview:engagements',
      'overview:kpi-instagram', 'overview:kpi-facebook', 'overview:kpi-twitter', 'overview:kpi-linkedin', 'overview:kpi-tiktok',
    ])
    expect(CHART_BOX_IDS.slice(26)).toEqual(['youtube:followers', 'youtube:avg-view-duration', 'youtube:video-views', 'youtube:engagements'])
  })
  it('YouTube boxes are labelled with the outline graph titles', () => {
    expect(CHART_BOX_LABEL['youtube:followers']).toBe('YouTube, Subscribers Net New Over Time')
    expect(CHART_BOX_LABEL['youtube:avg-view-duration']).toBe('YouTube, Avg. View Duration Over Time')
    expect(CHART_BOX_LABEL['youtube:video-views']).toBe('YouTube, Video Views Over Time')
    expect(CHART_BOX_LABEL['youtube:engagements']).toBe('YouTube, Engagements Over Time')
    expect(CHART_BOX_LABEL['instagram:followers']).toBe('Instagram, Follower Growth Graph')
  })
})

describe('subscriber blanks never lock (spec 4.2)', () => {
  const answer = (metric: string, value: number | null) => ({ data: { '1': { metrics: { [metric]: { value, context: 1, context_change: 0 } } } } })
  for (const metric of ['SUBSCRIBERS_TOTAL', 'SUBSCRIBERS_NET_NEW']) {
    it(`${metric} null is incomplete`, () => {
      const p = { brandId: 1, channels: ['YOUTUBE'], metrics: [metric], startDate: '2026-11-01', endDate: '2026-11-30', reportType: 'TOTAL_GROUPED_METRIC' as const }
      expect(completeReportsData(p, answer(metric, null))).toBe(false)
      expect(completeReportsData(p, answer(metric, 4))).toBe(true)
    })
  }
})
