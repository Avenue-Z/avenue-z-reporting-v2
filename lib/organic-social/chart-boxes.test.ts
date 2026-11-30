import { describe, expect, test } from 'vitest'
import {
  CHART_BOX_IDS, CHART_BOX_LABEL, CHART_BOX_PREFIX, chartBoxId, chartBoxTab, chartBoxTabPrefix, chartBoxViewKey,
} from './chart-boxes'

describe('chart box ids (spec 2026-11-30 section 3)', () => {
  test('the 24 ids, in order, frozen: a rename orphans stored rows', () => {
    expect(CHART_BOX_IDS).toEqual([
      'instagram:followers', 'instagram:engagements', 'instagram:ytd-followers', 'instagram:ytd-views',
      'facebook:followers', 'facebook:engagements', 'facebook:ytd-followers', 'facebook:ytd-views',
      'twitter:followers', 'twitter:engagements',
      'linkedin:followers', 'linkedin:engagements', 'linkedin:ytd-followers', 'linkedin:ytd-views',
      'tiktok:followers', 'tiktok:engagements', 'tiktok:ytd-followers', 'tiktok:ytd-views',
      'overview:engagements',
      'overview:kpi-instagram', 'overview:kpi-facebook', 'overview:kpi-twitter', 'overview:kpi-linkedin', 'overview:kpi-tiktok',
    ])
    expect(new Set(CHART_BOX_IDS).size).toBe(24)
  })

  test('X has no year to date boxes', () => {
    expect(CHART_BOX_IDS.filter((id) => id.startsWith('twitter:ytd'))).toEqual([])
    expect(chartBoxId('twitter', 'ytd-views')).toBeNull()
    expect(chartBoxId('twitter', 'ytd-followers')).toBeNull()
  })

  test('every key starts with the shared prefix and its own tab prefix', () => {
    for (const id of CHART_BOX_IDS) {
      const key = chartBoxViewKey(id)
      expect(key).toBe(`organic-social:chart:${id}`)
      expect(key.startsWith(CHART_BOX_PREFIX)).toBe(true)
      expect(key.startsWith(chartBoxTabPrefix(id.split(':')[0] as Parameters<typeof chartBoxTabPrefix>[0]))).toBe(true)
    }
    expect(chartBoxTabPrefix('instagram')).toBe('organic-social:chart:instagram:')
    expect(chartBoxTabPrefix('overview')).toBe('organic-social:chart:overview:')
  })

  test('the tab comes from the channel; no channel is Overview', () => {
    expect(chartBoxTab(null)).toBe('overview')
    expect(chartBoxTab('TWITTER')).toBe('twitter')
    expect(chartBoxTab('INSTAGRAM')).toBe('instagram')
  })

  test('an id is found only when it is in the list', () => {
    expect(chartBoxId('instagram', 'followers')).toBe('instagram:followers')
    expect(chartBoxId('overview', 'engagements')).toBe('overview:engagements')
    expect(chartBoxId('overview', 'kpi-linkedin')).toBe('overview:kpi-linkedin')
    expect(chartBoxId('overview', 'followers')).toBeNull()
    expect(chartBoxId('instagram', 'kpi-instagram')).toBeNull()
  })

  test('labels name the tab and the chart as on screen', () => {
    expect(CHART_BOX_LABEL['twitter:followers']).toBe('X, Follower Growth Graph')
    expect(CHART_BOX_LABEL['instagram:engagements']).toBe('Instagram, Engagement Graph')
    expect(CHART_BOX_LABEL['overview:engagements']).toBe('Overview, Engagement Over Time')
    expect(CHART_BOX_LABEL['linkedin:ytd-followers']).toBe('LinkedIn, Follower Growth, Year to Date')
    expect(CHART_BOX_LABEL['tiktok:ytd-views']).toBe('TikTok, Views, Year to Date')
    expect(CHART_BOX_LABEL['overview:kpi-facebook']).toBe('Overview, KPI Check-In, Facebook')
    expect(Object.keys(CHART_BOX_LABEL).sort()).toEqual([...CHART_BOX_IDS].sort())
  })
})
