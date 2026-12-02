import { describe, expect, test } from 'vitest'
import { AEO_BOX_IDS, AEO_BOX_LABEL, AEO_BOX_PREFIX, aeoBoxId, aeoBoxViewKey } from './boxes'
import { COMMENTARY_VIEWS, isCommentaryViewKey, recommendationsViewKeyFor } from '@/lib/commentary/views'
import { isOrganicSocialViewKey } from '@/lib/commentary/month'
import { CHART_BOX_PREFIX } from '@/lib/organic-social/chart-boxes'

// Spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.5: one analysis box per graph per range, under a prefix of the tab's own.
describe('the AEO analysis box ids', () => {
  test('15: each range (MoM, YTD, All time) by each of the five graphs, in that order', () => {
    expect(AEO_BOX_IDS).toHaveLength(15)
    expect(AEO_BOX_IDS.slice(0, 5)).toEqual(['month:used-as-source', 'month:citations-all', 'month:citations-linkedin', 'month:citations-instagram', 'month:citations-tiktok'])
    expect(AEO_BOX_IDS).toContain('ytd:citations-linkedin')
    expect(AEO_BOX_IDS).toContain('all:used-as-source')
  })
  test('a graph id maps to its box id for the range on screen', () => {
    expect(aeoBoxId('ytd', 'used_as_source_all')).toBe('ytd:used-as-source')
    expect(aeoBoxId('month', 'citations_linkedin')).toBe('month:citations-linkedin')
    expect(aeoBoxId('all', 'citations_tiktok')).toBe('all:citations-tiktok')
  })
  test('the view key is the tab\'s own prefix plus the id; it is Organic Social commentary and never under the chart box prefix', () => {
    expect(AEO_BOX_PREFIX).toBe('organic-social:aeo-informed:chart:')
    for (const id of AEO_BOX_IDS) {
      const k = aeoBoxViewKey(id)
      expect(k).toBe(`organic-social:aeo-informed:chart:${id}`)
      expect(isOrganicSocialViewKey(k)).toBe(true)
      expect(k.startsWith(CHART_BOX_PREFIX)).toBe(false)
    }
    expect('organic-social:aeo-informed'.startsWith(AEO_BOX_PREFIX)).toBe(false)
  })
  test('labels name the tab, the graph as titled and the range', () => {
    expect(AEO_BOX_LABEL['ytd:citations-linkedin']).toBe('AEO Informed Social, Citations on LinkedIn, YTD')
    expect(AEO_BOX_LABEL['month:used-as-source']).toBe('AEO Informed Social, Used as a source on Reddit, YouTube, Instagram, TikTok, and LinkedIn, MoM')
  })
})

describe('the registry', () => {
  test('it holds exactly the 15 AEO graph box keys under their prefix (views.test.ts counts every other key)', () => {
    const keys = Object.keys(COMMENTARY_VIEWS).filter((k) => k.startsWith(AEO_BOX_PREFIX))
    expect(keys.sort()).toEqual(AEO_BOX_IDS.map((id) => aeoBoxViewKey(id)).sort())
  })
  test('every AEO box key is accepted by the write path, owned by Jasmine / Kyleah, with no Recommendations key', () => {
    for (const id of AEO_BOX_IDS) {
      const k = aeoBoxViewKey(id)
      expect(isCommentaryViewKey(k)).toBe(true)
      expect(COMMENTARY_VIEWS[k]).toEqual({ label: AEO_BOX_LABEL[id], owner: 'Jasmine / Kyleah' })
      expect(recommendationsViewKeyFor(k)).toBeNull()
    }
  })
})
